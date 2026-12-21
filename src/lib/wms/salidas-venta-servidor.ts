// Solo servidor (usa la clave de servicio que le pasan); sin `server-only` para poder correrlo también desde los scripts de sincronización.

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { aplicarEnBodega } from "@/lib/ventas/stock";
import { FASES_QUE_SALIERON, planificarOrden, salidaDe, type LineaConciliar } from "./salidas-venta";

// Conciliador de salidas por venta (21 dic 2026). Los pedidos cambian de fase por muchos caminos (el botón del sistema, Monday, Servientrega,
// Drop, Shopify), y no todos pasan por `moverFase`. Este recorrido es la red de seguridad: mira lo que ya salió de cada tienda con bodega y
// deja el inventario al día. Se puede correr cuantas veces haga falta: lo ya descontado no se vuelve a tocar.

export interface TiendaConBodega {
  unidadId: string;
  nombre: string;
  bodegaId: string;
  bodega: string;
  desde: string;
  modo: "sombra" | "activo";
}

export interface ResumenConciliacion {
  descontadas: number;
  simuladas: number;
  liberadas: number;
  conProblema: number;
  errores: string[];
}

const VACIO = (): ResumenConciliacion => ({ descontadas: 0, simuladas: 0, liberadas: 0, conProblema: 0, errores: [] });
const trozos = <T,>(l: T[], n: number): T[][] => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));
const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** Las tiendas que ya tienen bodega en el WMS. Antes de la migración 1063 no hay ninguna. */
export async function tiendasConBodega(supabase: SupabaseClient): Promise<TiendaConBodega[]> {
  const { data, error } = await supabase.from("wms_tienda_bodega").select("unidad_id, bodega_id, desde, modo, fin_unidades(nombre), wms_bodegas(nombre)");
  if (error || !data) return [];
  return (data as unknown as { unidad_id: string; bodega_id: string; desde: string; modo: string; fin_unidades: { nombre: string } | null; wms_bodegas: { nombre: string } | null }[])
    .filter((t) => DIA.test(String(t.desde)))
    .map((t) => ({ unidadId: t.unidad_id, nombre: t.fin_unidades?.nombre ?? "Tienda", bodegaId: t.bodega_id, bodega: t.wms_bodegas?.nombre ?? "Bodega", desde: String(t.desde), modo: t.modo === "activo" ? "activo" : "sombra" }));
}

interface FilaOrden {
  id: string;
  numero: string;
  fase: string | null;
  stock_reservado: boolean | null;
  stock_descontado: boolean | null;
  despachada_en: string | null;
  entregada_en: string | null;
  fecha_envio: string | null;
  fecha: string | null;
}

const COLUMNAS = "id, numero, fase, stock_reservado, stock_descontado, despachada_en, entregada_en, fecha_envio, fecha";

async function lineasDe(supabase: SupabaseClient, ids: string[]): Promise<Map<string, LineaConciliar[]>> {
  const por = new Map<string, LineaConciliar[]>();
  for (const parte of trozos(ids, 100)) {
    const { data } = await supabase.from("ven_orden_lineas").select("orden_id, producto, sku, sku_maestro_id, cantidad").in("orden_id", parte).eq("es_servicio", false);
    for (const l of (data ?? []) as { orden_id: string; producto: string | null; sku: string | null; sku_maestro_id: string | null; cantidad: number | string }[]) {
      const lista = por.get(l.orden_id) ?? [];
      lista.push({ producto: l.producto, sku: l.sku?.trim() || null, skuMaestroId: l.sku_maestro_id, cantidad: Math.max(1, Math.round(Number(l.cantidad) || 1)) });
      por.set(l.orden_id, lista);
    }
  }
  return por;
}

