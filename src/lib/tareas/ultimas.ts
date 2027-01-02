import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * La última ejecución de cada tarea, preguntando por cada una. Mirar «las últimas 200» no sirve: Monday corre cada pocos
 * minutos y llena esa lista, así que las semanales y mensuales salían como «nunca corrió» (1 ene 2027).
 */
export async function ultimasPorTarea<T extends { tarea: string }>(supabase: SupabaseClient, claves: readonly string[], columnas: string): Promise<{ filas: T[]; error: string | null }> {
  const r = await Promise.all(
    claves.map((c) => supabase.from("fin_tareas_ejecuciones").select(columnas).eq("tarea", c).order("inicio", { ascending: false }).limit(1)),
  );
  return { filas: r.flatMap((x) => (x.data ?? []) as unknown as T[]), error: r.find((x) => x.error)?.error?.message ?? null };
}
