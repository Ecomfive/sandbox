// Ingresos y costo de Shopify en el libro: apagados hasta que haya conexión real (9 dic 2026, pedido de María José, Oceans).
// Los números reales de las tiendas están en el Sheet. Mientras `fin_config.ingresos_shopify` no diga `{ "activo": true }`, la
// tarea «Dropi al portal financiero» no asienta «Ventas entregadas de Shopify» ni su costo, y retira los que ya asentó **solo
// desde el mes en que arranca el control del libro** (diciembre de 2026, `control-desde.ts`) y en meses abiertos (nunca lo
// conciliado ni lo de un mes cerrado). Lo anterior (sep–nov de 2026) se queda en el libro tal como está (10 dic 2026, revisión de
// Hernán: borrarlo dejaba esos meses sin ingresos de tiendas). Cada fila borrada queda en `fin_movimientos_borrados` (1001).

import type { SupabaseClient } from "@supabase/supabase-js";
import { leerControlDesde, mesControlado } from "./control-desde";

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

/** De lo asentado desde Shopify, lo que se puede retirar: de `desde` en adelante, en mes abierto y sin conciliar. */
export function idsARetirar(
  movimientos: readonly { id: string; periodo: string }[],
  desde: string,
  cerrados: ReadonlySet<string>,
  conciliados: ReadonlySet<string>,
): string[] {
  return movimientos.filter((m) => mesControlado(String(m.periodo), desde, cerrados) && !conciliados.has(m.id)).map((m) => m.id);
}

/** Retira lo asentado desde Shopify desde el mes de control, en meses abiertos y sin conciliar. Devuelve cuántos quitó. */
export async function retirarIngresosShopify(supabase: SupabaseClient): Promise<number> {
  const desde = await leerControlDesde(supabase);
  const [movs, cerrados] = await Promise.all([
    supabase.from("fin_movimientos").select("id, periodo").in("origen", [...ORIGENES_SHOPIFY]).gte("periodo", desde),
    supabase.from("fin_cierres").select("periodo").eq("estado", "cerrado"),
  ]);
  if (movs.error) throw new Error(movs.error.message);
  if (cerrados.error) throw new Error(cerrados.error.message);
  const filas = (movs.data ?? []).map((m) => ({ id: m.id as string, periodo: String(m.periodo) }));
  if (!filas.length) return 0;
  const pares = await supabase.from("conc_pares").select("movimiento_id").in("movimiento_id", filas.map((f) => f.id));
  if (pares.error) throw new Error(pares.error.message);
  const cerrado = new Set((cerrados.data ?? []).map((c) => String(c.periodo).slice(0, 10)));
  const conciliados = new Set((pares.data ?? []).map((p) => p.movimiento_id as string));
  const quitar = idsARetirar(filas, desde, cerrado, conciliados);
  if (!quitar.length) return 0;
  const { error } = await supabase.from("fin_movimientos").delete().in("id", quitar);
  if (error) throw new Error(error.message);
  return quitar.length;
}
