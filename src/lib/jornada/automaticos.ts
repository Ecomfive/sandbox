// Pedidos de tienda › Jornada de asesores: los asesores entran solos (17 dic 2026, pedido de Jhokser: Olga, una asesora creada ayer, no salía ni en Rendimiento ni en Jornada porque la
// jornada solo tenía a quienes se pusieron a mano). Un asesor es una persona **activa con el rol «Asesora de tienda» y tiendas limitadas** (ficha › Tiendas › «Solo estas», que es lo que
// ya decide qué ve): su tienda sale de ahí, igual que lo hizo la migración 1024 con las primeras. Entra a la jornada **sin horario** (todo libre) hasta que se le escriba en «Horarios y
// reglas». Quien ya está en la jornada no se vuelve a agregar; quien se quita a mano y sigue siendo asesora vuelve a entrar.
// 28 dic 2026: además, si a una asesora le cambian las tiendas de sus permisos (por la ficha o por otro camino), su jornada se mueve con ella desde ese momento (`cambio-de-tienda.ts`, migración
// 1240): lo anterior queda en la tienda de antes y con permisos de varias tiendas sale en todas. Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";
import { aplicarCambioDeTiendas } from "./cambio-de-tienda";
import { DESDE_SIEMPRE, hayCambioDeTiendas, tiendasDeUnidades } from "./tiendas";

/** El rol que identifica a un asesor de tienda (el mismo de la migración 0377). */
export const ROL_ASESOR = "Asesora de tienda";

/** Entre dos revisiones pasan al menos estos segundos en cada instancia del servidor: la revisión son unas consultas pequeñas y no hace falta en cada clic. */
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
 * Pone en la jornada a las asesoras activas que todavía no están, cada una en su tienda, y mueve a las que ya están si cambiaron las tiendas de sus permisos. Devuelve cuántas entraron.
 * Nunca lanza: si falta la migración 1023 o algo falla, la pantalla sigue con los asesores que ya había. `forzar` ignora el tiempo mínimo entre revisiones.
 */
export async function sincronizarAsesores(supabase: SupabaseClient, forzar = false): Promise<number> {
  if (!forzar && Date.now() - ultimaRevisionMs < SEGUNDOS_ENTRE_REVISIONES * 1000) return 0;
  ultimaRevisionMs = Date.now();
  try {
    const { data: rol } = await supabase.from("roles").select("id").eq("nombre", ROL_ASESOR).maybeSingle();
    if (!rol) return 0;
    const [perfiles, existentes, abiertas] = await Promise.all([
      supabase.from("perfiles").select("id, nombre, tiendas_permitidas").eq("activo", true).eq("rol_id", rol.id as string).not("tiendas_permitidas", "is", null),
      supabase.from("jornada_asesores").select("usuario_id, tienda_id"),
      // Sin la migración 1240 esta consulta falla y todo sigue como antes (una sola tienda por persona, sin historial).
      supabase.from("jornada_tiendas").select("usuario_id, tienda_id").is("hasta", null),
    ]);
    if (perfiles.error || existentes.error) return 0;
    const conVentanas = !abiertas.error;
    const ya = new Map((existentes.data ?? []).map((f) => [f.usuario_id as string, f.tienda_id as string]));
    const candidatos: PerfilAsesor[] = (perfiles.data ?? [])
      .filter((p) => Array.isArray(p.tiendas_permitidas) && p.tiendas_permitidas.length > 0)
      .map((p) => ({ id: p.id as string, unidades: p.tiendas_permitidas as string[] }));
    if (!candidatos.length) return 0;
    const [unidades, tiendasRes] = await Promise.all([
      supabase.from("fin_unidades").select("id, nombre").in("id", [...new Set(candidatos.flatMap((p) => p.unidades))]),
      supabase.from("tiendas").select("id, nombre").order("orden"),
    ]);
    if (unidades.error || tiendasRes.error) return 0;
    const tiendas = (tiendasRes.data ?? []).map((t) => ({ id: t.id as string, nombre: t.nombre as string }));
    const tiendasDe = (p: PerfilAsesor) =>
      tiendasDeUnidades((unidades.data ?? []).filter((u) => p.unidades.includes(u.id as string)).map((u) => ({ nombre: u.nombre as string })), tiendas);

    // 1) Las que todavía no están: entran en su tienda (o en todas las de sus permisos).
    const nuevos = candidatos.filter((p) => !ya.has(p.id)).map((p) => ({ perfil: p, deseadas: tiendasDe(p) })).filter((x) => x.deseadas.length > 0);
    let entraron = 0;
    if (nuevos.length) {
      const filas = nuevos.map((x) => ({ usuario_id: x.perfil.id, tienda_id: x.deseadas[0] }));
      const { error } = await supabase.from("jornada_asesores").upsert(filas, { onConflict: "usuario_id", ignoreDuplicates: true });
      if (!error) {
        entraron = filas.length;
        if (conVentanas) await supabase.from("jornada_tiendas").insert(nuevos.flatMap((x) => x.deseadas.map((t) => ({ usuario_id: x.perfil.id, tienda_id: t, desde: DESDE_SIEMPRE }))));
      }
    }

    // 2) Las que ya están: si las tiendas de sus permisos cambiaron, su jornada se mueve con ellas.
    if (conVentanas) {
      const abiertasDe = new Map<string, string[]>();
      for (const v of abiertas.data ?? []) (abiertasDe.get(v.usuario_id as string) ?? abiertasDe.set(v.usuario_id as string, []).get(v.usuario_id as string)!).push(v.tienda_id as string);
      const nombres = new Map((perfiles.data ?? []).map((p) => [p.id as string, (p.nombre as string | null) ?? null]));
      for (const p of candidatos) {
        const tiendaActual = ya.get(p.id);
        if (!tiendaActual) continue;
        const deseadas = tiendasDe(p);
        if (!deseadas.length) continue;
        let abiertasP = abiertasDe.get(p.id) ?? [];
        // Alguien agregado antes de la migración 1240 o a mano no tiene temporada: se le crea la de su tienda de siempre.
        if (!abiertasP.length) {
          await supabase.from("jornada_tiendas").insert({ usuario_id: p.id, tienda_id: tiendaActual, desde: DESDE_SIEMPRE });
          abiertasP = [tiendaActual];
        }
        if (hayCambioDeTiendas(abiertasP, deseadas)) await aplicarCambioDeTiendas(supabase, p.id, deseadas, tiendas, new Date(), nombres.get(p.id));
      }
    }
    return entraron;
  } catch {
    return 0;
  }
}
