// Revisión automática de la competencia al pasar un test a Winner (19 dic 2026, pedido de Hernán): el producto queda con una palabra
// clave para buscar a los parecidos en «Dónde se vende». La clave sale del nombre (las 3 primeras palabras con sentido); si alguien
// ya escribió una, no se toca. Sin base ni React.

import { recalcularResumenCompetencia } from "@/lib/competencia/resumen-productos";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fichas, leerClaves } from "./donde-se-vende";

const DE_RELLENO = new Set(["de", "del", "la", "el", "y", "con", "para", "en", "oferta", "pack", "kit", "unidad", "unid", "und", "pcs", "pza"]);

/** La palabra clave de un nombre de producto: sus 3 primeras palabras con sentido (sin números, medidas ni «2x1»); null si no queda ninguna. */
export function claveDesdeNombre(nombre: string): string | null {
  const palabras = fichas(nombre.replace(/\([^)]*\)/g, " "))
    .filter((f) => f.length >= 3 && !/^\d/.test(f) && !DE_RELLENO.has(f))
    .filter((f, i, todas) => todas.indexOf(f) === i)
    .slice(0, 3);
  const clave = palabras.join(" ");
  return leerClaves(clave).claves.length ? clave : null;
}

/** Pone la palabra clave de un producto que pasó a Winner, solo si no tiene. Nunca falla: es un apoyo, no puede frenar el cambio de estado. */
export async function ponerClaveSiFalta(supabase: SupabaseClient, skuId: string | null | undefined, nombre: string): Promise<void> {
  if (!skuId) return;
  try {
    const clave = claveDesdeNombre(nombre);
    if (!clave) return;
    const { data } = await supabase.from("skus_maestros").update({ palabras_clave: clave }).eq("id", skuId).is("palabras_clave", null).select("id");
    // Con la clave recién puesta, su «Se vende en» (migración 1100) se calcula de una vez.
    if (data?.length) await recalcularResumenCompetencia(supabase, [skuId]);
  } catch {
    // Sin la migración 1037 la columna no existe: se ignora.
  }
}
