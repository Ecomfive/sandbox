"use server";

import { cookies } from "next/headers";
import { requireAlgunModulo } from "@/lib/auth";
import { esZona } from "@/lib/jornada/zona";
import { COOKIE_ZONA } from "@/lib/zona-horaria";

/** Guarda la hora en que la persona quiere ver Rendimiento y Jornada (Venezuela o Panamá). Solo quien abre alguna de las dos pantallas. */
export async function cambiarZonaHorarios(zona: unknown): Promise<{ ok: true } | { error: string }> {
  try {
    await requireAlgunModulo(["rendimiento", "tienda-jornada"]);
  } catch {
    return { error: "No tienes acceso a esta pantalla." };
  }
  if (!esZona(zona)) return { error: "No se reconoce esa hora." };
  (await cookies()).set(COOKIE_ZONA, zona, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
  return { ok: true };
}
