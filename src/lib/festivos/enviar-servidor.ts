import type { SupabaseClient } from "@supabase/supabase-js";
import { enviarCorreo } from "@/lib/notificaciones/correo";
import { esPaisFestivo, festivosDe, type CodigoPaisFestivo } from "./datos";
import { correoDeFestivos } from "./festivos";

// Manda el aviso de días festivos de un año a las personas marcadas (17 dic 2026). Una vez por persona y año (`festivos_envios`): el cron diario no repite y «Enviar ahora» tampoco.

export interface ResultadoAviso {
  enviados: string[];
  /** Ya lo tenían de ese año. */
  yaEnviado: string[];
  /** Nombre y motivo, sin correos. */
  fallos: { nombre: string; motivo: string }[];
  /** Ese año todavía no está cargado para alguno de los países. */
  sinDatos: CodigoPaisFestivo[];
  /** Sin la migración 1038. */
  sinMigracion?: boolean;
}

interface Destinatario {
  id: string;
  nombre: string;
  email: string;
  pais: CodigoPaisFestivo;
}

/** Las personas activas con país marcado, o solo `soloPerfilId`. Sin la migración devuelve null. */
export async function destinatariosDeFestivos(supabase: SupabaseClient): Promise<Destinatario[] | null> {
  const { data, error } = await supabase.from("perfiles").select("id, nombre, email, festivos_pais, activo").not("festivos_pais", "is", null);
  if (error) return null;
  return ((data ?? []) as { id: string; nombre: string | null; email: string | null; festivos_pais: string | null; activo: boolean | null }[])
    .filter((p) => p.activo !== false && p.email && esPaisFestivo(p.festivos_pais))
    .map((p) => ({ id: p.id, nombre: p.nombre || p.email!, email: p.email!, pais: p.festivos_pais as CodigoPaisFestivo }));
}

export async function enviarAvisoFestivos(supabase: SupabaseClient, anio: number): Promise<ResultadoAviso> {
  const salida: ResultadoAviso = { enviados: [], yaEnviado: [], fallos: [], sinDatos: [] };
  const personas = await destinatariosDeFestivos(supabase);
  if (!personas) return { ...salida, sinMigracion: true };
  const { data: previos, error } = await supabase.from("festivos_envios").select("perfil_id").eq("anio", anio);
  if (error) return { ...salida, sinMigracion: true };
  const ya = new Set(((previos ?? []) as { perfil_id: string }[]).map((p) => p.perfil_id));
  for (const p of personas) {
    if (festivosDe(p.pais, anio).length === 0) {
      if (!salida.sinDatos.includes(p.pais)) salida.sinDatos.push(p.pais);
      continue;
    }
    if (ya.has(p.id)) {
      salida.yaEnviado.push(p.nombre);
      continue;
    }
    try {
      const c = correoDeFestivos(p.pais, anio, p.nombre);
      const r = await enviarCorreo({ destinatarios: [p.email], asunto: c.asunto, html: c.html, adjuntos: [c.adjunto] });
      if (!r.enviado) {
        salida.fallos.push({ nombre: p.nombre, motivo: r.motivo ?? "No se envió." });
        continue;
      }
      await supabase.from("festivos_envios").upsert({ perfil_id: p.id, anio, pais: p.pais }, { onConflict: "perfil_id,anio" });
      salida.enviados.push(p.nombre);
    } catch (e) {
      salida.fallos.push({ nombre: p.nombre, motivo: (e as Error).message.slice(0, 200) });
    }
  }
  return salida;
}

/**
 * El primer envío (17 dic 2026): a cada persona marcada, el aviso con una nota para que confirme su país. No cuenta como el aviso del año (no queda en `festivos_envios`):
 * el de enero sale igual. Las respuestas llegan a `responderA`.
 */
export async function pedirConfirmarPaisFestivos(supabase: SupabaseClient, anio: number, responderA: string): Promise<ResultadoAviso> {
  const salida: ResultadoAviso = { enviados: [], yaEnviado: [], fallos: [], sinDatos: [] };
  const personas = await destinatariosDeFestivos(supabase);
  if (!personas) return { ...salida, sinMigracion: true };
  for (const p of personas) {
    if (festivosDe(p.pais, anio).length === 0) {
      if (!salida.sinDatos.includes(p.pais)) salida.sinDatos.push(p.pais);
      continue;
    }
    try {
      const c = correoDeFestivos(p.pais, anio, p.nombre, new Date(), { confirmarPais: true });
      const r = await enviarCorreo({ destinatarios: [p.email], asunto: c.asunto, html: c.html, adjuntos: [c.adjunto], responderA });
      if (r.enviado) salida.enviados.push(p.nombre);
      else salida.fallos.push({ nombre: p.nombre, motivo: r.motivo ?? "No se envió." });
    } catch (e) {
      salida.fallos.push({ nombre: p.nombre, motivo: (e as Error).message.slice(0, 200) });
    }
  }
  return salida;
}

/** Reenvía la lista corregida a las personas marcadas en un país (19 dic 2026: Venezuela sin feriados bancarios). No cuenta como el aviso del año: el de enero sale igual. */
export async function reenviarCorregidaFestivos(supabase: SupabaseClient, anio: number, pais: CodigoPaisFestivo): Promise<ResultadoAviso> {
  const salida: ResultadoAviso = { enviados: [], yaEnviado: [], fallos: [], sinDatos: [] };
  const personas = await destinatariosDeFestivos(supabase);
  if (!personas) return { ...salida, sinMigracion: true };
  if (festivosDe(pais, anio).length === 0) return { ...salida, sinDatos: [pais] };
  for (const p of personas.filter((x) => x.pais === pais)) {
    try {
      const c = correoDeFestivos(p.pais, anio, p.nombre, new Date(), { corregida: true });
      const r = await enviarCorreo({ destinatarios: [p.email], asunto: c.asunto, html: c.html, adjuntos: [c.adjunto] });
      if (r.enviado) salida.enviados.push(p.nombre);
      else salida.fallos.push({ nombre: p.nombre, motivo: r.motivo ?? "No se envió." });
    } catch (e) {
      salida.fallos.push({ nombre: p.nombre, motivo: (e as Error).message.slice(0, 200) });
    }
  }
  return salida;
}
