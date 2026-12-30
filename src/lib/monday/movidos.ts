// Monday › pedidos que cambiaron de día sin quedar «modificados» (30 dic 2026). Mover un ítem a otro grupo, o cambiarle el título al grupo, no siempre cambia
// su «última actualización», y la lectura de solo lo modificado no lo ve: el pedido se quedaba en el día anterior en la app del delivery. Después de leer un
// tablero de reparto se pide solo el id y el grupo de todos sus ítems (una consulta liviana) y se corrige lo que cambió de lugar. En una fila que el sistema
// ya tiene se cambia únicamente el día: lo que marcó el delivery no se toca. Monday solo se lee.

import type { SupabaseClient } from "@supabase/supabase-js";
import { inicioSemanaPago } from "@/lib/despacho/control-envios";
import { diaEnPanama } from "@/lib/dia-panama";
import { semanasCerradas } from "./borrados";
import { CONSULTA_ITEMS, ITEMS_POR_PAGINA, fechaDeColumna, leerItems, leerPagina, type ItemMonday } from "./columnas";
import { consultarMonday } from "./sincronizar";

/** Lo de antes ya se cerró y pagó: no se mueve solo (el mismo margen que `borrados.ts`). */
const DIAS_MOVIBLES = 8;
/** Monday devuelve 25 ítems por id si no se le pide otra cosa. */
const POR_CONSULTA = 25;
const CONSULTA_GRUPOS = "query ($ids: [ID!], $limit: Int!) { boards(ids: $ids) { items_page(limit: $limit) { cursor items { id group { title } } } } }";
const CONSULTA_GRUPOS_SIGUIENTE = "query ($cursor: String!, $limit: Int!) { next_items_page(cursor: $cursor, limit: $limit) { cursor items { id group { title } } } }";

export interface FilaGuardada {
  item_id: string;
  tablero_id: string | null;
  grupo: string | null;
  fecha_despacho: string | null;
  courier: string | null;
  orden_id: string | null;
}
export interface Movido {
  itemId: string;
  grupo: string;
  dia: string;
  antes: string | null;
  conOrden: boolean;
}

export const diaDeGrupo = (grupo: string | null | undefined): string | null => fechaDeColumna({ text: grupo ?? null, value: null });

/**
 * Qué hacer con lo que Monday tiene hoy en el tablero. `mover`: el sistema lo tiene en otro grupo. `traer`: no lo tiene, o lo tiene en otro tablero. Un grupo
 * cuyo título no es una fecha no mueve nada (si no, archivar un mes en un solo grupo dejaría sus pedidos sin día), ni lo que no es de los últimos días.
 * `cerrados`: son de una semana que ya se le mandó al delivery o que ya firmó; se avisan y se dejan.
 */
export function compararGrupos(items: readonly Pick<ItemMonday, "id" | "grupo">[], guardadas: ReadonlyMap<string, FilaGuardada>, tableroId: string, desde: string, cerradas: ReadonlySet<string>): { mover: Movido[]; traer: string[]; cerrados: number } {
  const mover: Movido[] = [];
  const traer: string[] = [];
  let cerrados = 0;
  for (const i of items) {
    const dia = diaDeGrupo(i.grupo);
    if (!dia || !i.grupo) continue;
    const f = guardadas.get(i.id);
    if (!f || String(f.tablero_id) !== tableroId) {
      if (dia >= desde) traer.push(i.id);
      continue;
    }
    if (f.grupo === i.grupo.trim()) continue;
    if (dia < desde && (f.fecha_despacho ?? "") < desde) continue;
    const cambiaDia = f.fecha_despacho !== dia;
    if (cambiaDia && f.courier && [dia, f.fecha_despacho].some((d) => d && cerradas.has(`${f.courier}|${inicioSemanaPago(d)}`))) {
      cerrados++;
      continue;
    }
    mover.push({ itemId: i.id, grupo: i.grupo.trim(), dia, antes: f.fecha_despacho, conOrden: !!f.orden_id });
  }
  return { mover, traer, cerrados };
}