async function conciliarTienda(supabase: SupabaseClient, t: TiendaConBodega, r: ResumenConciliacion): Promise<void> {
  // Los que salieron desde el corte y todavía no descontaron, y los cancelados que habían reservado.
  const salieron = await traerTodasLasFilas<FilaOrden>((a, b) =>
    supabase
      .from("ven_ordenes")
      .select(COLUMNAS)
      .eq("unidad_id", t.unidadId)
      .in("fase", [...FASES_QUE_SALIERON])
      .eq("stock_descontado", false)
      .or(`despachada_en.gte.${t.desde},entregada_en.gte.${t.desde},fecha_envio.gte.${t.desde},fecha.gte.${t.desde}`)
      .order("id")
      .range(a, b),
  );
  const canceladas = t.modo === "activo"
    ? await traerTodasLasFilas<FilaOrden>((a, b) => supabase.from("ven_ordenes").select(COLUMNAS).eq("unidad_id", t.unidadId).eq("fase", "cancelada").eq("stock_reservado", true).eq("stock_descontado", false).order("id").range(a, b))
    : [];
  const ordenes = [...salieron, ...canceladas];
  if (!ordenes.length) return;
  const lineas = await lineasDe(supabase, ordenes.map((o) => o.id));
  const control: { orden_id: string; unidad_id: string; estado: string; detalle: string | null; lineas: number; revisada_en: string }[] = [];
  const ahora = new Date().toISOString();

  for (const o of ordenes) {
    const ls = lineas.get(o.id) ?? [];
    const plan = planificarOrden({ fase: o.fase, stockReservado: !!o.stock_reservado, stockDescontado: !!o.stock_descontado, salidaEn: salidaDe(o), lineas: ls }, t.desde);
    if (plan.accion === "nada") continue;
    const fila = (estado: string, detalle: string | null) => control.push({ orden_id: o.id, unidad_id: t.unidadId, estado, detalle, lineas: ls.length, revisada_en: ahora });

    if (plan.accion === "problema") {
      r.conProblema++;
      fila("con_problema", plan.detalle);
      continue;
    }
    if (t.modo === "sombra") {
      if (plan.accion === "despachar") {
        r.simuladas++;
        fila("simulada", null);
      }
      continue;
    }

    if (plan.accion === "liberar") {
      const e = await aplicarEnBodega(supabase, t.bodegaId, o.id, o.numero, "liberacion");
      if (e) {
        r.errores.push(`${o.numero}: ${e}`);
        continue;
      }
      await supabase.from("ven_ordenes").update({ stock_reservado: false }).eq("id", o.id);
      r.liberadas++;
      continue;
    }

    // Despachar: primero se reclama el pedido (si otra corrida o el botón del sistema ya lo descontó, no se repite) y luego se mueve el inventario.
    const { data: reclamado } = await supabase.from("ven_ordenes").update({ stock_descontado: true }).eq("id", o.id).eq("stock_descontado", false).select("id");
    if (!reclamado?.length) continue;
    const e = (!o.stock_reservado ? await aplicarEnBodega(supabase, t.bodegaId, o.id, o.numero, "reserva") : null) ?? (await aplicarEnBodega(supabase, t.bodegaId, o.id, o.numero, "despacho"));
    if (e) {
      await supabase.from("ven_ordenes").update({ stock_descontado: false }).eq("id", o.id);
      r.conProblema++;
      r.errores.push(`${o.numero}: ${e}`);
      fila("con_problema", `No se pudo descontar: ${e}`.slice(0, 300));
      continue;
    }
    await supabase.from("ven_ordenes").update({ stock_reservado: false }).eq("id", o.id);
    r.descontadas++;
    fila("descontada", null);
  }

  for (const parte of trozos(control, 200)) {
    const { error } = await supabase.from("wms_venta_control").upsert(parte, { onConflict: "orden_id" });
    if (error) r.errores.push(`Control: ${error.message}`);
  }
}

/**
 * Revisa lo que salió de las tiendas con bodega y deja el inventario al día (o, en «sombra», anota lo que haría). Nunca lanza: lo que falle
 * queda en `errores`, para que quien la llama (una sincronización) no se caiga por esto.
 */
export async function conciliarSalidasVenta(supabase: SupabaseClient, unidadId?: string): Promise<ResumenConciliacion> {
  const r = VACIO();
  try {
    for (const t of (await tiendasConBodega(supabase)).filter((x) => !unidadId || x.unidadId === unidadId)) {
      try {
        await conciliarTienda(supabase, t, r);
      } catch (e) {
        r.errores.push(`${t.nombre}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } catch (e) {
    r.errores.push(e instanceof Error ? e.message : String(e));
  }
  return r;
}
