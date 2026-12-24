// Mermas y reclamos (migración 1035; regla de costeo del 16 dic 2026): lo que anotaron Recepción y Defectuosos, con su
// costo. Solo lo leen las pantallas de Finanzas (Costos de producto › Mermas y reclamos): bodega no ve costos.
// Sin permisos: los decide quien llama.

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { asumeDe, estadoDeCaso, tratamientoDe, type EstadoCaso, type Tienda, type Tratamiento } from "@/lib/wms/diferencias";
import { firmarPruebas, leerPruebas } from "@/lib/wms/diferencias-servidor";
import { agregarPadres, cargarCatalogoCostos } from "./cargar-hoja-costos";
import { costoEn } from "./hoja-costos";

export interface CasoMerma {
  id: string;
  numero: number;
  fecha: string;
  origen: string;
  motivo: string;
  tienda: string;
  asume: Tienda;
  producto: string;
  unidades: number;
  descripcion: string | null;
  compra: string | null;
  pedido: string | null;
  guia: string | null;
  transportista: string | null;
  fechaDevolucion: string | null;
  culpaNuestra: boolean;
  por: string | null;
  pruebas: { url: string; video: boolean }[];
  /** Costo por unidad: el guardado al aprobar o, si no, el de la compra (o el del producto ese día). */
  costo: number | null;
  monto: number | null;
  tratamiento: Tratamiento;
  estado: EstadoCaso;
  reclamoResultado: string | null;
  reclamoNota: string | null;
  reclamoPor: string | null;
  aprobadaPor: string | null;
  cobradoPor: string | null;
  movimientoId: string | null;
}

const num = (v: unknown) => (v === null || v === undefined ? 0 : Number(v) || 0);
const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

const COLUMNAS =
  "id, numero, fecha, origen, motivo, tienda, sku_maestro_id, producto, unidades, descripcion, pruebas, pedido, guia, transportista, fecha_devolucion, culpa_nuestra, asume, compra_id, compra_item_id, compra_codigo, creado_por_nombre, reclamo_resultado, reclamo_nota, reclamo_por_nombre, costo_unitario, merma_aprobada_en, merma_aprobada_por_nombre, movimiento_id, cobrado_en, cobrado_por_nombre";

