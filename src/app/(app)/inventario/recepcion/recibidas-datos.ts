import type { SupabaseClient } from "@supabase/supabase-js";
import { hoyPanama } from "@/lib/af4/fecha";
import { DIAS_RECIBIDAS } from "@/lib/wms/recepcion-correccion";
import type { CorreccionVista, DiferenciaVista, LineaRecibida } from "./recibidas";

const MAX_LINEAS = 800;
const uno = <T,>(r: T | T[] | null | undefined): T | null => (Array.isArray(r) ? (r[0] ?? null) : (r ?? null));
const trozos = <T,>(xs: T[], n: number): T[][] => {
  const salida: T[][] = [];
  for (let i = 0; i < xs.length; i += n) salida.push(xs.slice(i, i + n));
  return salida;
};
/** El día de hace `dias` días (AAAA-MM-DD). */
function haceDias(hoy: string, dias: number): string {
  const [a, m, d] = hoy.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d - dias)).toISOString().slice(0, 10);
}

interface FilaItem {
  id: string;
  compra_id: string;
  cantidad_pedida: number;
  cantidad_recibida: number;
  fecha_recepcion: string | null;
  bodega_id: string | null;
  notas: string | null;
  skus_maestros: { codigo: string; nombre: string; foto_url: string | null; numero: number | null; codigo_barras: string | null; maneja_vencimiento: boolean } | { codigo: string; nombre: string; foto_url: string | null; numero: number | null; codigo_barras: string | null; maneja_vencimiento: boolean }[] | null;
  wms_compras: { codigo: string | null; nombre: string } | { codigo: string | null; nombre: string }[] | null;
}

/** En la nota de la línea quedan las correcciones («Recepción corregida de 1000 a 100: …»); ya salen aparte, con quién y cuándo. */
const sinCorrecciones = (nota: string | null): string | null => {
  const limpia = (nota ?? "")
    .split(" · ")
    .filter((s) => !s.startsWith("Recepción corregida de"))
    .join(" · ")
    .trim();
  return limpia || null;
};

/**
 * Lo recibido de las compras del país en los últimos `DIAS_RECIBIDAS` días (22 dic 2026, pedido de Dinora vía Jhokser: poder corregir una recepción y que María José y Francis vean el detalle): cada
 * línea con lo pedido, lo recibido, la bodega, lo que se anotó en Mermas y reclamos y las correcciones que ya tiene. Sin la migración 1073 las correcciones no se leen (`sinMigracion`).
 */
export async function cargarRecibidas(supabase: SupabaseClient, paisId: string): Promise<{ lineas: LineaRecibida[]; sinMigracion: boolean; error: boolean; hayMas: boolean }> {
  const desde = haceDias(hoyPanama(), DIAS_RECIBIDAS);
  const { data, error } = await supabase
    .from("wms_compra_items")
    .select("id, compra_id, cantidad_pedida, cantidad_recibida, fecha_recepcion, bodega_id, notas, skus_maestros(codigo, nombre, foto_url, numero, codigo_barras, maneja_vencimiento), wms_compras!inner(codigo, nombre, pais_id, anulada_en)")
    .not("cantidad_recibida", "is", null)
    .gte("fecha_recepcion", desde)
    .eq("wms_compras.pais_id", paisId)
    .is("wms_compras.anulada_en", null)
    .order("fecha_recepcion", { ascending: false })
    .order("actualizado_en", { ascending: false })
    .limit(MAX_LINEAS);
  if (error) return { lineas: [], sinMigracion: false, error: true, hayMas: false };
  const filas = (data ?? []) as unknown as FilaItem[];
  const ids = filas.map((f) => f.id);

  const [correcciones, diferencias, bodegas] = await Promise.all([
    Promise.all(
      trozos(ids, 100).map((parte) =>
        supabase.from("wms_recepcion_correcciones").select("id, compra_item_id, antes, despues, sin_inventario, motivo, creado_por_nombre, creado_en").in("compra_item_id", parte).order("creado_en", { ascending: false }),
      ),
    ),
    Promise.all(trozos(ids, 100).map((parte) => supabase.from("wms_diferencias").select("compra_item_id, numero, motivo, unidades").in("compra_item_id", parte).eq("origen", "recepcion").is("anulado_en", null))),
    (async () => {
      const bodegaIds = [...new Set(filas.map((f) => f.bodega_id).filter((b): b is string => !!b))];
      return bodegaIds.length ? supabase.from("wms_bodegas").select("id, nombre").in("id", bodegaIds) : { data: [] as { id: string; nombre: string }[] };
    })(),
  ]);
  // Sin la migración 1073 todo carga, solo que sin correcciones.
  const sinMigracion = correcciones.some((c) => c.error?.code === "42P01" || c.error?.code === "PGRST205");

  const correccionesDe = new Map<string, CorreccionVista[]>();
  for (const c of correcciones.flatMap((r) => (r.data ?? []) as { id: string; compra_item_id: string; antes: number; despues: number; sin_inventario: boolean; motivo: string; creado_por_nombre: string | null; creado_en: string }[])) {
    const lista = correccionesDe.get(c.compra_item_id) ?? [];
    lista.push({ id: c.id, antes: c.antes, despues: c.despues, sinInventario: c.sin_inventario, motivo: c.motivo, por: c.creado_por_nombre, en: c.creado_en });
    correccionesDe.set(c.compra_item_id, lista);
  }
  const diferenciasDe = new Map<string, DiferenciaVista[]>();
  for (const d of diferencias.flatMap((r) => (r.data ?? []) as { compra_item_id: string; numero: number; motivo: string; unidades: number }[])) {
    const lista = diferenciasDe.get(d.compra_item_id) ?? [];
    lista.push({ numero: Number(d.numero), motivo: d.motivo, unidades: Number(d.unidades) });
    diferenciasDe.set(d.compra_item_id, lista);
  }
  const nombreBodega = new Map(((bodegas.data ?? []) as { id: string; nombre: string }[]).map((b) => [b.id, b.nombre]));

  const lineas: LineaRecibida[] = [];
  for (const f of filas) {
    const s = uno(f.skus_maestros);
    const c = uno(f.wms_compras);
    if (!s) continue;
    lineas.push({
      id: f.id,
      compraId: f.compra_id,
      compraCodigo: c?.codigo ?? "Compra",
      compraNombre: c?.nombre ?? "",
      codigo: s.codigo,
      nombre: s.nombre,
      foto: s.foto_url,
      numero: s.numero ?? null,
      barras: s.codigo_barras ?? null,
      pedida: Number(f.cantidad_pedida),
      recibida: Number(f.cantidad_recibida),
      fecha: f.fecha_recepcion,
      bodega: f.bodega_id ? (nombreBodega.get(f.bodega_id) ?? "Bodega") : null,
      yaContada: f.bodega_id === null,
      nota: sinCorrecciones(f.notas),
      manejaVencimiento: s.maneja_vencimiento === true,
      diferencias: diferenciasDe.get(f.id) ?? [],
      correcciones: correccionesDe.get(f.id) ?? [],
    });
  }
  return { lineas, sinMigracion, error: false, hayMas: filas.length >= MAX_LINEAS };
}
