import { diaEnPanama } from "@/lib/dia-panama";
// Las entregas de ciudad que el equipo registra en Monday (tablero «DELIVERY REPORTES DIARIOS» de Panamá, todas las tiendas), para Logística de
// tienda (12 nov 2026). Las lee el lector de Monday de Finanzas (`src/lib/monday/`, cron «monday») a `mon_despachos`, enlazadas a `ven_ordenes`
// por número de pedido y tienda. Aquí solo se leen. Si la tabla no existe o Monday no está configurado, no hay entregas (Logística sigue igual).

import type { SupabaseClient } from "@supabase/supabase-js";
import { guiasPorOrdenes } from "./guias-de-ordenes";
import { causaDespacho, esDesintegrado, prioridadDespacho, type GrupoEstado } from "@/lib/monday/columnas";

export interface EntregaMonday {
  /** entregado, rechazado, cancelado, en_ruta o sin_estado (la regla de estados de Monday). */
  grupo: GrupoEstado;
  /** El estado tal cual en Monday («ENTREGADO», «PENDIENTE»…). */
  estado: string | null;
  /** El repartidor (columna «Delivery»). */
  repartidor: string | null;
  /** El día del reparto (el grupo del tablero), AAAA-MM-DD. */
  fecha: string | null;
  causa: string | null;
  /** De dónde salió: Monday (ciudad) o SISCORE (Servientrega, interior). Sin el campo, Monday. */
  fuente?: "monday" | "siscore";
  /** SISCORE: la guía, las visitas sin entregar y si la última es una novedad (cliente no localizado, teléfono apagado…). */
  guia?: string | null;
  visitas?: number;
  novedad?: boolean;
  /** Monday, tablero de devoluciones: lo que decidieron los asesores (DESINTEGRADO, PROCESADO, PENDIENTE). */
  asesores?: string | null;
  /**
   * El día del último movimiento (AAAA-MM-DD, 1 dic 2026, «días sin movimiento» de Logística): en Servientrega, el día de su estado actual; en Monday,
   * el último entre el día del reparto y la última actualización de la fila.
   */
  movidoEn?: string | null;
}

/**
 * La etiqueta corta de la entrega para la lista de Pedidos (13 nov 2026, pedido de Hernán: un pedido «En camino» debe decir lo que dice Monday —
 * POSPUESTO, FALLIDO, RECOLECTADO, DESINTEGRADO—). DESINTEGRADO de los asesores manda sobre el estado del repartidor; de interior, el estado de SISCORE.
 */
export function etiquetaEntrega(e: EntregaMonday | null | undefined): string | null {
  if (!e) return null;
  if (e.asesores && esDesintegrado(e.asesores)) return e.asesores.trim().toUpperCase();
  const estado = (e.estado ?? "").replace(/\s+/g, " ").trim();
  if (!estado) return null;
  return e.fuente === "siscore" ? `Servientrega: ${estado}` : estado.toUpperCase();
}

/**
 * Las filas de esas órdenes, de a 250 por consulta y 12 consultas a la vez (18 nov 2026, velocidad de Logística: de a una tardaba ~5 s con 3.800 pedidos);
 * null si alguna falla (sin la migración de la tabla).
 */
async function enTandas(ids: string[], consulta: (tanda: string[]) => PromiseLike<{ data: unknown[] | null; error: unknown }>): Promise<unknown[] | null> {
  const tandas: string[][] = [];
  // De a 250 (con más de ~350 la dirección de la consulta no entra) y 12 a la vez (21 dic 2026: Logística de Panamá lee ~6.000 pedidos).
  for (let i = 0; i < ids.length; i += 250) tandas.push(ids.slice(i, i + 250));
  const filas: unknown[] = [];
  for (let i = 0; i < tandas.length; i += 12) {
    const rs = await Promise.all(tandas.slice(i, i + 12).map(consulta));
    for (const r of rs) {
      if (r.error) return null;
      filas.push(...(r.data ?? []));
    }
  }
  return filas;
}

/**
 * Las filas de Monday de esas órdenes: las unidas por `orden_id` y las de una fila con varios pedidos que las nombra en `otras_ordenes` (migración 0369,
 * 26 nov 2026: el cliente pidió en dos tiendas y despacho los llevó en una sola fila), con `orden_id` puesto en esa orden. A esas no se les pasa el
 * monto cobrado: es el de toda la fila. Sin la migración, solo las de `orden_id`.
 */
export async function filasMondayDe(
  supabase: SupabaseClient,
  ids: string[],
  columnas: string,
): Promise<{ data: Record<string, unknown>[] | null; error: { message: string } | null }> {
  // Las dos consultas a la vez (21 dic 2026, velocidad).
  const [r, o] = await Promise.all([
    supabase.from("mon_despachos").select(columnas).in("orden_id", ids),
    supabase.from("mon_despachos").select(`${columnas}, otras_ordenes`).overlaps("otras_ordenes", ids),
  ]);
  if (r.error) return { data: null, error: r.error };
  const filas = [...((r.data ?? []) as unknown as Record<string, unknown>[])];
  if (!o.error)
    for (const x of (o.data ?? []) as unknown as Record<string, unknown>[]) {
      const { otras_ordenes, ...resto } = x;
      for (const id of (otras_ordenes as string[] | null) ?? [])
        if (ids.includes(id)) filas.push({ ...resto, orden_id: id, ...("monto_cobrado" in resto ? { monto_cobrado: null } : {}) });
    }
  return { data: filas, error: null };
}

