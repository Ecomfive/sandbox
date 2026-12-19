"use server";

import { revalidatePath } from "next/cache";
import { AGENTE, ejecutarAgenteCompras } from "@/lib/agentes/compras/ejecutar";
import { getPaisActual } from "@/lib/pais";
import { esAdministrador } from "@/lib/permisos/acceso";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { createServiceClient } from "@/lib/supabase/server";

export type RespuestaAgente = { ok: true; mensaje: string } | { ok: false; error: string };

/** Solo un administrador maneja al agente (encenderlo, apagarlo o correrlo a mano). */
async function exigirAdmin(): Promise<{ error: string; id?: undefined } | { error?: undefined; id: string }> {
  const acceso = await exigirAcceso({ modulo: "compras", escritura: true });
  if (acceso.error !== undefined) return { error: acceso.error };
  if (!esAdministrador(acceso.usuario)) return { error: "Solo un administrador puede manejar al agente." };
  return { id: acceso.usuario.id };
}

/** «Ejecutar ahora»: corre al agente con el país de la barra, sin esperar a la corrida de las 7:00. */
export async function ejecutarAhora(): Promise<RespuestaAgente> {
  const a = await exigirAdmin();
  if (a.error !== undefined) return { ok: false, error: a.error };
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const r = await ejecutarAgenteCompras(supabase, { origen: "manual", paisCodigo: pais.codigo });
  revalidatePath("/compras/agente");
  if ("error" in r) return { ok: false, error: r.error };
  const c = r.resultados[0];
  if (!c) return { ok: false, error: `No encontré el país ${pais.nombre}.` };
  if (c.estado === "error") return { ok: false, error: c.resumen };
  return { ok: true, mensaje: c.resumen };
}

/** Enciende o apaga los avisos «Para ti» al equipo de Compras (el agente sigue revisando y anotando igual). */
export async function cambiarAvisos(avisar: boolean): Promise<RespuestaAgente> {
  const a = await exigirAdmin();
  if (a.error !== undefined) return { ok: false, error: a.error };
  const supabase = createServiceClient();
  const actual = await supabase.from("agente_config").select("parametros").eq("agente", AGENTE).maybeSingle();
  if (actual.error || !actual.data) return { ok: false, error: "No se pudo leer la configuración. ¿Ya corriste la migración 1044?" };
  const parametros = { ...((actual.data.parametros as Record<string, unknown> | null) ?? {}), avisar: !!avisar };
  const { error } = await supabase.from("agente_config").update({ parametros, actualizado_en: new Date().toISOString(), actualizado_por: a.id }).eq("agente", AGENTE);
  if (error) return { ok: false, error: "No se pudo guardar." };
  revalidatePath("/compras/agente");
  return { ok: true, mensaje: avisar ? "Listo: desde la próxima revisión le avisa al equipo de Compras." : "Listo: sigue revisando, pero ya no le avisa al equipo." };
}

/** Enciende o apaga al agente: apagado, el cron no corre (la corrida manual de un administrador sí). */
export async function alternarAgente(activo: boolean): Promise<RespuestaAgente> {
  const a = await exigirAdmin();
  if (a.error !== undefined) return { ok: false, error: a.error };
  const { error } = await createServiceClient().from("agente_config").update({ activo: !!activo, actualizado_en: new Date().toISOString(), actualizado_por: a.id }).eq("agente", AGENTE);
  if (error) return { ok: false, error: "No se pudo guardar. ¿Ya corriste la migración 1044?" };
  revalidatePath("/compras/agente");
  return { ok: true, mensaje: activo ? "El agente quedó encendido." : "El agente quedó apagado." };
}