const COLUMNAS = "item_id, tablero_id, grupo, fecha_despacho, courier, orden_id";

/** Lee dónde está cada ítem del tablero y lo compara con lo guardado. null si no alcanzó el tiempo (a medias no se decide nada). */
export async function buscarMovidos(supabase: SupabaseClient, tableroId: string, limite: number): Promise<ReturnType<typeof compararGrupos> | null> {
  const items: ItemMonday[] = [];
  let cursor: string | null = null;
  do {
    if (Date.now() > limite) return null;
    const json: unknown = cursor
      ? await consultarMonday(CONSULTA_GRUPOS_SIGUIENTE, { cursor, limit: ITEMS_POR_PAGINA })
      : await consultarMonday(CONSULTA_GRUPOS, { ids: [tableroId], limit: ITEMS_POR_PAGINA });
    const pagina = leerPagina(json);
    items.push(...pagina.items);
    cursor = pagina.cursor;
  } while (cursor);
  if (!items.length) return null;
  const guardadas = new Map<string, FilaGuardada>();
  const guardar = (data: unknown) => {
    for (const f of (data ?? []) as FilaGuardada[]) guardadas.set(String(f.item_id), f);
  };
  for (let i = 0; ; i += 1000) {
    const { data, error } = await supabase.from("mon_despachos").select(COLUMNAS).eq("tablero_id", tableroId).order("item_id").range(i, i + 999);
    if (error) throw new Error(`mon_despachos: ${error.message}`);
    guardar(data);
    if ((data ?? []).length < 1000) break;
  }
  const desde = new Date(Date.parse(`${diaEnPanama()}T12:00:00Z`) - DIAS_MOVIBLES * 86_400_000).toISOString().slice(0, 10);
  // Sin nada que mover no hace falta preguntar por las semanas cerradas.
  const previo = compararGrupos(items, guardadas, tableroId, desde, new Set());
  if (!previo.mover.length) return previo;
  const masViejo = previo.mover.reduce((m, x) => (x.antes && x.antes < m ? x.antes : m), desde);
  return compararGrupos(items, guardadas, tableroId, desde, await semanasCerradas(supabase, masViejo));
}

/** Los ítems completos de los que hay que traer. */
export async function traerItems(ids: readonly string[]): Promise<ItemMonday[]> {
  const salida: ItemMonday[] = [];
  for (let i = 0; i < ids.length; i += POR_CONSULTA) salida.push(...leerItems(await consultarMonday(CONSULTA_ITEMS, { ids: ids.slice(i, i + POR_CONSULTA) })));
  return salida;
}

/** Cambia el día de las filas movidas, y solo eso. Devuelve cuántas cambiaron de día. */
export async function moverDeDia(supabase: SupabaseClient, mover: readonly Movido[]): Promise<number> {
  const grupos = new Map<string, Movido[]>();
  for (const m of mover) {
    const clave = `${m.grupo}|${m.conOrden}`;
    grupos.set(clave, [...(grupos.get(clave) ?? []), m]);
  }
  for (const lote of grupos.values()) {
    const { grupo, dia, conOrden } = lote[0];
    // El período de una fila con su pedido es el del pedido, como en `guardarDespachos`.
    const cambio = { grupo, fecha_despacho: dia, ...(conOrden ? {} : { periodo: `${dia.slice(0, 7)}-01` }) };
    for (let i = 0; i < lote.length; i += 200) {
      const { error } = await supabase.from("mon_despachos").update(cambio).in("item_id", lote.slice(i, i + 200).map((m) => m.itemId));
      if (error) throw new Error(`mon_despachos: ${error.message}`);
    }
  }
  const deDia = mover.filter((m) => m.antes !== m.dia);
  if (deDia.length)
    await supabase.from("despacho_actividad").insert(deDia.map((m) => ({ item_id: m.itemId, texto: `En Monday pasó ${m.antes ? `del ${enDia(m.antes)} ` : ""}al ${enDia(m.dia)}`, autor_id: null, autor_nombre: "Monday" })));
  return deDia.length;
}
const enDia = (iso: string) => iso.split("-").reverse().join("/");
