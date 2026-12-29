"use server";

import { requireModulo, requireModuloEscritura } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/auditoria";
import { probarConexionLilibot, probarEscrituraLilibot, type ResultadoEscrituraLilibot, type ResumenConexionLilibot } from "@/lib/lilibot/api";
import { tasaParaHoy } from "@/lib/moneda/bcv";
import { createServiceClient } from "@/lib/supabase/server";

/** «Probar conexión con Lilibot» de Configuración: la cuenta y los campos de producto del bot con su precio, y lo que costarían con la tasa del BCV de hoy (solo calcula). */
export async function probarLilibot(): Promise<{ resumen?: ResumenConexionLilibot; error?: string }> {
  await requireModulo("configuracion");
  const r = await probarConexionLilibot(await tasaParaHoy(createServiceClient()));
  return r.ok ? { resumen: r.resumen } : { error: r.error };
}

/** «Probar escribir en Lilibot»: cambia un instante el campo «Producto 09» y lo devuelve a su texto original. Pide poder modificar Configuración. */
export async function probarEscrituraEnLilibot(): Promise<{ resultado?: ResultadoEscrituraLilibot; error?: string }> {
  await requireModuloEscritura("configuracion");
  const r = await probarEscrituraLilibot();
  if ("error" in r) return { error: r.error };
  await registrarAuditoria({ accion: "probar_escritura_lilibot", entidad: "lilibot_campos_bot", entidadId: "producto-09", detalle: r.ok ? "cambio visto y devuelto" : r.restaurado ? "devuelto, sin ver el cambio" : "NO se pudo devolver al texto original" });
  return { resultado: r };
}
