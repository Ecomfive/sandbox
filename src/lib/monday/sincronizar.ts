// Monday.com desde el servidor (migración 0951). Token personal `MONDAY_API_TOKEN` (solo servidor). Lectura de las
// columnas de un tablero (para elegir el mapeo en el portal) y la tarea `monday`: lee el tablero completo paginado con
// `items_page` y el cursor de `next_items_page` (500 por página; lo que no alcanza en una ejecución sigue en la siguiente
// del mismo día, mientras el cursor de Monday siga vivo: 60 minutos), guarda en `mon_despachos` solo los ítems
// actualizados desde la última lectura completa (con un día de margen) y los enlaza a `ven_ordenes` por número de pedido
// y tienda. Sin el token, sin tablero o sin mapeo, la tarea queda apagada.

import { credenciales } from "@/lib/espacios/credenciales";
import type { SupabaseClient } from "@supabase/supabase-js";
import { unidadDeTienda } from "../ventas/matriz";
import { REPARTIDOR_PRUEBA } from "@/lib/despacho/etiquetas";
import { MENSAJE_SIN_TABLERO, tableroEntregado } from "./conexion";
import {
  cambioDesde,
  completarMapeo,
  CONSULTA_COLUMNAS,
  consultaPrimeraDesde,
  CONSULTA_SIGUIENTE,
  despachoDeItem,
  enlazarOrden,
  enlazarOrdenes,
  errorMonday,
  faltaCompletar,
  ITEMS_POR_PAGINA,
  leerColumnas,
  leerMapeo,
  leerPagina,
  leerReglasEstado,
  unidadDeTexto,
  URL_API_MONDAY,
  variantesPedido,
  VERSION_API_MONDAY,
  type ColumnaTablero,
  type Despacho,
  type OrdenCandidata,
} from "./columnas";

export const SIN_MIGRACION_MONDAY = "Falta correr la migración 0951 (Monday.com) en Supabase.";
export const mondayConfigurado = async () => Boolean((await credenciales()).MONDAY_API_TOKEN?.trim());
/** Vida del cursor de `items_page` en Monday. */
const VIDA_CURSOR_MS = 55 * 60_000;

