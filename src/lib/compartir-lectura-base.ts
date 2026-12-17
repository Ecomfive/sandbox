import type { SupabaseClient } from "@supabase/supabase-js";
import { vigenteEnBase, type GuardadaEnBase } from "@/lib/compartir-lectura";

// Un resultado pesado, guardado en `ven_config` (clave/valor, solo el servidor) para que lo reutilicen todas las copias del servidor (17 dic 2026, pedido de Jhokser: que la
// velocidad no dependa de cuántas personas estén conectadas). Leerlo cuesta una consulta corta; calcularlo, segundos y llamadas a otros servicios. Sin la tabla o con un error,
// simplemente no se comparte: quien lo pide lo calcula como antes.

/** Cuánto se reutiliza lo guardado en la base, como mucho. */
export const VIGENCIA_EN_BASE_MS = 5_000;

export async function leerDeLaBase<T>(supabase: SupabaseClient, clave: string, vigenciaMs: number = VIGENCIA_EN_BASE_MS): Promise<T | null> {
  try {
    const { data } = await supabase.from("ven_config").select("valor").eq("clave", clave).maybeSingle();
    return vigenteEnBase<T>(data?.valor, Date.now(), vigenciaMs);
  } catch {
    return null;
  }
}

export async function guardarEnLaBase<T>(supabase: SupabaseClient, clave: string, datos: T): Promise<void> {
  try {
    const valor: GuardadaEnBase<T> = { en: Date.now(), datos };
    await supabase.from("ven_config").upsert({ clave, valor, actualizado_en: new Date().toISOString() }, { onConflict: "clave" });
  } catch {
    // Sin poder escribir, el siguiente calcula el suyo.
  }
}
