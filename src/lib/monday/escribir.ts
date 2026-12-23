// Escritura bidireccional hacia Monday.com (API GraphQL v2): cuando una persona cambia una celda o mueve una fila
// en Envíos Delivery / Devoluciones dentro de Ecomfive, se replica el mismo cambio en el ítem y tablero de Monday.

import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizar } from "../finanzas/clasificacion";
import { COLUMNA_GRUPO, COLUMNA_NOMBRE, leerMapeo, type CampoMonday, type MapeoColumnas } from "./columnas";
import { consultarMonday, mondayConfigurado } from "./sincronizar";

export const esItemMonday = (itemId: unknown): itemId is string =>
  typeof itemId === "string" && /^[0-9]{1,20}$/.test(itemId);

const MUTACION_COLUMNAS = `mutation ($boardId: ID!, $itemId: ID!, $columnValues: JSON!) {
  change_multiple_column_values(board_id: $boardId, item_id: $itemId, column_values: $columnValues) { id }
}`;

const CONSULTA_GRUPOS = `query ($ids: [ID!]) { boards(ids: $ids) { groups { id title } } }`;

const MUTACION_GRUPO = `mutation ($itemId: ID!, $groupId: String!) {
  move_item_to_group(item_id: $itemId, group_id: $groupId) { id }
}`;

type TipoColumna = "status" | "numero" | "texto";

const CAMPO_A_MONDAY: Record<string, { clave: CampoMonday; tipo: TipoColumna }> = {
  tienda: { clave: "tienda", tipo: "status" },
  courier: { clave: "courier", tipo: "status" },
  estado: { clave: "estado", tipo: "status" },
  edo_pago: { clave: "edo_pago", tipo: "status" },
  forma_pago: { clave: "forma_pago", tipo: "status" },
  turno: { clave: "turno", tipo: "status" },
  estado_asesores: { clave: "estado_asesores", tipo: "status" },
  por_cobrar: { clave: "por_cobrar", tipo: "numero" },
  cobrado: { clave: "monto_cobrado", tipo: "numero" },
  coste_envio: { clave: "coste_envio", tipo: "numero" },
  comentario: { clave: "comentario", tipo: "texto" },
  obs_asesores: { clave: "observaciones_asesores", tipo: "texto" },
  numero: { clave: "pedido", tipo: "texto" },
};

/** Construye el objeto `column_values` de Monday para un cambio de celda. */
export function construirValoresMonday(
  mapeo: MapeoColumnas,
  campo: string,
  valor: string | number | null,
): Record<string, unknown> {
  const def = CAMPO_A_MONDAY[campo];
  if (!def) return {};
  const colId = mapeo[def.clave];
  if (!colId || colId === COLUMNA_GRUPO) return {};
  if (colId === COLUMNA_NOMBRE) return valor ? { name: String(valor) } : {};
  if (def.tipo === "status") {
    const t = typeof valor === "string" ? valor.trim() : "";
    return { [colId]: t ? { label: t } : {} };
  }
  if (def.tipo === "numero") {
    return { [colId]: valor === null || valor === undefined ? "" : String(valor) };
  }
  return { [colId]: valor === null || valor === undefined ? "" : String(valor) };
}

async function mapeoDeTablero(supabase: SupabaseClient, tableroId: string): Promise<MapeoColumnas | null> {
  const { data: extra } = await supabase
    .from("mon_tableros_extra")
    .select("columnas")
    .eq("tablero_id", tableroId)
    .maybeSingle();
  if (extra?.columnas) return leerMapeo(extra.columnas);
  const { data: cfg } = await supabase
    .from("mon_config")
    .select("tablero_id, columnas")
    .eq("id", 1)
    .maybeSingle();
  if (cfg && String(cfg.tablero_id ?? "") === tableroId && cfg.columnas) return leerMapeo(cfg.columnas);
  return null;
}

async function moverItemAGrupo(tableroId: string, itemId: string, nombreGrupo: string): Promise<void> {
  const res = (await consultarMonday(CONSULTA_GRUPOS, { ids: [tableroId] })) as {
    data?: { boards?: { groups?: { id: string; title: string }[] }[] };
  };
  const grupos = res?.data?.boards?.[0]?.groups ?? [];
  const objetivo = normalizar(nombreGrupo);
  const encontrado = grupos.find((g) => normalizar(g.title) === objetivo);
  if (!encontrado) return;
  await consultarMonday(MUTACION_GRUPO, { itemId, groupId: encontrado.id });
}

/**
 * Replica en Monday.com un cambio hecho en Ecomfive (`cambiarCelda` o `moverFila`).
 * Si la fila no es de Monday (`S...`) o falta token/tablero, no hace nada y devuelve `{ ok: true }`.
 */
export async function sincronizarCambioEnMonday(
  supabase: SupabaseClient,
  entrada: {
    itemId: string;
    tableroId: string | null | undefined;
    campo?: string;
    valor?: string | number | null;
    grupoDestino?: string | null;
  },
): Promise<{ ok: true } | { error: string }> {
  const tableroId = String(entrada.tableroId ?? "").trim();
  if (!(await mondayConfigurado()) || !esItemMonday(entrada.itemId) || !tableroId) return { ok: true };
  try {
    if (entrada.campo !== undefined) {
      const mapeo = await mapeoDeTablero(supabase, tableroId);
      if (mapeo) {
        const valores = construirValoresMonday(mapeo, entrada.campo, entrada.valor ?? null);
        if (Object.keys(valores).length > 0) {
          await consultarMonday(MUTACION_COLUMNAS, {
            boardId: tableroId,
            itemId: entrada.itemId,
            columnValues: JSON.stringify(valores),
          });
        }
      }
    }
    if (entrada.grupoDestino) {
      await moverItemAGrupo(tableroId, entrada.itemId, entrada.grupoDestino);
    }
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo actualizar en Monday." };
  }
}
