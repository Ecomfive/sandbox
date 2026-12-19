"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModuloEscritura } from "@/lib/auth";
import { aniosConFestivos, esPaisFestivo, type CodigoPaisFestivo } from "@/lib/festivos/datos";
import { enviarAvisoFestivos, pedirConfirmarPaisFestivos, reenviarCorregidaFestivos } from "@/lib/festivos/enviar-servidor";
import { correoDeFestivos } from "@/lib/festivos/festivos";
import { enviarCorreo } from "@/lib/notificaciones/correo";
import { createServiceClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** El año del aviso: el último que tiene festivos cargados. */
function anioDelAviso(): number {
  return aniosConFestivos().at(-1) ?? new Date().getUTCFullYear();
}

/** Elige el país de una persona para el aviso de días festivos (null = no lo recibe). Devuelve el error como valor. */
export async function cambiarPaisFestivos(perfilId: string, pais: string | null): Promise<{ error?: string }> {
  await requireModuloEscritura("configuracion");
  if (!UUID.test(perfilId)) return { error: "Datos no válidos." };
  if (pais !== null && !esPaisFestivo(pais)) return { error: "Ese país no está disponible." };
  const supabase = createServiceClient();
  const { data: antes, error: errLeer } = await supabase.from("perfiles").select("nombre, email, festivos_pais").eq("id", perfilId).maybeSingle();
  if (errLeer) return { error: errLeer.code === "42703" ? "Falta correr la migración 1038 en Supabase." : errLeer.message };
  if (!antes) return { error: "No se encontró a esa persona." };
  if ((antes.festivos_pais ?? null) === pais) return {};
  const { error } = await supabase.from("perfiles").update({ festivos_pais: pais }).eq("id", perfilId);
  if (error) return { error: error.message };
  await registrarAuditoria({
    accion: "festivos_pais",
    entidad: "perfiles",
    entidadId: perfilId,
    detalle: pais ? `Marcó a ${antes.nombre || antes.email} para el aviso de días festivos (${pais})` : `Quitó a ${antes.nombre || antes.email} del aviso de días festivos`,
    antes: { "Días festivos: país": (antes.festivos_pais as string | null) ?? "Sin aviso" },
    despues: { "Días festivos: país": pais ?? "Sin aviso" },
  });
  revalidatePath("/configuracion");
  return {};
}

/** Se manda a sí mismo el aviso de ese país, para ver cómo queda (y probar el calendario). No cuenta como enviado. */
export async function enviarPruebaFestivos(pais: string): Promise<{ error?: string; ok?: string }> {
  const usuario = await requireModuloEscritura("configuracion");
  if (!esPaisFestivo(pais)) return { error: "Ese país no está disponible." };
  const anio = anioDelAviso();
  const c = correoDeFestivos(pais as CodigoPaisFestivo, anio, usuario.nombre);
  if (c.dias === 0) return { error: `Los días festivos de ${anio} todavía no están cargados.` };
  try {
    const r = await enviarCorreo({ destinatarios: [usuario.email], asunto: `[Prueba] ${c.asunto}`, html: c.html, adjuntos: [c.adjunto] });
    if (!r.enviado) return { error: r.motivo ?? "No se envió." };
  } catch (e) {
    return { error: (e as Error).message.slice(0, 240) };
  }
  return { ok: "Te lo mandamos a tu correo." };
}

/** Manda ya el aviso del año a quienes están marcados y todavía no lo tienen (el cron de enero hace lo mismo solo). */
export async function enviarAvisoFestivosAhora(): Promise<{ error?: string; ok?: string }> {
  await requireModuloEscritura("configuracion");
  const anio = anioDelAviso();
  const r = await enviarAvisoFestivos(createServiceClient(), anio);
  if (r.sinMigracion) return { error: "Falta correr la migración 1038 en Supabase." };
  await registrarAuditoria({
    accion: "enviar_festivos",
    entidad: "perfiles",
    detalle: `Avisó los días festivos de ${anio}: ${r.enviados.length} enviados, ${r.yaEnviado.length} ya los tenían, ${r.fallos.length} con error`,
  });
  revalidatePath("/configuracion");
  if (r.fallos.length) {
    const motivo = r.fallos[0].motivo;
    return { error: `${r.fallos.length === 1 ? "No se pudo enviar a 1 persona" : `No se pudo enviar a ${r.fallos.length} personas`} (${r.fallos.map((x) => x.nombre).join(", ")}): ${motivo}${r.enviados.length ? ` Sí se envió a ${r.enviados.length}.` : ""}` };
  }
  if (!r.enviados.length) return { ok: r.yaEnviado.length ? "Todas las personas marcadas ya tienen el aviso." : "No hay personas marcadas." };
  return { ok: `Enviado a ${r.enviados.length} ${r.enviados.length === 1 ? "persona" : "personas"}${r.yaEnviado.length ? ` (${r.yaEnviado.length} ya lo tenían)` : ""}.` };
}

/** Les manda a las personas marcadas el aviso con la petición de confirmar su país (no cuenta como el de enero). Las respuestas llegan al correo de quien lo manda. */
export async function pedirConfirmarPaisAhora(): Promise<{ error?: string; ok?: string }> {
  const usuario = await requireModuloEscritura("configuracion");
  const anio = anioDelAviso();
  const r = await pedirConfirmarPaisFestivos(createServiceClient(), anio, usuario.email);
  if (r.sinMigracion) return { error: "Falta correr la migración 1038 en Supabase." };
  await registrarAuditoria({
    accion: "enviar_festivos",
    entidad: "perfiles",
    detalle: `Pidió confirmar el país para los días festivos de ${anio}: ${r.enviados.length} enviados, ${r.fallos.length} con error`,
  });
  if (r.fallos.length) {
    const motivo = r.fallos[0].motivo;
    return { error: `${r.fallos.length === 1 ? "No se pudo enviar a 1 persona" : `No se pudo enviar a ${r.fallos.length} personas`} (${r.fallos.map((x) => x.nombre).join(", ")}): ${motivo}${r.enviados.length ? ` Sí se envió a ${r.enviados.length}.` : ""}` };
  }
  if (!r.enviados.length) return { ok: "No hay personas marcadas." };
  return { ok: `Enviado a ${r.enviados.length} ${r.enviados.length === 1 ? "persona" : "personas"}. Sus respuestas llegan a tu correo.` };
}

/** Reenvía la lista corregida a quienes están marcados en ese país (no cuenta como el aviso de enero). */
export async function reenviarCorregidaAhora(pais: string): Promise<{ error?: string; ok?: string }> {
  await requireModuloEscritura("configuracion");
  if (!esPaisFestivo(pais)) return { error: "Ese país no está disponible." };
  const anio = anioDelAviso();
  const r = await reenviarCorregidaFestivos(createServiceClient(), anio, pais);
  if (r.sinMigracion) return { error: "Falta correr la migración 1038 en Supabase." };
  if (r.sinDatos.length) return { error: `Los días festivos de ${anio} todavía no están cargados.` };
  await registrarAuditoria({
    accion: "enviar_festivos",
    entidad: "perfiles",
    detalle: `Reenvió corregidos los días festivos de ${anio} (${pais}): ${r.enviados.length} enviados (${r.enviados.join(", ") || "nadie"}), ${r.fallos.length} con error`,
  });
  if (r.fallos.length) {
    const motivo = r.fallos[0].motivo;
    return { error: `${r.fallos.length === 1 ? "No se pudo enviar a 1 persona" : `No se pudo enviar a ${r.fallos.length} personas`} (${r.fallos.map((x) => x.nombre).join(", ")}): ${motivo}${r.enviados.length ? ` Sí se envió a ${r.enviados.length}.` : ""}` };
  }
  if (!r.enviados.length) return { ok: "No hay personas marcadas en ese país." };
  return { ok: `Lista corregida enviada a ${r.enviados.join(", ")}.` };
}
