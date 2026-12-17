// La hora en que se ven Rendimiento y Jornada de asesores (17 dic 2026, pedido de Jhokser: el equipo de Venezuela veía todo una hora adelantado en Rendimiento, que mide en hora de
// Panamá, y Jornada, con los horarios en hora de Venezuela). Cada persona elige Venezuela o Panamá con un interruptor y lo elegido se recuerda en una cookie (el servidor arma las horas,
// así que no basta guardarlo en el navegador). Sin elegir, manda la zona en que están escritos los horarios (`jornada_reglas.zona`, Venezuela de entrada). Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { cargarReglas } from "@/lib/jornada/datos";
import { esZona, ZONA_POR_DEFECTO, type ZonaHorarios } from "@/lib/jornada/zona";

export const COOKIE_ZONA = "zona_horarios";

/** La zona que la persona eligió con el interruptor, o null si no ha elegido. */
export async function zonaElegida(): Promise<ZonaHorarios | null> {
  const valor = (await cookies()).get(COOKIE_ZONA)?.value;
  return esZona(valor) ? valor : null;
}

/** La zona en que se muestran las horas (`zona`: lo elegido o, si no, la de los horarios) y en la que están escritos los horarios (`base`). */
export async function zonaParaMostrar(supabase: SupabaseClient): Promise<{ zona: ZonaHorarios; base: ZonaHorarios }> {
  const [elegida, config] = await Promise.all([zonaElegida(), cargarReglas(supabase)]);
  const base = config?.zona ?? ZONA_POR_DEFECTO;
  return { zona: elegida ?? base, base };
}