/** La entrega más reciente de cada orden (por el día del reparto y la última actualización en Monday). */
export async function entregasDeOrdenes(supabase: SupabaseClient, ordenIds: string[]): Promise<Map<string, EntregaMonday>> {
  const mapa = new Map<string, EntregaMonday & { clave: string }>();
  const ids = [...new Set(ordenIds.filter(Boolean))];
  const filas = await enTandas(ids, (t) => filasMondayDe(supabase, t, "orden_id, estado, estado_grupo, courier, fecha_despacho, fecha_entrega, causa_rechazo, actualizado_monday, estado_asesores, observaciones_asesores"));
  if (!filas) return new Map();
  for (const d of filas as {
    orden_id: string;
    estado: string | null;
    estado_grupo: GrupoEstado;
    courier: string | null;
    fecha_despacho: string | null;
    fecha_entrega: string | null;
    causa_rechazo: string | null;
    actualizado_monday: string | null;
    estado_asesores?: string | null;
    observaciones_asesores?: string | null;
  }[]) {
    const fecha = d.fecha_entrega ?? d.fecha_despacho;
    // Manda un ENTREGADO, luego un DESINTEGRADO de los asesores y, entre lo demás, lo más reciente (`prioridadDespacho`).
    const clave = `${prioridadDespacho(d.estado_grupo, d.estado_asesores)}|${fecha ?? ""}|${d.actualizado_monday ?? ""}`;
    const previa = mapa.get(d.orden_id);
    if (previa && previa.clave >= clave) continue;
    const causa = causaDespacho(d.causa_rechazo, d.estado_asesores, d.observaciones_asesores);
    const actualizado = d.actualizado_monday ? diaEnPanama(d.actualizado_monday) : null;
    const movidoEn = [fecha, actualizado].filter((x): x is string => !!x).sort().at(-1) ?? null;
    mapa.set(d.orden_id, { clave, grupo: d.estado_grupo, estado: d.estado, repartidor: d.courier, fecha, causa, asesores: d.estado_asesores ?? null, movidoEn });
  }
  return new Map(
    [...mapa].map(([k, v]) => {
      const e: EntregaMonday & { clave?: string } = { ...v };
      delete e.clave;
      return [k, e];
    }),
  );
}

/**
 * Las guías de Servientrega (SISCORE, interior) de esas órdenes, como entregas (12 nov 2026): entregada, devuelta (= rechazado para Logística), con
 * novedad o en ruta; la guía, las visitas sin entregar y el último motivo. La más reciente por orden. Sin la migración 0280, ninguna.
 */
export async function guiasDeOrdenes(supabase: SupabaseClient, ordenIds: string[]): Promise<Map<string, EntregaMonday>> {
  const mapa = new Map<string, EntregaMonday & { clave: string }>();
  const ids = [...new Set(ordenIds.filter(Boolean))];
  const filas = await enTandas(ids, (t) => guiasPorOrdenes(supabase, "guia, orden_id, estado, estado_grupo, fecha_estado, fecha_emision, ultimo_motivo, visitas_sin_entregar", t));
  if (!filas) return new Map();
  for (const g of filas as {
    guia: string;
    orden_id: string;
    estado: string | null;
    estado_grupo: "entregado" | "devuelto" | "novedad" | "en_ruta";
    fecha_estado: string | null;
    fecha_emision: string | null;
    ultimo_motivo: string | null;
    visitas_sin_entregar: number;
  }[]) {
    const clave = `${g.fecha_emision ?? ""}|${g.fecha_estado ?? ""}`;
    const previa = mapa.get(g.orden_id);
    if (previa && previa.clave >= clave) continue;
    mapa.set(g.orden_id, {
      clave,
      fuente: "siscore",
      grupo: g.estado_grupo === "entregado" ? "entregado" : g.estado_grupo === "devuelto" ? "rechazado" : "en_ruta",
      estado: g.estado,
      repartidor: "Servientrega",
      fecha: g.fecha_estado,
      causa: g.ultimo_motivo,
      guia: g.guia,
      visitas: g.visitas_sin_entregar,
      novedad: g.estado_grupo === "novedad",
      movidoEn: g.fecha_estado ? String(g.fecha_estado).slice(0, 10) : null,
    });
  }
  return new Map(
    [...mapa].map(([k, v]) => {
      const e: EntregaMonday & { clave?: string } = { ...v };
      delete e.clave;
      return [k, e];
    }),
  );
}
