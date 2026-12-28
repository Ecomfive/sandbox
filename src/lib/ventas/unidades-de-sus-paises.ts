// Los reportes de ventas en Excel son de toda la empresa, pero quien tiene los países limitados solo descarga los de sus países (28 dic 2026, revisión de seguridad).

import type { SupabaseClient } from "@supabase/supabase-js";
import { idsPaisesPermitidos } from "@/lib/seguridad/fila-pais";

/** Las tiendas (`fin_unidades`) de los países de la persona; null = todas. Si no se pueden leer, lanza: nunca «todas». */
export async function unidadesDeSusPaises(supabase: SupabaseClient, permitidos: string[] | null): Promise<string[] | null> {
  const paises = await idsPaisesPermitidos(supabase, permitidos);
  if (paises === null) return null;
  if (!paises.length) return [];
  const { data, error } = await supabase.from("fin_unidades").select("id").in("pais_id", paises);
  if (error) throw new Error("No se pudieron leer las tiendas de tus países.");
  return (data ?? []).map((u) => u.id as string);
}

/** Deja en la consulta solo esas tiendas (`unidad_id`); con null no cambia nada. */
export function soloDeUnidades<Q>(consulta: Q, unidades: string[] | null): Q {
  return unidades === null ? consulta : (consulta as unknown as { in: (columna: string, valores: string[]) => Q }).in("unidad_id", unidades);
}
