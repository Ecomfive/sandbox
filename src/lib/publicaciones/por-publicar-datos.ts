import type { SupabaseClient } from "@supabase/supabase-js";
import { compraCuenta } from "@/lib/compras/cuenta";
import { plataformasDePais, type PlataformaId } from "@/lib/plataformas";
import { conCompuestos, leerComponentes } from "@/lib/producto/descontinuado-pais";
import { idsDeDropi } from "@/lib/publicaciones/sincronizar-dropi";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { armarPorPublicar, type CompraBase, type FilaPorPublicar, type PublicacionBase, type StockBase } from "./por-publicar";

const unoDe = <T,>(r: T | T[] | null): T | null => (Array.isArray(r) ? (r[0] ?? null) : r);
const vacio = <T,>() => Promise.resolve({ data: [] as T[], error: null });

/**
 * Lee lo que pide «Por publicar» para un país: los productos, las publicaciones de todas las plataformas del país (cada una con su regla de «activa»),
 * el stock de las bodegas del país, las compras que cuentan para el país y lo descontinuado ahí (un pack hereda el de sus simples).
 */
export async function cargarPorPublicar(supabase: SupabaseClient, pais: { id: string; codigo: string }, plataforma: PlataformaId): Promise<FilaPorPublicar[]> {
  const hay = new Set(plataformasDePais(pais.codigo).map((p) => p.id));
  const [productos, dropi, stockDropi, drop, effi, dunamixfy, droplatam, stock, lineas, descontinuados, componentes] = await Promise.all([
    traerTodasConError<{ id: string; codigo: string; nombre: string; tipo: string; clase: string; padre_id: string | null; numero: number | null; codigo_barras: string | null; foto_url: string | null }>((d, h) =>
      supabase.from("skus_maestros").select("id, codigo, nombre, tipo, clase, padre_id, numero, codigo_barras, foto_url").order("id").range(d, h),
    ),
    hay.has("dropi")
      ? traerTodasConError<{ sku_maestro_id: string; dropi_id: string | null; estado: string | null; estado_publicacion: string | null }>((d, h) =>
          supabase.from("dropi_publicaciones").select("sku_maestro_id, dropi_id, estado, estado_publicacion").eq("pais_id", pais.id).not("sku_maestro_id", "is", null).order("id").range(d, h),
        )
      : vacio<{ sku_maestro_id: string; dropi_id: string | null; estado: string | null; estado_publicacion: string | null }>(),
    hay.has("dropi")
      ? traerTodasConError<{ dropi_producto_id: number; stock: number | null }>((d, h) =>
          supabase.from("dropi_productos_proveedor").select("dropi_producto_id, stock").eq("pais_id", pais.id).order("dropi_producto_id").range(d, h),
        )
      : vacio<{ dropi_producto_id: number; stock: number | null }>(),
    hay.has("drop")
      ? traerTodasConError<{ sku_maestro_id: string; codigo: string | null; estado: string; en_drop: boolean; inventario: number | null }>((d, h) =>
          supabase.from("drop_publicaciones").select("sku_maestro_id, codigo, estado, en_drop, inventario").eq("pais_id", pais.id).not("sku_maestro_id", "is", null).order("id").range(d, h),
        )
      : vacio<{ sku_maestro_id: string; codigo: string | null; estado: string; en_drop: boolean; inventario: number | null }>(),
    hay.has("effi")
      ? traerTodasConError<{ sku_maestro_id: string; effi_id: string | number; en_effi: boolean; stock_principal: number | null }>((d, h) =>
          supabase.from("effi_publicaciones").select("sku_maestro_id, effi_id, en_effi, stock_principal").eq("pais_id", pais.id).not("sku_maestro_id", "is", null).order("id").range(d, h),
        )
      : vacio<{ sku_maestro_id: string; effi_id: string | number; en_effi: boolean; stock_principal: number | null }>(),
    hay.has("dunamixfy")
      ? traerTodasConError<{ sku_maestro_id: string; dunamixfy_id: string | number; en_dunamixfy: boolean; activo: boolean | null; stock: number | null }>((d, h) =>
          supabase.from("dunamixfy_publicaciones").select("sku_maestro_id, dunamixfy_id, en_dunamixfy, activo, stock").eq("pais_id", pais.id).not("sku_maestro_id", "is", null).order("id").range(d, h),
        )
      : vacio<{ sku_maestro_id: string; dunamixfy_id: string | number; en_dunamixfy: boolean; activo: boolean | null; stock: number | null }>(),
    hay.has("droplatam")
      ? traerTodasConError<{ sku_maestro_id: string; dropi_id: string | number; en_droplatam: boolean; archivado: boolean | null; stock: number | null }>((d, h) =>
          supabase.from("droplatam_publicaciones").select("sku_maestro_id, dropi_id, en_droplatam, archivado, stock").eq("pais_id", pais.id).not("sku_maestro_id", "is", null).order("id").range(d, h),
        )
      : vacio<{ sku_maestro_id: string; dropi_id: string | number; en_droplatam: boolean; archivado: boolean | null; stock: number | null }>(),
    traerTodasConError<{ sku_maestro_id: string; fisico: number; wms_bodegas: unknown }>((d, h) =>
      supabase.from("wms_stock").select("sku_maestro_id, bodega_id, fisico, wms_bodegas!inner(nombre, pais_id)").eq("wms_bodegas.pais_id", pais.id).gt("fisico", 0).order("sku_maestro_id").order("bodega_id").range(d, h),
    ),
    traerTodasConError<{ sku_maestro_id: string; cantidad_pedida: number | null; wms_compras: unknown }>((d, h) =>
      supabase.from("wms_compra_items").select("sku_maestro_id, cantidad_pedida, wms_compras!inner(etapa, anulada_en, pais_id)").eq("wms_compras.pais_id", pais.id).order("id").range(d, h),
    ),
    supabase.from("skus_descontinuado_pais").select("sku_id, pais_id").eq("pais_id", pais.id),
    leerComponentes(supabase),
  ]);
  if (productos.error) throw new Error("No se pudieron leer los productos.");

  const stockPorDropi = new Map((stockDropi.data ?? []).map((s) => [String(s.dropi_producto_id), Number(s.stock ?? 0)]));
  const stockDeDropi = (dropiId: string | null): number | null => {
    const valores = idsDeDropi(dropiId).map((id) => stockPorDropi.get(String(id))).filter((v): v is number => v !== undefined);
    return valores.length ? valores.reduce((a, b) => a + b, 0) : null;
  };
  const numero = (n: number | null | undefined) => (n === null || n === undefined ? null : Number(n));

  const publicaciones: PublicacionBase[] = [
    ...(dropi.data ?? []).map((p) => ({
      skuId: p.sku_maestro_id,
      plataforma: "dropi" as const,
      id: p.dropi_id ?? "sin ID",
      activa: !!p.dropi_id && p.estado !== "archivado" && p.estado_publicacion !== "archivado" && p.estado_publicacion !== "borrador",
      borrador: p.estado_publicacion === "borrador",
      stock: stockDeDropi(p.dropi_id),
    })),
    ...(drop.data ?? []).map((p) => ({ skuId: p.sku_maestro_id, plataforma: "drop" as const, id: p.codigo ?? "Drop", activa: p.en_drop && p.estado === "activo", stock: numero(p.inventario) })),
    ...(effi.data ?? []).map((p) => ({ skuId: p.sku_maestro_id, plataforma: "effi" as const, id: String(p.effi_id), activa: !!p.en_effi, stock: numero(p.stock_principal) })),
    ...(dunamixfy.data ?? []).map((p) => ({ skuId: p.sku_maestro_id, plataforma: "dunamixfy" as const, id: `#${p.dunamixfy_id}`, activa: !!p.en_dunamixfy && p.activo !== false, stock: numero(p.stock) })),
    ...(droplatam.data ?? []).map((p) => ({ skuId: p.sku_maestro_id, plataforma: "droplatam" as const, id: String(p.dropi_id), activa: !!p.en_droplatam && !p.archivado, stock: numero(p.stock) })),
  ];
  const stockPais: StockBase[] = (stock.data ?? []).map((s) => ({ skuId: s.sku_maestro_id, bodega: unoDe(s.wms_bodegas as { nombre: string } | null)?.nombre ?? "Bodega", unidades: Number(s.fisico) }));
  const compras: CompraBase[] = [];
  for (const l of lineas.data ?? []) {
    const c = unoDe(l.wms_compras as { etapa: string; anulada_en: string | null } | null);
    if (!c || !l.sku_maestro_id || !compraCuenta({ etapa: c.etapa, anulada: !!c.anulada_en })) continue;
    compras.push({ skuId: l.sku_maestro_id, unidades: Number(l.cantidad_pedida ?? 0), llego: c.etapa === "completado" });
  }
  const directos = new Map<string, Set<string>>();
  for (const d of (descontinuados.error ? [] : descontinuados.data) ?? []) directos.set(d.sku_id as string, new Set([pais.id]));
  const enPais = new Set([...conCompuestos(directos, componentes)].filter(([, ids]) => ids.has(pais.id)).map(([id]) => id));

  return armarPorPublicar(
    plataforma,
    (productos.data ?? []).map((p) => ({ id: p.id, padreId: p.padre_id, clase: p.clase, tipo: p.tipo, codigo: p.codigo, nombre: p.nombre, numero: p.numero, barras: p.codigo_barras || null, foto: p.foto_url })),
    { publicaciones, stock: stockPais, compras, descontinuados: enPais },
  );
}
