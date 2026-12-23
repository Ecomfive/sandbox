// Monday › «Actualizar este pedido» (1 dic 2026, pedido de Hernán: una asesora habla con el cliente y necesita lo último que Monday tiene de ese pedido,
// sin esperar la lectura programada). Busca las filas de `mon_despachos` del pedido, pide a Monday solo esos ítems por su id (`items(ids: …)`, una
// consulta), los guarda igual que la lectura completa (`guardarDespachos`: lo que ya se editó en el sistema no se pisa) y vuelve a asignar las
// entregas, así el pedido pasa a entregado o devuelto si Monday ya lo dice. Solo lectura de Monday.

import type { SupabaseClient } from "@supabase/supabase-js";
import { actualizarEntregas } from "@/lib/tienda/actualizar-entregas";
import { CONSULTA_ITEMS, despachoDeItem, leerItems, leerMapeo, leerReglasEstado } from "./columnas";
import { consultarMonday, guardarDespachos, mondayConfigurado } from "./sincronizar";

export type ResultadoMondayDeOrden = { ok: true; filas: number; texto: string } | { error: string };

/** Los ítems de Monday de un pedido: por su pedido principal o, en una fila con varios pedidos, por los otros (migración 0369). */
async function filasDeOrden(supabase: SupabaseClient, ordenId: string): Promise<{ item_id: string; tablero_id: string; clase: string | null }[]> {
  const q = (conOtras: boolean) =>
    supabase
      .from("mon_despachos")
      .select("item_id, tablero_id, clase")
      .or(conOtras ? `orden_id.eq.${ordenId},otras_ordenes.cs.{${ordenId}}` : `orden_id.eq.${ordenId}`)
      .limit(20);
  let r = await q(true);
  if (r.error && /otras_ordenes/.test(r.error.message)) r = await q(false);
  // Sin la columna `clase` (migración 0970) se vuelve a pedir sin ella.
  if (r.error && /clase/.test(r.error.message)) {
    const s = await supabase.from("mon_despachos").select("item_id, tablero_id").eq("orden_id", ordenId).limit(20);
    return ((s.data ?? []) as { item_id: string; tablero_id: string }[]).map((f) => ({ ...f, clase: null }));
  }
  return (r.data ?? []) as { item_id: string; tablero_id: string; clase: string | null }[];
}

export async function actualizarMondayDeOrden(supabase: SupabaseClient, ordenId: string): Promise<ResultadoMondayDeOrden> {
  if (!(await mondayConfigurado())) return { error: "Monday no está conectado (falta su token en el servidor)." };
  const filas = await filasDeOrden(supabase, ordenId);
  if (!filas.length) return { ok: true, filas: 0, texto: "Monday todavía no tiene este pedido en sus tableros." };

  const { data: cfg } = await supabase.from("mon_config").select("tablero_id, columnas, estados").eq("id", 1).maybeSingle();
  const reglas = leerReglasEstado(cfg?.estados);
  const tableros = [...new Set(filas.map((f) => f.tablero_id))];
  const mapeos = new Map<string, ReturnType<typeof leerMapeo>>();
  if (cfg?.tablero_id) mapeos.set(String(cfg.tablero_id), leerMapeo(cfg.columnas));
  const { data: extra } = await supabase.from("mon_tableros_extra").select("tablero_id, columnas").in("tablero_id", tableros);
  for (const t of extra ?? []) mapeos.set(String(t.tablero_id), leerMapeo(t.columnas));

  const { data: unidadesData } = await supabase.from("fin_unidades").select("id, nombre");
  const unidades = (unidadesData ?? []) as { id: string; nombre: string }[];

  try {
    const json = await consultarMonday(CONSULTA_ITEMS, { ids: filas.map((f) => f.item_id) });
    const items = leerItems(json);
    if (!items.length) return { ok: true, filas: 0, texto: "Monday ya no tiene los ítems de este pedido." };
    let guardados = 0;
    for (const tablero of tableros) {
      const mapeo = mapeos.get(tablero);
      if (!mapeo?.pedido || !mapeo.estado) continue;
      const delTablero = items.filter((i) => (i.tablero ?? tablero) === tablero);
      const clase = filas.find((f) => f.tablero_id === tablero)?.clase === "devolucion" ? "devolucion" : "ciudad";
      guardados += await guardarDespachos(supabase, tablero, delTablero.map((i) => despachoDeItem(i, mapeo, reglas)), unidades, clase);
    }
    // El pedido toma lo que Monday dice ahora (entregado, devuelto…), con un tope corto: es una acción que alguien espera.
    await actualizarEntregas(supabase, "Monday (actualizar este pedido)", Date.now() + 12_000).catch(() => null);
    const { data: leidas } = await supabase.from("mon_despachos").select("estado, courier").in("item_id", filas.map((f) => f.item_id)).order("actualizado_monday", { ascending: false }).limit(1);
    const l = leidas?.[0] as { estado: string | null; courier: string | null } | undefined;
    const dice = l?.estado ? `Monday dice: ${l.estado}${l.courier ? ` · ${l.courier}` : ""}.` : "Monday lo tiene, sin estado todavía.";
    return { ok: true, filas: guardados, texto: guardados ? `Pedido actualizado. ${dice}` : `Esta entrega se editó en el sistema (Envíos Delivery): manda lo del sistema, no se cambia con Monday. ${dice}` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo leer Monday." };
  }
}
