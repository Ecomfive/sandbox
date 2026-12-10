// Desde qué mes se controla el libro en el portal (9 dic 2026, pedido de María José, Oceans: «borrón y cuenta nueva»).
// Todo lo anterior a diciembre de 2026 se concilió y se cerró en el Sheet; «Revisar» y «Salud de datos» miden desde ese mes y
// no muestran meses cerrados. Se puede mover con `fin_config.control_desde` = { "mes": "AAAA-MM-01" }.

import type { SupabaseClient } from "@supabase/supabase-js";

export const CONTROL_DESDE = "2026-12-01";

const MES = /^\d{4}-\d{2}-01$/;

/** El mes guardado si es válido; si no, el de siempre. */
export function controlDesdeDe(valor: unknown): string {
  const mes = valor && typeof valor === "object" ? (valor as { mes?: unknown }).mes : null;
  return typeof mes === "string" && MES.test(mes) ? mes : CONTROL_DESDE;
}

export async function leerControlDesde(supabase: SupabaseClient): Promise<string> {
  const { data, error } = await supabase.from("fin_config").select("valor").eq("clave", "control_desde").maybeSingle();
  return error ? CONTROL_DESDE : controlDesdeDe(data?.valor);
}

/** Un mes se controla si es de `desde` en adelante y no está cerrado. */
export function mesControlado(periodo: string, desde: string, cerrados: ReadonlySet<string>): boolean {
  const p = periodo.slice(0, 10);
  return p >= desde && !cerrados.has(p);
}
