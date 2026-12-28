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
  const tiendaIds = tiendas.map((t) => t.id);
  // Con la migración 1240, los asesores que trabajan hoy en esas tiendas (una persona con dos tiendas se ve en las dos; quien se fue a otra tienda deja de verla quien supervisa la de antes).
  const hoy = await supabase.from("jornada_tiendas").select("usuario_id").in("tienda_id", tiendaIds).is("hasta", null);
  if (!hoy.error) {
    const ids = [...new Set((hoy.data ?? []).map((f) => f.usuario_id as string))];
    if (!ids.length) return new Set();
    const activos = await supabase.from("perfiles").select("id").eq("activo", true).in("id", ids);
    return new Set(activos.error ? [] : (activos.data ?? []).map((p) => p.id as string));
  }
  const { data, error } = await supabase.from("jornada_asesores").select("usuario_id, perfiles!inner(activo)").eq("perfiles.activo", true).in("tienda_id", tiendaIds);
  return new Set(error ? [] : (data ?? []).map((f) => f.usuario_id as string));
}
