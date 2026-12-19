import type { SupabaseClient } from "@supabase/supabase-js";
import type { EmpresaRastreo, SituacionRastreo } from "./rastreo-cr";

export interface RastreoCorto {
  empresa: EmpresaRastreo;
  estado: string | null;
  situacion: SituacionRastreo | null;
  leidoEn: string | null;
}

/** Lo último que dijo la transportadora de cada pedido (Costa Rica, migración 1047), de 200 en 200. Sin la tabla, nada. */
export async function rastreosDeOrdenes(supabase: SupabaseClient, ordenIds: readonly string[]): Promise<Map<string, RastreoCorto>> {
  const salida = new Map<string, RastreoCorto>();
  for (let i = 0; i < ordenIds.length; i += 200) {
    const { data, error } = await supabase.from("ven_rastreos").select("orden_id, empresa, estado, situacion, leido_en").in("orden_id", ordenIds.slice(i, i + 200)).not("leido_en", "is", null);
    if (error) return salida;
    for (const r of data ?? []) salida.set(r.orden_id as string, { empresa: r.empresa as EmpresaRastreo, estado: (r.estado as string | null) ?? null, situacion: (r.situacion as SituacionRastreo | null) ?? null, leidoEn: (r.leido_en as string | null) ?? null });
  }
  return salida;
}