/** Una consulta a la API de Monday con el token del servidor (también la usan los tableros de repartidores, `tableros-extra.ts`). */
export async function consultarMonday(query: string, variables: Record<string, unknown>): Promise<unknown> {
  const token = (await credenciales()).MONDAY_API_TOKEN?.trim();
  if (!token) throw new Error("Falta MONDAY_API_TOKEN en el servidor.");
  const r = await fetch(URL_API_MONDAY, {
    method: "POST",
    headers: { Authorization: token, "API-Version": VERSION_API_MONDAY, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(25_000),
  });
  if (r.status === 401 || r.status === 403) throw new Error(`Monday rechazó el token (${r.status}).`);
  if (r.status === 429) throw new Error("Monday limitó las consultas (429): sigue en la próxima ejecución.");
  const json = await r.json().catch(() => null);
  const err = errorMonday(json);
  if (err) throw new Error(`Monday: ${err}`);
  if (!r.ok) throw new Error(`Monday respondió ${r.status}.`);
  return json;
}

/** Las columnas de un tablero (para el mapeo). */
export async function columnasDeTablero(tableroId: string): Promise<{ nombre: string; columnas: ColumnaTablero[] } | { error: string }> {
  try {
    const c = leerColumnas(await consultarMonday(CONSULTA_COLUMNAS, { ids: [tableroId] }));
    return c ?? { error: "Ese tablero no existe o el token no tiene acceso a él." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo leer el tablero." };
  }
}

interface Pendiente {
  cursor: string;
  maximo: string | null;
  inicio: number;
  leidos: number;
  guardados: number;
}

const leerPendiente = (v: unknown): Pendiente | null => {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (typeof o.cursor !== "string" || typeof o.inicio !== "number" || Date.now() - o.inicio > VIDA_CURSOR_MS) return null;
  return { cursor: o.cursor, maximo: typeof o.maximo === "string" ? o.maximo : null, inicio: o.inicio, leidos: Number(o.leidos) || 0, guardados: Number(o.guardados) || 0 };
};

/** Las columnas de la migración 0970 (Envíos Delivery): sin ella, se guarda sin ellas. */
const COLUMNAS_0970 = ["grupo", "edo_pago", "por_cobrar", "coste_envio", "turno", "comentario", "comprobantes", "clase"] as const;

/** Margen en ms para no re-sobrescribir un cambio que Ecomfive acaba de enviar a Monday. */
const MARGEN_EDICION_MONDAY_MS = 15_000;

/**
 * Decide si una fila leída de Monday debe actualizar `mon_despachos`.
 * Si nunca se editó en Ecomfive, siempre entra. Si ya se editó en Ecomfive (`editado_en`),
 * solo entra cuando Monday tiene una edición posterior (+15 s de margen por el propio push a Monday).
 */
export function debeActualizarDesdeMonday(
  local: { editado_en: string | null; actualizado_monday?: string | null; tablero_id?: string | null } | undefined,
  actualizadoMonday: string | null,
  /** El tablero donde Monday tiene hoy el ítem: si no es el que tenía el sistema, el ítem se movió de tablero. */
  tableroEnMonday?: string | null,
): boolean {
  if (!local?.editado_en) return true;
  // Un ítem que se movió de tablero (18 dic 2026: el pedido 2542 de Kenku pasó del tablero del repartidor al de devoluciones y el sistema se quedó con la fila vieja, «en camino», porque
  // mover un ítem no cambia su fecha de actualización en Monday): lo que cambió de lugar se lee de Monday aunque se haya editado aquí; lo editado desde el sistema también se mandó a Monday.
  if (tableroEnMonday && local.tablero_id && String(local.tablero_id) !== String(tableroEnMonday)) return true;
  if (!actualizadoMonday) return false;
  if (local.actualizado_monday && local.actualizado_monday === actualizadoMonday) return false;
  const tMonday = Date.parse(actualizadoMonday);
  const tLocal = Date.parse(local.editado_en);
  if (!Number.isFinite(tMonday) || !Number.isFinite(tLocal)) return false;
  return tMonday > tLocal + MARGEN_EDICION_MONDAY_MS;
}

/**
 * Enlaza y guarda un lote de despachos. `clase`: de qué tablero son (los repartos de ciudad o las devoluciones). Lo que ya se editó en el sistema
 * (Envíos Delivery, migración 0970: `editado_en`) no se pisa con cambios viejos, pero sí se actualiza si Monday fue editado después.
 */
export async function guardarDespachos(
  supabase: SupabaseClient,
  tableroId: string,
  todo: Despacho[],
  unidades: { id: string; nombre: string }[],
  clase: "ciudad" | "devolucion" = "ciudad",
  /** Tablero de prueba (migración 0363): sus filas van con el repartidor de prueba, sin tienda ni pedido enlazado. */
  prueba = false,
): Promise<number> {
  if (!todo.length) return 0;
  const editados = new Map<string, { editado_en: string | null; actualizado_monday: string | null; tablero_id: string | null }>();
  for (let i = 0; i < todo.length; i += 200) {
    const { data, error } = await supabase
      .from("mon_despachos")
      .select("item_id, editado_en, actualizado_monday, tablero_id")
      .in("item_id", todo.slice(i, i + 200).map((d) => d.item_id))
      .not("editado_en", "is", null);
    if (error) break;
    for (const x of data ?? []) {
      editados.set(String(x.item_id), {
        editado_en: (x.editado_en as string | null) ?? null,
        actualizado_monday: (x.actualizado_monday as string | null) ?? null,
        tablero_id: (x.tablero_id as string | null) ?? null,
      });
    }
  }
  const lote = todo.filter((d) => debeActualizarDesdeMonday(editados.get(d.item_id), d.actualizado_monday, tableroId));
  if (!lote.length) return 0;
  const variantes = prueba ? [] : [...new Set(lote.flatMap((d) => variantesPedido(d.numero_pedido)))];
  const candidatas: OrdenCandidata[] = [];
  for (let i = 0; i < variantes.length; i += 200) {
    const { data, error } = await supabase.from("ven_ordenes").select("id, unidad_id, numero, periodo").in("numero", variantes.slice(i, i + 200));
    if (error) throw new Error(`ven_ordenes: ${error.message}`);
    for (const o of data ?? []) candidatas.push({ id: o.id as string, unidad_id: o.unidad_id as string, numero: o.numero as string, periodo: String(o.periodo).slice(0, 10) });
  }
  const ahora = new Date().toISOString();
  const filas = lote.map((d) => {
    if (prueba) return { ...d, courier: REPARTIDOR_PRUEBA, clase, tablero_id: tableroId, unidad_id: null, orden_id: null, otras_ordenes: null, periodo: d.fecha_despacho ? `${d.fecha_despacho.slice(0, 7)}-01` : null, leido_en: ahora };
    const unidad = unidadDeTexto(d.tienda_texto, unidades, unidadDeTienda);
    // Una fila con varios pedidos (dos tiendas, un solo reparto) se une a todos: el principal en `orden_id` y los demás en `otras_ordenes` (0369).
    const { principal: orden, otras } = enlazarOrdenes(d.numero_pedido, unidad, candidatas, d.fecha_despacho);
    const periodo = orden?.periodo ?? (d.fecha_despacho ? `${d.fecha_despacho.slice(0, 7)}-01` : null);
    return {
      ...d,
      clase,
      tablero_id: tableroId,
      unidad_id: unidad ?? orden?.unidad_id ?? null,
      orden_id: orden?.id ?? null,
      otras_ordenes: otras.length ? otras.map((o) => o.id) : null,
      periodo,
      leido_en: ahora,
    };
  });
  for (let i = 0; i < filas.length; i += 500) {
    let { error } = await supabase.from("mon_despachos").upsert(filas.slice(i, i + 500), { onConflict: "item_id" });
    // Sin la migración 0369, sin los otros pedidos de la fila.
    if (error && /otras_ordenes/.test(error.message))
      ({ error } = await supabase.from("mon_despachos").upsert(filas.slice(i, i + 500).map(({ otras_ordenes: _o, ...resto }) => resto), { onConflict: "item_id" }));
    // Sin la migración 0970, sin las columnas de Envíos Delivery.
    if (error && new RegExp(COLUMNAS_0970.join("|")).test(error.message))
      ({ error } = await supabase.from("mon_despachos").upsert(
        filas.slice(i, i + 500).map((f) => Object.fromEntries(Object.entries(f).filter(([k]) => !(COLUMNAS_0970 as readonly string[]).includes(k)))),
        { onConflict: "item_id" },
      ));
    // Sin la migración 0295 no existen la forma de pago ni el monto cobrado: se guarda sin ellos.
    if (error && /forma_pago|monto_cobrado/.test(error.message))
      ({ error } = await supabase.from("mon_despachos").upsert(filas.slice(i, i + 500).map(({ forma_pago: _f, monto_cobrado: _m, ...resto }) => resto), { onConflict: "item_id" }));
    if (error) throw new Error(`mon_despachos: ${error.message}`);
  }
  return filas.length;
}

/** La tarea `monday`. Devuelve lo que falta (el cursor) si no terminó. */
export async function sincronizarMonday(supabase: SupabaseClient, limite: number, pendienteAnterior: unknown): Promise<{ resumen: string; pendiente: Pendiente | null }> {
  if (!(await mondayConfigurado())) return { resumen: "Apagada: falta MONDAY_API_TOKEN en las variables de entorno.", pendiente: null };
  const { data: cfg, error } = await supabase.from("mon_config").select("tablero_id, columnas, estados, cursor_actualizado, items").eq("id", 1).maybeSingle();
  if (error) throw new Error(SIN_MIGRACION_MONDAY);
  let mapeo = leerMapeo(cfg?.columnas);
  if (!cfg?.tablero_id || !mapeo.pedido || !mapeo.estado) return { resumen: "Apagada: falta elegir el tablero y sus columnas (Deliverys › Monday).", pendiente: null };
  const tablero = String(cfg.tablero_id);
  // La forma de pago y el monto cobrado (14 nov 2026) se agregan solos al mapeo guardado, por el título de las columnas.
  if (faltaCompletar(mapeo)) {
    const columnas = leerColumnas(await consultarMonday(CONSULTA_COLUMNAS, { ids: [tablero] }))?.columnas ?? [];
    const completo = columnas.length ? completarMapeo(mapeo, columnas) : null;
    if (completo) {
      mapeo = completo;
      await supabase.from("mon_config").update({ columnas: completo }).eq("id", 1);
    }
  }
  const reglas = leerReglasEstado(cfg.estados);
  const cursorActualizado = (cfg.cursor_actualizado as string | null) ?? null;
  const { data: unidadesData } = await supabase.from("fin_unidades").select("id, nombre");
  const unidades = (unidadesData ?? []) as { id: string; nombre: string }[];

  const previo = leerPendiente(pendienteAnterior);
  let estado: Pendiente = previo ?? { cursor: "", maximo: null, inicio: Date.now(), leidos: 0, guardados: 0 };
  let cursor: string | null = previo ? previo.cursor : null;
  let primera = !previo;
  try {
    while (primera || cursor) {
      if (!primera && Date.now() > limite) break;
      const json = primera
        ? await consultarMonday(consultaPrimeraDesde(cursorActualizado), { ids: [tablero], limit: ITEMS_POR_PAGINA })
        : await consultarMonday(CONSULTA_SIGUIENTE, { cursor, limit: ITEMS_POR_PAGINA });
      // Si el usuario de la clave ya no ve el tablero, Monday contesta bien pero sin él: sin esto se leían «0 ítems» sin avisar.
      if (primera && !tableroEntregado(json)) throw new Error(MENSAJE_SIN_TABLERO);
      primera = false;
      const pagina = leerPagina(json);
      const cambiados = pagina.items.filter((i) => cambioDesde(i, cursorActualizado));
      const guardados = await guardarDespachos(supabase, tablero, cambiados.map((i) => despachoDeItem(i, mapeo, reglas)), unidades);
      const maxPagina = pagina.items.map((i) => i.updated_at ?? "").filter(Boolean).sort().at(-1) ?? null;
      estado = {
        cursor: pagina.cursor ?? "",
        maximo: maxPagina && (!estado.maximo || maxPagina > estado.maximo) ? maxPagina : estado.maximo,
        inicio: estado.inicio,
        leidos: estado.leidos + pagina.items.length,
        guardados: estado.guardados + guardados,
      };
      cursor = pagina.cursor;
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Falló la lectura de Monday.";
    await supabase.from("mon_config").update({ ultimo_error: msg.slice(0, 1000) }).eq("id", 1);
    throw new Error(msg);
  }
  const texto = `${estado.leidos} ítems leídos, ${estado.guardados} guardados (actualizados desde la última lectura).`;
  if (cursor) return { resumen: `${texto} Sigue en la próxima ejecución.`, pendiente: { ...estado, cursor } };
  const { count } = await supabase.from("mon_despachos").select("item_id", { count: "exact", head: true }).eq("tablero_id", tablero);
  await supabase
    .from("mon_config")
    .update({ cursor_actualizado: estado.maximo ?? cursorActualizado, items: count ?? cfg.items ?? 0, ultima_lectura: new Date().toISOString(), ultimo_error: null })
    .eq("id", 1);
  return { resumen: texto, pendiente: null };
}

/**
 * Vuelve a buscar el pedido de las filas de Monday que se guardaron sin él (14 nov 2026). Una fila se enlaza al guardarse, y solo se vuelve a guardar si
 * cambia en Monday; si el pedido entró después al sistema (Oferfy: sus pedidos de Shopify desde el 14 oct llegaron después que su tablero de
 * devoluciones), la fila quedaba sin pedido para siempre. Revisa las filas de los últimos `dias` con tienda y número, en `mon_despachos` y en
 * `mon_postventa` (cambios y reembolsos; sin la migración 0290, solo la primera). Devuelve cuántas enlazó.
 */
export async function enlazarSinPedido(supabase: SupabaseClient, dias = 120): Promise<number> {
  const desde = new Date(Date.now() - dias * 86_400_000).toISOString();
  let enlazadas = 0;
  for (const [tabla, fecha] of [
    ["mon_despachos", "actualizado_monday"],
    ["mon_postventa", "creado_monday"],
  ] as const) {
    const filas: { item_id: string; numero_pedido: string; unidad_id: string; fecha_despacho?: string | null }[] = [];
    for (let d = 0; d < 20_000; d += 1000) {
      const { data, error } = await supabase
        .from(tabla)
        .select(tabla === "mon_despachos" ? "item_id, numero_pedido, unidad_id, fecha_despacho" : "item_id, numero_pedido, unidad_id")
        .is("orden_id", null)
        .not("numero_pedido", "is", null)
        .not("unidad_id", "is", null)
        .gte(fecha, desde)
        .order("item_id")
        .range(d, d + 999);
      if (error) break;
      filas.push(...((data ?? []) as unknown as typeof filas));
      if ((data ?? []).length < 1000) break;
    }
    if (!filas.length) continue;
    const variantes = [...new Set(filas.flatMap((f) => variantesPedido(f.numero_pedido)))];
    const candidatas: OrdenCandidata[] = [];
    for (let i = 0; i < variantes.length; i += 200) {
      const { data, error } = await supabase.from("ven_ordenes").select("id, unidad_id, numero, periodo").in("numero", variantes.slice(i, i + 200));
      if (error) throw new Error(`ven_ordenes: ${error.message}`);
      for (const o of data ?? []) candidatas.push({ id: o.id as string, unidad_id: o.unidad_id as string, numero: o.numero as string, periodo: String(o.periodo).slice(0, 10) });
    }
    const cambios = filas.flatMap((f) => {
      if (tabla !== "mon_despachos") {
        const orden = enlazarOrden(f.numero_pedido, f.unidad_id, candidatas);
        return orden ? [{ item_id: f.item_id, orden, otras: [] as OrdenCandidata[] }] : [];
      }
      const { principal, otras } = enlazarOrdenes(f.numero_pedido, f.unidad_id, candidatas, f.fecha_despacho ?? null);
      return principal ? [{ item_id: f.item_id, orden: principal, otras }] : [];
    });
    for (let i = 0; i < cambios.length; i += 20) {
      await Promise.all(
        cambios.slice(i, i + 20).map(async ({ item_id, orden, otras }) => {
          const cambio: Record<string, unknown> = { orden_id: orden.id };
          if (tabla === "mon_despachos") cambio.periodo = orden.periodo;
          if (otras.length) cambio.otras_ordenes = otras.map((o) => o.id);
          let { error } = await supabase.from(tabla).update(cambio).eq("item_id", item_id).is("orden_id", null);
          if (error && /otras_ordenes/.test(error.message)) {
            delete cambio.otras_ordenes;
            ({ error } = await supabase.from(tabla).update(cambio).eq("item_id", item_id).is("orden_id", null));
          }
          if (!error) enlazadas++;
        }),
      );
    }
  }
  return enlazadas;
}
