// Pedidos de tienda › Jornada de asesores: las personas de la jornada que alguien puede ver (las de las tiendas que tiene permitidas). Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { tiendasDeLaPersona } from "@/lib/tienda/acceso";
import { sincronizarAsesores } from "./automaticos";

/** Los ids de los asesores de la jornada en las tiendas del país que la persona puede ver. Vacío si falta la migración 1023. */
export async function asesoresVisibles(supabase: SupabaseClient, paisId: string): Promise<Set<string>> {
  const { tiendas } = await tiendasDeLaPersona(supabase, paisId, undefined);
  if (!tiendas.length) return new Set();
  // Las asesoras nuevas entran solas a la jornada (y por eso a lo que ve quien supervisa en Rendimiento).
  await sincronizarAsesores(supabase);
  const { data, error } = await supabase.from("jornada_asesores").select("usuario_id, perfiles!inner(activo)").eq("perfiles.activo", true).in("tienda_id", tiendas.map((t) => t.id));
  return new Set(error ? [] : (data ?? []).map((f) => f.usuario_id as string));
}
