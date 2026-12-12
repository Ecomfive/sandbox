// Los motivos de anulación extra (12 dic 2026): los creados desde el sistema (`tienda_motivos_anulacion`) y las etiquetas «MOT-…» que ya llevan pedidos
// de Shopify. Ver motivos-extra.ts. Solo servidor. Sin la migración 0391 solo salen los de Shopify.

import type { SupabaseClient } from "@supabase/supabase-js";
import { etiquetasDe } from "./ordenes-finanzas";
import { detectarMotivos, unirMotivosExtra, type MotivoExtra } from "./motivos-extra";

/** Cuántos pedidos recientes con un motivo se miran para detectar etiquetas nuevas de Shopify. */
const PEDIDOS_A_MIRAR = 1500;

export async function cargarMotivosExtra(supabase: SupabaseClient): Promise<MotivoExtra[]> {
  const [guardados, pedidos] = await Promise.all([
    supabase.from("tienda_motivos_anulacion").select("etiqueta, cuando, creado_por_nombre").eq("activo", true).order("creado_en"),
    supabase.from("ven_ordenes").select("etiquetas").ilike("etiquetas", "%mot-%").order("actualizado_en", { ascending: false }).limit(PEDIDOS_A_MIRAR),
  ]);
  // Sin la migración (tabla inexistente) la lista sigue con lo detectado en Shopify.
  const propios: MotivoExtra[] = guardados.error ? [] : (guardados.data ?? []).map((g) => ({ etiqueta: String(g.etiqueta), cuando: String(g.cuando), origen: "sistema" as const, por: (g.creado_por_nombre as string | null) ?? null }));
  const detectados = pedidos.error ? [] : detectarMotivos((pedidos.data ?? []).map((p) => etiquetasDe((p.etiquetas as string | null) ?? null)));
  return unirMotivosExtra(propios, detectados);
}
