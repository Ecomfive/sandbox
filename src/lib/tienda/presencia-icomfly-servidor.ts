// Presencia en iComfly (2 ene 2027): pregunta quiénes están conectados en una tienda y lo anota por persona. Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { leerConectados } from "@/lib/rendimiento/presencia-icomfly";
import { herramientaIcomfly } from "./icomfly";
import { sinDatos } from "./prueba-conector";

export interface ResultadoPresencia {
  conectados: number;
  enlazados: number;
  error?: string;
}

/**
 * Llama `empleados_conectados` (solo lectura) de la tienda, enlaza a cada persona por su correo con su usuario activo del sistema y anota su minuto de presencia. Quien no tiene usuario en el
 * sistema se cuenta pero no se guarda. Nunca escribe nombres ni correos en ningún registro.
 */
export async function guardarPresenciaDeTienda(supabase: SupabaseClient, tiendaId: string, minuto: string): Promise<ResultadoPresencia> {
  const r = await herramientaIcomfly(supabase, tiendaId, "empleados_conectados", {});
  if ("error" in r) return { conectados: 0, enlazados: 0, error: sinDatos(r.error).slice(0, 160) };
  const correos = leerConectados(r.datos);
  if (!correos.length) return { conectados: 0, enlazados: 0 };
  const { data: perfiles, error } = await supabase.from("perfiles").select("id, email").eq("activo", true).in("email", correos);
  if (error) return { conectados: correos.length, enlazados: 0, error: "No se pudieron leer los usuarios." };
  const filas = (perfiles ?? []).map((p) => ({ usuario_id: p.id as string, tienda_id: tiendaId, minuto }));
  if (filas.length) {
    const { error: e } = await supabase.from("icomfly_presencia").upsert(filas, { onConflict: "usuario_id,tienda_id,minuto", ignoreDuplicates: true });
    if (e) return { conectados: correos.length, enlazados: 0, error: "No se pudo guardar (¿falta la migración 1283?)." };
  }
  return { conectados: correos.length, enlazados: filas.length };
}

/** Lo de hace más de 120 días se borra: Rendimiento y la Jornada miran semanas, no meses. */
export async function limpiarPresenciaVieja(supabase: SupabaseClient): Promise<void> {
  const corte = new Date(Date.now() - 120 * 24 * 60 * 60_000).toISOString();
  await supabase.from("icomfly_presencia").delete().lt("minuto", corte);
}
