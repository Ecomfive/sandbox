"use server";

import { requireModulo } from "@/lib/auth";
import { asesoresVisibles } from "@/lib/jornada/alcance";
import { getPaisActual } from "@/lib/pais";
import { esAdministrador } from "@/lib/permisos/acceso";
import { alcanceDeRendimiento } from "@/lib/rendimiento/alcance";
import { cargarDia } from "@/lib/rendimiento/datos";
import type { Jornada } from "@/lib/rendimiento/jornada";
import { createServiceClient } from "@/lib/supabase/server";
import { zonaParaMostrar } from "@/lib/zona-horaria";

const ES_DIA = /^\d{4}-\d{2}-\d{2}$/;
const ES_ID = /^[0-9a-fA-F-]{8,64}$/;

/** La ficha de una persona en un día: se pide al desplegarla, para que la lista del equipo no cargue con el detalle de todos. Administradores, o quien supervisa la jornada de los asesores y solo de esos asesores, como la página. */
export async function cargarFicha(dia: unknown, persona: unknown): Promise<{ jornada: Jornada } | { error: string }> {
  const usuario = await requireModulo("rendimiento");
  const alcance = alcanceDeRendimiento(esAdministrador(usuario), usuario.modulos);
  if (alcance === "ninguno") return { error: "No tienes acceso a esta ficha." };
  if (typeof dia !== "string" || !ES_DIA.test(dia) || typeof persona !== "string" || !ES_ID.test(persona)) return { error: "Ficha no válida." };
  if (alcance === "asesores") {
    const supabase = createServiceClient();
    if (!(await asesoresVisibles(supabase, (await getPaisActual(supabase)).id)).has(persona)) return { error: "No tienes acceso a esta ficha." };
  }
  const { zona } = await zonaParaMostrar(createServiceClient());
  const equipo = await cargarDia(dia, persona, zona);
  const jornada = equipo?.[0]?.jornada;
  return jornada ? { jornada } : { error: "No se pudo cargar la ficha." };
}
