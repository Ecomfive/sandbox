"use server";

import { requireModulo } from "@/lib/auth";
import { probarConexionLilibot, type ResumenConexionLilibot } from "@/lib/lilibot/api";

/** «Probar conexión con Lilibot» de Configuración: la cuenta y los campos de producto del bot, solo lectura, con el token del servidor. */
export async function probarLilibot(): Promise<{ resumen?: ResumenConexionLilibot; error?: string }> {
  await requireModulo("configuracion");
  const r = await probarConexionLilibot();
  return r.ok ? { resumen: r.resumen } : { error: r.error };
}