export async function cargarMermas(supabase: SupabaseClient, opciones: { conPruebas?: boolean } = {}): Promise<{ casos: CasoMerma[] } | { error: string }> {
  const { data: pais } = await supabase.from("paises").select("id").eq("codigo", "PA").maybeSingle();
  if (!pais?.id) return { error: "No se encontró Panamá en los países." };
  const r = await traerTodasConError<Record<string, unknown>>((d, h) => supabase.from("wms_diferencias").select(COLUMNAS).eq("pais_id", pais.id).is("anulado_en", null).neq("origen", "baja_total").order("numero", { ascending: false }).range(d, h));
  if (r.error) return { error: "Falta correr en Supabase la migración 1035 (dañados y mermas) o la 1072 (pérdidas al libro)." };
  const filas = r.data ?? [];

  // El costo de cada caso: la fila de esa compra en la hoja; si la compra todavía no entró a la hoja, el costo de su línea
  // en Compras; y si no viene de una compra, el costo del producto ese día (la regla de la hoja).
  const skus = [...new Set(filas.map((f) => String(f.sku_maestro_id)))];
  const compras = [...new Set(filas.map((f) => f.compra_id).filter((x): x is string => typeof x === "string"))];
  const items = [...new Set(filas.map((f) => f.compra_item_id).filter((x): x is string => typeof x === "string"))];
  const deCompra = new Map<string, number>();
  for (let i = 0; i < compras.length; i += 150) {
    const { data } = await supabase.from("fin_costos_lotes").select("compra_id, sku_maestro_id, costo_total").eq("en_hoja_costos", true).in("compra_id", compras.slice(i, i + 150));
    for (const x of data ?? []) if (num(x.costo_total) > 0) deCompra.set(`${x.compra_id}|${x.sku_maestro_id}`, num(x.costo_total));
  }
  const deLinea = new Map<string, number>();
  for (let i = 0; i < items.length; i += 200) {
    const { data } = await supabase.from("wms_compra_items").select("id, costo_unitario").in("id", items.slice(i, i + 200));
    for (const x of data ?? []) if (num(x.costo_unitario) > 0) deLinea.set(String(x.id), num(x.costo_unitario));
  }
  const cat = filas.length ? await cargarCatalogoCostos(supabase) : null;
  if (cat) await agregarPadres(supabase, cat, skus);

  // Los mínimos de la regla se miran sobre todo lo anotado de ese motivo en la misma compra y producto.
  const delCaso = new Map<string, number>();
  const claveCaso = (f: Record<string, unknown>) => `${f.compra_id ?? f.id}|${f.sku_maestro_id}|${f.motivo}`;
  for (const f of filas) if (f.origen === "recepcion") delCaso.set(claveCaso(f), (delCaso.get(claveCaso(f)) ?? 0) + num(f.unidades));

  const firmas = opciones.conPruebas ? await firmarPruebas(supabase, filas.slice(0, 120).flatMap((f) => leerPruebas(f.pruebas).map((p) => p.ruta))) : new Map<string, string>();

  const casos = filas.map((f): CasoMerma => {
    const sku = String(f.sku_maestro_id);
    const fecha = String(f.fecha);
    const guardado = f.costo_unitario === null || f.costo_unitario === undefined ? null : num(f.costo_unitario);
    const vivo = (f.compra_id ? deCompra.get(`${f.compra_id}|${sku}`) : undefined) ?? (f.compra_item_id ? deLinea.get(String(f.compra_item_id)) : undefined) ?? (cat ? costoEn(cat, sku, fecha) : null) ?? null;
    const costo = guardado && guardado > 0 ? guardado : vivo;
    const culpaNuestra = f.culpa_nuestra === true;
    const base = { origen: String(f.origen), motivo: String(f.motivo), tienda: String(f.tienda), culpaNuestra };
    const asume = (f.asume as string | null) ?? null;
    const tratamiento = tratamientoDe({ ...base, asume, costo, unidadesDelCaso: delCaso.get(claveCaso(f)) ?? num(f.unidades) });
    const pierde = tratamiento !== "informativo";
    return {
      id: String(f.id),
      numero: num(f.numero),
      fecha,
      ...base,
      asume: asumeDe({ ...base, asume }),
      producto: String(f.producto),
      unidades: num(f.unidades),
      descripcion: (f.descripcion as string | null) ?? null,
      compra: (f.compra_codigo as string | null) ?? null,
      pedido: (f.pedido as string | null) ?? null,
      guia: (f.guia as string | null) ?? null,
      transportista: (f.transportista as string | null) ?? null,
      fechaDevolucion: (f.fecha_devolucion as string | null) ?? null,
      por: (f.creado_por_nombre as string | null) ?? null,
      pruebas: leerPruebas(f.pruebas).flatMap((p) => (firmas.has(p.ruta) ? [{ url: firmas.get(p.ruta)!, video: p.video }] : [])),
      costo,
      monto: pierde && costo ? r2(costo * num(f.unidades)) : null,
      tratamiento,
      estado: estadoDeCaso(tratamiento, {
        reclamoResultado: (f.reclamo_resultado as string | null) ?? null,
        mermaAprobadaEn: (f.merma_aprobada_en as string | null) ?? null,
        movimientoId: (f.movimiento_id as string | null) ?? null,
        cobradoEn: (f.cobrado_en as string | null) ?? null,
      }),
      reclamoResultado: (f.reclamo_resultado as string | null) ?? null,
      reclamoNota: (f.reclamo_nota as string | null) ?? null,
      reclamoPor: (f.reclamo_por_nombre as string | null) ?? null,
      aprobadaPor: (f.merma_aprobada_por_nombre as string | null) ?? null,
      cobradoPor: (f.cobrado_por_nombre as string | null) ?? null,
      movimientoId: (f.movimiento_id as string | null) ?? null,
    };
  });
  return { casos };
}
