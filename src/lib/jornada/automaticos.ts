// Pedidos de tienda › Jornada de asesores: los asesores entran solos (17 dic 2026, pedido de Jhokser: Olga, una asesora creada ayer, no salía ni en Rendimiento ni en Jornada porque la
// jornada solo tenía a quienes se pusieron a mano). Un asesor es una persona **activa con el rol «Asesora de tienda» y tiendas limitadas** (ficha › Tiendas › «Solo estas», que es lo que
// ya decide qué ve): su tienda sale de ahí, igual que lo hizo la migración 1024 con las primeras. Entra a la jornada **sin horario** (todo libre) hasta que se le escriba en «Horarios y
// reglas». Quien ya está en la jornada no se toca; quien se quita a mano y sigue siendo asesora vuelve a entrar. Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";

/** El rol que identifica a un asesor de tienda (el mismo de la migración 0377). */
export const ROL_ASESOR = "Asesora de tienda";

/** Entre dos revisiones pasan al menos estos segundos en cada instancia del servidor: la revisión son cuatro consultas pequeñas y no hace falta en cada clic. */
const SEGUNDOS_ENTRE_REVISIONES = 20;
let ultimaRevisionMs = 0;

export interface PerfilAsesor {
  id: string;
  /** Las unidades de Finanzas que puede ver (`perfiles.tiendas_permitidas`). */
  unidades: string[];
}

/**
 * La tienda de un asesor: la primera tienda (por su orden) que coincide con alguna de sus unidades permitidas, o null si ninguna coincide. Pura, con prueba.
 */
export function tiendaDelAsesor(unidades: { id: string; nombre: string }[], tiendas: { id: string; nombre: string }[]): string | null {
  for (const t of tiendas) if (unidades.some((u) => mismaTiendaUnidad(t.nombre, u.nombre))) return t.id;
  return null;
}

/**
 * Pone en la jornada a las asesoras activas que todavía no están, cada una en su tienda. Devuelve cuántas entraron. Nunca lanza: si falta la migración 1023 o algo falla, la pantalla
 * sigue con los asesores que ya había. `forzar` ignora el tiempo mínimo entre revisiones.
 */
export async function sincronizarAsesores(supabase: SupabaseClient, forzar = false): Promise<number> {
  if (!forzar && Date.now() - ultimaRevisionMs < SEGUNDOS_ENTRE_REVISIONES * 1000) return 0;
  ultimaRevisionMs = Date.now();
  try {
    const { data: rol } = await supabase.from("roles").select("id").eq("nombre", ROL_ASESOR).maybeSingle();
    if (!rol) return 0;
    const [perfiles, existentes] = await Promise.all([
      supabase.from("perfiles").select("id, tiendas_permitidas").eq("activo", true).eq("rol_id", rol.id as string).not("tiendas_permitidas", "is", null),
      supabase.from("jornada_asesores").select("usuario_id"),
    ]);
    if (perfiles.error || existentes.error) return 0;
    const ya = new Set((existentes.data ?? []).map((f) => f.usuario_id as string));
    const nuevos: PerfilAsesor[] = (perfiles.data ?? [])
      .filter((p) => !ya.has(p.id as string) && Array.isArray(p.tiendas_permitidas) && p.tiendas_permitidas.length > 0)
      .map((p) => ({ id: p.id as string, unidades: p.tiendas_permitidas as string[] }));
    if (!nuevos.length) return 0;
    const [unidades, tiendas] = await Promise.all([
      supabase.from("fin_unidades").select("id, nombre").in("id", [...new Set(nuevos.flatMap((p) => p.unidades))]),
      supabase.from("tiendas").select("id, nombre").order("orden"),
    ]);
    if (unidades.error || tiendas.error) return 0;
    const filas = nuevos.flatMap((p) => {
      const tienda = tiendaDelAsesor(
        (unidades.data ?? []).filter((u) => p.unidades.includes(u.id as string)).map((u) => ({ id: u.id as string, nombre: u.nombre as string })),
        (tiendas.data ?? []).map((t) => ({ id: t.id as string, nombre: t.nombre as string })),
      );
      return tienda ? [{ usuario_id: p.id, tienda_id: tienda }] : [];
    });
    if (!filas.length) return 0;
    const { error } = await supabase.from("jornada_asesores").upsert(filas, { onConflict: "usuario_id", ignoreDuplicates: true });
    return error ? 0 : filas.length;
  } catch {
    return 0;
  }
}
