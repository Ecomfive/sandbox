// Pedidos programados (migración 0376): lo que lee y guarda el servidor. Las reglas están en programados.ts.

import type { SupabaseClient } from "@supabase/supabase-js";
import { conNovedad } from "./gestion-atc";
import { etiquetasDe } from "./ordenes-finanzas";
import { ordenarProgramados, resultadoDePedido, type FilaProgramado, type ResultadoProgramado } from "./programados";

const ES_TABLA_FALTANTE = (m: string) => /tienda_programados|schema cache|does not exist/i.test(m);

export interface ProgramadosDeTiendas {
  filas: FilaProgramado[];
  /** Cerrados desde el día 1 del mes (hora de Panamá). */
  recuperadosMes: number;
  perdidosMes: number;
  /** Sin la migración 0376. */
  faltaMigracion: boolean;
}

/** Un pedido anulado o devuelto (en Shopify o por Monday/Servientrega). */
const cancelado = (o: { fase?: string | null; estado_entrega?: string | null }) => ["cancelada", "devuelta"].includes(String(o.fase ?? "")) || o.estado_entrega === "cancelada";

/**
 * Los programados que siguen esperando en esas tiendas (unidades de Finanzas), con su pedido, cliente, producto y total, de la fecha más próxima a la
 * más lejana; y cuántos se recuperaron o se perdieron este mes. Un programado cuyo pedido ya salió de «novedad» por otro lado (lo confirmaron en
 * Shopify, se anuló, Monday lo dio por entregado) se cierra aquí con su resultado.
 */
export async function programadosDeTiendas(
  supabase: SupabaseClient,
  unidades: { id: string; nombre: string }[],
  inicioMes: string,
): Promise<ProgramadosDeTiendas> {
  const vacio = { filas: [], recuperadosMes: 0, perdidosMes: 0, faltaMigracion: false };
  if (!unidades.length) return vacio;
  const ids = unidades.map((u) => u.id);
  const nombreDe = new Map(unidades.map((u) => [u.id, u.nombre]));
  const { data: abiertos, error } = await supabase
    .from("tienda_programados")
    .select("orden_id, unidad_id, fecha, dijo, asesora_nombre")
    .in("unidad_id", ids)
    .is("resultado", null)
    .order("fecha")
    .limit(1000);
  if (error) return { ...vacio, faltaMigracion: ES_TABLA_FALTANTE(error.message) };
  const lista = (abiertos ?? []) as { orden_id: string; unidad_id: string; fecha: string; dijo: string | null; asesora_nombre: string | null }[];
  const ordenIds = lista.map((p) => p.orden_id);
  const ordenes = new Map<string, { numero: string; total: number | null; etiquetas: string | null; fase: string | null; estado_entrega: string | null }>();
  const clientes = new Map<string, string | null>();
  const productos = new Map<string, string>();
  for (let i = 0; i < ordenIds.length; i += 200) {
    const parte = ordenIds.slice(i, i + 200);
    const [o, c, l] = await Promise.all([
      supabase.from("ven_ordenes").select("id, numero, total, etiquetas, fase, estado_entrega").in("id", parte),
      supabase.from("ven_ordenes_clientes").select("orden_id, nombre").in("orden_id", parte),
      supabase.from("ven_orden_lineas").select("orden_id, producto, cantidad, es_servicio, linea").in("orden_id", parte).order("linea"),
    ]);
    for (const x of (o.data ?? []) as { id: string; numero: string; total: number | null; etiquetas: string | null; fase: string | null; estado_entrega: string | null }[]) ordenes.set(x.id, x);
    for (const x of (c.data ?? []) as { orden_id: string; nombre: string | null }[]) clientes.set(x.orden_id, x.nombre);
    for (const x of (l.data ?? []) as { orden_id: string; producto: string | null; cantidad: number | null; es_servicio: boolean | null }[]) {
      if (x.es_servicio || !x.producto) continue;
      const previo = productos.get(x.orden_id);
      const este = `${x.producto}${Number(x.cantidad) > 1 ? ` x${x.cantidad}` : ""}`;
      productos.set(x.orden_id, previo ? (previo.endsWith("…") ? previo : `${previo} y más…`) : este);
    }
  }

  // Los que ya salieron de «novedad» se cierran (el pedido ya no está: también).
  const cerrar = new Map<ResultadoProgramado, string[]>([
    ["recuperado", []],
    ["perdido", []],
  ]);
  const filas: FilaProgramado[] = [];
  for (const p of lista) {
    const o = ordenes.get(p.orden_id);
    const r = o ? resultadoDePedido({ cancelado: cancelado(o), conNovedad: conNovedad(etiquetasDe(o.etiquetas)) }) : "perdido";
    if (r) {
      cerrar.get(r)!.push(p.orden_id);
      continue;
    }
    filas.push({
      ordenId: p.orden_id,
      fecha: String(p.fecha).slice(0, 10),
      numero: String(o!.numero ?? ""),
      tienda: nombreDe.get(p.unidad_id) ?? "",
      cliente: clientes.get(p.orden_id) ?? null,
      producto: productos.get(p.orden_id) ?? null,
      total: o!.total === null || o!.total === undefined ? null : Number(o!.total),
      dijo: p.dijo,
      asesora: p.asesora_nombre,
    });
  }
  const ahora = new Date().toISOString();
  for (const [resultado, lista] of cerrar)
    if (lista.length) await supabase.from("tienda_programados").update({ resultado, cerrado_en: ahora }).in("orden_id", lista).is("resultado", null);

  const contar = (resultado: ResultadoProgramado) =>
    supabase
      .from("tienda_programados")
      .select("orden_id", { count: "exact", head: true })
      .in("unidad_id", ids)
      .eq("resultado", resultado)
      .gte("cerrado_en", `${inicioMes}T00:00:00-05:00`)
      .then((r) => r.count ?? 0);
  const [recuperadosMes, perdidosMes] = await Promise.all([contar("recuperado"), contar("perdido")]);
  return { filas: ordenarProgramados(filas), recuperadosMes, perdidosMes, faltaMigracion: false };
}

