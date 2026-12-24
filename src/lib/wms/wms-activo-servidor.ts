// Lo que leen de la base las etiquetas «Stock actualizado» y «WMS» (24 dic 2026). Solo servidor. Si todavía no se corrió la migración 1217, no hay etiquetas y nada se rompe.

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { diaPanama } from "./salidas-venta";
import { conteoVigente, type BodegaWms, type ConteoDeBodega } from "./wms-activo";

const trozos = <T,>(l: T[], n: number): T[][] => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));

/**
 * Las bodegas propias del país con su estado en el WMS: las de las que salen las tiendas (`wms_tienda_bodega`) llevan `ventas`. El WMS se enciende producto por producto, cuando se cuenta
 * (24 dic 2026), así que no depende del modo de la tienda. Sin la migración 1063, ninguna bodega tiene tiendas.
 */
export async function cargarBodegasWms(supabase: SupabaseClient, propias: readonly { id: string; nombre: string }[]): Promise<BodegaWms[]> {
  const { data, error } = await supabase.from("wms_tienda_bodega").select("bodega_id");
  const conTiendas = new Set(error ? [] : ((data ?? []) as { bodega_id: string }[]).map((t) => t.bodega_id));
  return propias.map((b) => ({ bodegaId: b.id, nombre: b.nombre, ventas: conTiendas.has(b.id) }));
}

/**
 * El último conteo de cada producto en las bodegas dadas (`wms_ultimo_conteo`): el del Levantamiento (aunque coincidiera con el sistema), «Corregir stock» y «¿Cuánto hay?», con el día en
 * hora de Panamá y quién lo hizo. Por producto; sin la migración 1217, vacío.
 */
export async function cargarConteos(supabase: SupabaseClient, bodegas: readonly string[], skus: readonly string[] | null = null): Promise<Map<string, ConteoDeBodega[]>> {
  const mapa = new Map<string, ConteoDeBodega[]>();
  if (!bodegas.length) return mapa;
  type Fila = { sku_maestro_id: string; bodega_id: string; creado_en: string; usuario_id: string | null };
  const filas: Fila[] = [];
  for (const parte of skus ? trozos([...skus], 400) : [null]) {
    const r = await traerTodasConError<Fila>((d, h) => supabase.rpc("wms_ultimo_conteo", { p_bodegas: [...bodegas], p_skus: parte }).range(d, h));
    if (r.error) return mapa;
    filas.push(...(r.data ?? []));
  }
  const usuarios = [...new Set(filas.map((f) => f.usuario_id).filter((x): x is string => !!x))];
  const nombres = new Map<string, string>();
  for (const parte of trozos(usuarios, 100)) {
    const { data } = await supabase.from("perfiles").select("id, nombre").in("id", parte);
    for (const p of (data ?? []) as { id: string; nombre: string | null }[]) if (p.nombre) nombres.set(p.id, p.nombre);
  }
  for (const f of filas) {
    const dia = diaPanama(f.creado_en);
    // Un conteo anterior a `WMS_ACTIVO_DESDE` deja el producto desactualizado: sin etiquetas.
    if (!dia || !conteoVigente(dia)) continue;
    mapa.set(f.sku_maestro_id, [...(mapa.get(f.sku_maestro_id) ?? []), { bodegaId: f.bodega_id, dia, por: f.usuario_id ? (nombres.get(f.usuario_id) ?? null) : null }]);
  }
  return mapa;
}
