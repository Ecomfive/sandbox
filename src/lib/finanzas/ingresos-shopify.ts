// Ingresos y costo de Shopify en el libro: apagados hasta que haya conexión real (9 dic 2026, pedido de María José, Oceans).
// Los números reales de las tiendas están en el Sheet. Mientras `fin_config.ingresos_shopify` no diga `{ "activo": true }`, la
// tarea «Dropi al portal financiero» no asienta «Ventas entregadas de Shopify» ni su costo, y retira los que ya asentó en meses
// abiertos (nunca lo conciliado ni lo de un mes cerrado). Cada fila borrada queda en `fin_movimientos_borrados` (migración 1001).

import type { SupabaseClient } from "@supabase/supabase-js";

/** Los orígenes que asientan `fin_ingresos_desde_ordenes` (0964) y `fin_costos_desde_ordenes` (0967). */
export const ORIGENES_SHOPIFY = ["ordenes_shopify", "costo_ordenes_shopify"] as const;

/** Lo guardado en `fin_config.ingresos_shopify`: solo un `{ activo: true }` escrito los enciende. */
export function ingresosShopifyActivos(valor: unknown): boolean {
  return !!valor && typeof valor === "object" && (valor as { activo?: unknown }).activo === true;
}

export async function leerIngresosShopifyActivos(supabase: SupabaseClient): Promise<boolean> {
  const { data, error } = await supabase.from("fin_config").select("valor").eq("clave", "ingresos_shopify").maybeSingle();
  return !error && ingresosShopifyActivos(data?.valor);
}

/** Retira lo asentado desde Shopify en meses abiertos que no esté conciliado. Devuelve cuántos quitó. */
export async function retirarIngresosShopify(supabase: SupabaseClient): Promise<number> {
  const [movs, cerrados] = await Promise.all([
    supabase.from("fin_movimientos").select("id, periodo").in("origen", [...ORIGENES_SHOPIFY]),
    supabase.from("fin_cierres").select("periodo").eq("estado", "cerrado"),
  ]);
  if (movs.error) throw new Error(movs.error.message);
  const cerrado = new Set((cerrados.data ?? []).map((c) => String(c.periodo).slice(0, 10)));
  const candidatos = (movs.data ?? []).filter((m) => !cerrado.has(String(m.periodo).slice(0, 10))).map((m) => m.id as string);
  if (!candidatos.length) return 0;
  const pares = await supabase.from("conc_pares").select("movimiento_id").in("movimiento_id", candidatos);
  const conciliados = new Set((pares.data ?? []).map((p) => p.movimiento_id as string));
  const quitar = candidatos.filter((id) => !conciliados.has(id));
  if (!quitar.length) return 0;
  const { error } = await supabase.from("fin_movimientos").delete().in("id", quitar);
  if (error) throw new Error(error.message);
  return quitar.length;
}
