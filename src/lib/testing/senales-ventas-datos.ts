// Lectura de lo que funciona en ventas para Test (23 dic 2026). Solo servidor. Lee el análisis que Anuncios Meta ya deja guardado; no calcula nada ni gasta crédito de IA.

import type { SupabaseClient } from "@supabase/supabase-js";
import { leerAnalisisGuardado } from "@/lib/meta-ads/analisis-guardado";
import { senalesDeVentas, type SenalesDeVentas } from "./senales-ventas";

/** Lo que vende hoy según el último análisis de campañas del país, o null si todavía no hay uno. */
export async function cargarSenalesDeVentas(supabase: SupabaseClient, paisId: string): Promise<SenalesDeVentas | null> {
  const guardado = await leerAnalisisGuardado(supabase, paisId);
  return guardado ? senalesDeVentas(guardado) : null;
}
