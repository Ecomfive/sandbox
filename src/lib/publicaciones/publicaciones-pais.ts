import type { SupabaseClient } from "@supabase/supabase-js";
import { plataformasDePais } from "@/lib/plataformas";
import { idsDeDropi } from "@/lib/publicaciones/sincronizar-dropi";
import { traerTodasConError } from "@/lib/supabase/paginar";
import type { PublicacionBase } from "./por-publicar";

const vacio = <T,>() => Promise.resolve({ data: [] as T[], error: null });

/**
 * Las publicaciones con producto vinculado de todas las plataformas de un país, cada una con su regla de «activa» y su stock allá. La usan «Por publicar» de Gestión de IDs y Prepublicación
 * (30 dic 2026): las dos deciden con lo mismo si un producto ya está publicado.
 */
export async function leerPublicacionesPais(supabase: SupabaseClient, pais: { id: string; codigo: string }): Promise<PublicacionBase[]> {
  const hay = new Set(plataformasDePais(pais.codigo).map((p) => p.id));
  const [dropi, stockDropi, drop, effi, dunamixfy, droplatam] = await Promise.all([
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
  ]);

  const stockPorDropi = new Map((stockDropi.data ?? []).map((s) => [String(s.dropi_producto_id), Number(s.stock ?? 0)]));
  const stockDeDropi = (dropiId: string | null): number | null => {
    const valores = idsDeDropi(dropiId).map((id) => stockPorDropi.get(String(id))).filter((v): v is number => v !== undefined);
    return valores.length ? valores.reduce((a, b) => a + b, 0) : null;
  };
  const numero = (n: number | null | undefined) => (n === null || n === undefined ? null : Number(n));

  return [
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
}