/** La fecha programada de un pedido que sigue esperando, o null (sin la migración, null). Para la ficha. */
export async function programadoDeOrden(supabase: SupabaseClient, ordenId: string): Promise<{ fecha: string; dijo: string | null } | null> {
  const { data, error } = await supabase.from("tienda_programados").select("fecha, dijo").eq("orden_id", ordenId).is("resultado", null).maybeSingle();
  if (error || !data) return null;
  return { fecha: String(data.fecha).slice(0, 10), dijo: (data.dijo as string | null) ?? null };
}

/** Guarda (o cambia) la fecha programada de un pedido. Devuelve el error en palabras, o null. */
export async function guardarProgramado(
  supabase: SupabaseClient,
  d: { ordenId: string; unidadId: string | null; fecha: string; dijo: string | null; asesoraId: string; asesoraNombre: string },
): Promise<string | null> {
  const { data: previo, error: e0 } = await supabase.from("tienda_programados").select("veces, resultado").eq("orden_id", d.ordenId).maybeSingle();
  if (e0) return ES_TABLA_FALTANTE(e0.message) ? "Falta correr en Supabase la migración 0376 (pedidos programados): la fecha no se guardó." : "No se pudo guardar la fecha.";
  const ahora = new Date().toISOString();
  const fila = {
    orden_id: d.ordenId,
    unidad_id: d.unidadId,
    fecha: d.fecha,
    dijo: d.dijo ? d.dijo.slice(0, 500) : null,
    asesora_id: d.asesoraId,
    asesora_nombre: d.asesoraNombre.slice(0, 120),
    veces: previo ? Number(previo.veces ?? 1) + 1 : 1,
    actualizado_en: ahora,
    resultado: null,
    cerrado_en: null,
    ...(previo ? {} : { creado_en: ahora }),
  };
  const { error } = await supabase.from("tienda_programados").upsert(fila, { onConflict: "orden_id" });
  return error ? "No se pudo guardar la fecha." : null;
}

/** Cierra el programado de un pedido (al confirmarlo: recuperado; al anularlo: perdido). Sin programado o sin la migración, no hace nada. */
export async function cerrarProgramado(supabase: SupabaseClient, ordenId: string, resultado: ResultadoProgramado): Promise<void> {
  await supabase.from("tienda_programados").update({ resultado, cerrado_en: new Date().toISOString() }).eq("orden_id", ordenId).is("resultado", null);
}
