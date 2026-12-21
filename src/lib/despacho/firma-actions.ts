"use server";

import { requireAlgunModulo } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import type { Clase } from "./datos";

/**
 * La «firma» del tablero de Envíos Delivery (21 dic 2026, velocidad): la última edición, la última llegada de Monday y cuántas filas abiertas hay. El tablero la pide
 * cada 20 s y solo vuelve a cargar la página entera si cambió (antes la recargaba siempre, para cada persona con la pestaña abierta). No dice nada de los pedidos.
 */
export async function firmaDespacho(clase: Clase): Promise<string | null> {
  await requireAlgunModulo(["despacho-ciudad", "despacho-devoluciones", "despacho-devoluciones-asesores"]);
  if (clase !== "ciudad" && clase !== "devolucion") return null;
  const supabase = createServiceClient();
  const base = () => supabase.from("mon_despachos").select("editado_en, actualizado_monday").eq("clase", clase);
  const [editado, monday, abiertas, archivadas] = await Promise.all([
    base().not("editado_en", "is", null).order("editado_en", { ascending: false }).limit(1).maybeSingle(),
    base().not("actualizado_monday", "is", null).order("actualizado_monday", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("mon_despachos").select("item_id", { count: "exact", head: true }).eq("clase", clase).is("archivado_en", null),
    supabase.from("mon_despachos").select("item_id", { count: "exact", head: true }).eq("clase", clase).not("archivado_en", "is", null),
  ]);
  if (editado.error || monday.error || abiertas.error) return null;
  return [editado.data?.editado_en ?? "", monday.data?.actualizado_monday ?? "", abiertas.count ?? 0, archivadas.count ?? 0].join("|");
}
