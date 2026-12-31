// La historia de ventas por tienda y mes (`fin_plan_historia`) pedida por trimestres a la vez (26 dic 2026): los 24 meses en una sola consulta se acercaban a los 8 segundos
// con que la base corta, y Planificación se quedaba sin historia. Cada mes se calcula por separado, así que juntar los trimestres da lo mismo que pedirlos de una vez.

import type { SupabaseClient } from "@supabase/supabase-js";
import { sumarMeses } from "@/lib/af4/fecha";
import { enFila } from "@/lib/supabase/en-fila";

const MESES_POR_TRAMO = 3;

/** Los meses `desde`…`hasta` (primeros de mes, los dos incluidos) en tramos de tres. */
export function tramosDeMeses(desde: string, hasta: string, tamano = MESES_POR_TRAMO): { desde: string; hasta: string }[] {
  const fin = `${hasta.slice(0, 7)}-01`;
  const r: { desde: string; hasta: string }[] = [];
  for (let d = `${desde.slice(0, 7)}-01`; d <= fin; d = sumarMeses(d, tamano)) {
    const h = sumarMeses(d, tamano - 1);
    r.push({ desde: d, hasta: h < fin ? h : fin });
  }
  return r;
}

export type HistoriaPlan = { data: Record<string, unknown>[]; error: null } | { data: null; error: { message: string; code?: string } };

/** Si un tramo falla, falla todo: una historia con meses de menos daría un pronóstico equivocado. */
export async function cargarHistoriaPlan(supabase: SupabaseClient, desde: string, hasta: string, unidades: string[] | null): Promise<HistoriaPlan> {
  const partes = await Promise.all(
    tramosDeMeses(desde, hasta).map((t) => enFila(() => supabase.rpc("fin_plan_historia", { p_desde: t.desde, p_hasta: t.hasta, p_unidades: unidades }))),
  );
  const mala = partes.find((p) => p.error);
  if (mala?.error) {
    console.error("fin_plan_historia:", mala.error.message);
    return { data: null, error: mala.error };
  }
  return { data: partes.flatMap((p) => (p.data ?? []) as Record<string, unknown>[]), error: null };
}

/** El aviso que toca: la base cortó la consulta por tiempo (57014) o falta la migración. */
export function avisoHistoria(error: { code?: string }, sinMigracion: string): string {
  return error.code === "57014" ? "La historia de ventas tardó demasiado en leerse. Vuelve a cargar la página en un momento." : sinMigracion;
}
