import type { SupabaseClient } from "@supabase/supabase-js";

type Supabase = SupabaseClient;

/**
 * Las guías de Servientrega (SISCORE) de esos pedidos (28 dic 2026): las que los tienen como pedido principal (`orden_id`) y las que los traen entre «otras» (`otras_ordenes`, migración 1248:
 * despacho juntó dos pedidos del cliente en una guía y la factura nombra los dos). A cada pedido de «otras» le llega la guía como si fuera suya, con su `orden_id`, para que el estado de la guía
 * (entregada, devuelta, con novedad) llegue a los dos. `columnas` tiene que incluir `orden_id`. Sin la migración solo cuentan las del pedido principal.
 */
export async function guiasPorOrdenes(supabase: Supabase, columnas: string, ids: string[]): Promise<{ data: Record<string, unknown>[] | null; error: { message: string } | null }> {
  if (!ids.length) return { data: [], error: null };
  const base = await supabase.from("tienda_guias").select(columnas).in("orden_id", ids);
  if (base.error) return { data: null, error: base.error };
  const filas = [...((base.data ?? []) as unknown as Record<string, unknown>[])];
  const pedidos = new Set(ids);
  // Sin la columna (migración sin correr) la consulta falla y esas guías simplemente no se reparten.
  const extra = await supabase.from("tienda_guias").select(`${columnas}, otras_ordenes`).overlaps("otras_ordenes", ids);
  if (!extra.error)
    for (const g of (extra.data ?? []) as unknown as Record<string, unknown>[])
      for (const id of (g.otras_ordenes as string[] | null) ?? []) if (pedidos.has(id)) filas.push({ ...g, orden_id: id });
  return { data: filas, error: null };
}
