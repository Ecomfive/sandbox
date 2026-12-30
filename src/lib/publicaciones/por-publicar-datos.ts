import { hoyPanama } from "@/lib/af4/fecha";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { PlataformaId } from "@/lib/plataformas";
import { conCompuestos, leerComponentes } from "@/lib/producto/descontinuado-pais";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { armarPorPublicar, type FilaPorPublicar, type StockBase } from "./por-publicar";
import { leerPublicacionesPais } from "./publicaciones-pais";

const unoDe = <T,>(r: T | T[] | null): T | null => (Array.isArray(r) ? (r[0] ?? null) : r);

/**
 * Lee lo que pide «Por publicar» para un país: los productos, las publicaciones de todas las plataformas del país (cada una con su regla de «activa»),
 * el stock de las bodegas del país y lo descontinuado ahí (un pack hereda el de sus simples).
 */
export async function cargarPorPublicar(supabase: SupabaseClient, pais: { id: string; codigo: string }, plataforma: PlataformaId): Promise<FilaPorPublicar[]> {
  const [productos, publicaciones, stock, descontinuados, componentes, esperas] = await Promise.all([
    traerTodasConError<{ id: string; codigo: string; nombre: string; tipo: string; clase: string; padre_id: string | null; numero: number | null; codigo_barras: string | null; foto_url: string | null; categoria_id: string | null }>((d, h) =>
      supabase.from("skus_maestros").select("id, codigo, nombre, tipo, clase, padre_id, numero, codigo_barras, foto_url, categoria_id").order("id").range(d, h),
    ),
    leerPublicacionesPais(supabase, pais),
    traerTodasConError<{ sku_maestro_id: string; fisico: number; wms_bodegas: unknown }>((d, h) =>
      supabase.from("wms_stock").select("sku_maestro_id, bodega_id, fisico, wms_bodegas!inner(nombre, pais_id)").eq("wms_bodegas.pais_id", pais.id).gt("fisico", 0).order("sku_maestro_id").order("bodega_id").range(d, h),
    ),
    supabase.from("skus_descontinuado_pais").select("sku_id, pais_id").eq("pais_id", pais.id),
    leerComponentes(supabase),
    // «En espera» va aparte: sin la migración 1058 la lista carga igual, sin esperas.
    supabase.from("por_publicar_espera").select("id, sku_maestro_id, plataforma, motivo, hasta, creado_por_nombre, creado_en").eq("pais_id", pais.id).is("quitado_en", null),
  ]);
  if (productos.error) throw new Error("No se pudieron leer los productos.");

  const stockPais: StockBase[] = (stock.data ?? []).map((s) => ({ skuId: s.sku_maestro_id, bodega: unoDe(s.wms_bodegas as { nombre: string } | null)?.nombre ?? "Bodega", unidades: Number(s.fisico) }));
  const directos = new Map<string, Set<string>>();
  for (const d of (descontinuados.error ? [] : descontinuados.data) ?? []) directos.set(d.sku_id as string, new Set([pais.id]));
  const enPais = new Set([...conCompuestos(directos, componentes)].filter(([, ids]) => ids.has(pais.id)).map(([id]) => id));

  return armarPorPublicar(
    plataforma,
    (productos.data ?? []).map((p) => ({ id: p.id, padreId: p.padre_id, clase: p.clase, tipo: p.tipo, codigo: p.codigo, nombre: p.nombre, numero: p.numero, barras: p.codigo_barras || null, foto: p.foto_url, categoria: p.categoria_id })),
    {
      publicaciones,
      stock: stockPais,
      descontinuados: enPais,
      hoy: hoyPanama(),
      esperas: (esperas.error ? [] : (esperas.data ?? [])).map((e) => ({
        id: e.id as string,
        skuId: e.sku_maestro_id as string,
        plataforma: (e.plataforma as PlataformaId | null) ?? null,
        motivo: e.motivo as string,
        hasta: (e.hasta as string | null) ?? null,
        quien: (e.creado_por_nombre as string) || "—",
        desde: e.creado_en as string,
      })),
    },
  );
}
