// Eliminar una cuenta conservando su historial (23 dic 2026, pedido de Jhokser). Solo servidor; NO es un archivo "use server": lo usa la acción de Usuarios y roles.
//
// Por qué no basta `auth.admin.deleteUser`: decenas de tablas (auditoría, compras, inventario, finanzas…) guardan quién creó o cambió algo con una llave a la cuenta, y la
// base no deja borrar a quien ya tiene historial («Database error deleting user»). Una cuenta sin historial se borra del todo; una con historial se «elimina por dentro»:
// el perfil queda con su nombre (así se sigue sabiendo quién hizo cada cosa), pero sin correo ni clave, con el ingreso bloqueado y las sesiones cerradas, sin lo que
// hacía (jornada, puestos, avisos, permisos propios) y fuera de las listas. No se puede reactivar.

import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BLOQUEO_SUSPENDIDA } from "./sesiones";
import { cerrarSesionesDe } from "./sesiones-cuenta";

export const DOMINIO_DE_ELIMINADAS = "eliminada.invalid";

/** El correo que toma una cuenta eliminada: no existe, no se puede usar y libera el real por si la persona vuelve con otra cuenta. */
export function correoDeCuentaEliminada(id: string): string {
  return `eliminada-${id.replace(/-/g, "").toLowerCase()}@${DOMINIO_DE_ELIMINADAS}`;
}

export const esCorreoDeCuentaEliminada = (correo: string | null | undefined): boolean => String(correo ?? "").toLowerCase().endsWith(`@${DOMINIO_DE_ELIMINADAS}`);

/** Cómo se sigue llamando en el historial: su nombre o, si no tenía, su correo de antes. */
export function nombreConservado(perfil: { nombre: string | null; email: string }): string {
  return perfil.nombre?.trim() || perfil.email.trim();
}

/** La base no deja borrar la cuenta porque tiene historial (el mensaje con que responde Supabase Auth). */
export const esErrorPorHistorial = (mensaje: string | null | undefined): boolean => /database error deleting user/i.test(String(mensaje ?? ""));

/** ¿Ya se eliminó por dentro? Sin la migración 1078 la columna no existe: nadie lo está. Con cualquier otro error lanza: no se puede dar por viva una cuenta que no se pudo leer. */
export async function estaEliminada(supabase: SupabaseClient, id: string): Promise<boolean> {
  const { data, error } = await supabase.from("perfiles").select("eliminado_en").eq("id", id).maybeSingle();
  if (error && !/^(42703|PGRST204)$/.test(String(error.code ?? ""))) throw new Error("No se pudo comprobar si la cuenta ya se eliminó.");
  return !error && !!data?.eliminado_en;
}

/** Los correos de facturas que conectó: se revoca el permiso en Google y se borran sus claves guardadas (28 dic 2026). Lo ya leído queda. */
async function desconectarCorreos(supabase: SupabaseClient, id: string): Promise<void> {
  try {
    const { data } = await supabase.from("fac_gmail").select("id").eq("usuario_id", id);
    if (!data?.length) return;
    const { configGmail, desconectarGmail } = await import("@/lib/finanzas/facturas-gmail");
    for (const c of data) await desconectarGmail(supabase, configGmail(), id, String(c.id)).catch(() => null);
    // Lo que no se pudo revocar igual se borra de aquí.
    await supabase.from("fac_gmail").delete().eq("usuario_id", id);
  } catch (e) {
    console.error("[eliminar-cuenta] correos de facturas", id, e instanceof Error ? e.message : e);
  }
}

/** Lo que la cuenta hacía (jornada, puestos, avisos, permisos propios, correos conectados): cada cosa por su lado, sin que una que falle frene el resto. */
async function quitarLoQueHacia(supabase: SupabaseClient, id: string): Promise<void> {
  const quitar = (tabla: string, columna: string) => Promise.resolve(supabase.from(tabla).delete().eq(columna, id)).then(() => undefined, () => undefined);
  await Promise.all([
    desconectarCorreos(supabase, id),
    quitar("jornada_asesores", "usuario_id"),
    quitar("jornada_tiendas", "usuario_id"),
    quitar("puesto_personas", "usuario_id"),
    quitar("compras_avisos_destinatarios", "perfil_id"),
    quitar("permisos_persona", "perfil_id"),
    quitar("permisos_persona_afinados", "perfil_id"),
    Promise.resolve(supabase.from("perfiles").update({ lider_tareas: false, aviso_inactividad: false, festivos_pais: null, tiendas_permitidas: null, paises_permitidos: null }).eq("id", id)).then(() => undefined, () => undefined),
  ]);
}

/**
 * La cuenta se queda sin acceso y sin correo, conservando el perfil con su nombre. Primero el perfil (si falta la migración 1078 se detiene antes de tocar el acceso);
 * después el acceso. Se puede repetir: una cuenta ya eliminada no se vuelve a tocar.
 */
export async function eliminarConservandoHistorial(
  supabase: SupabaseClient,
  id: string,
  perfil: { nombre: string | null; email: string },
  quien: string,
): Promise<{ error?: string }> {
  const correo = correoDeCuentaEliminada(id);
  const { error: errorPerfil } = await supabase
    .from("perfiles")
    .update({
      activo: false,
      rol_id: null,
      nombre: nombreConservado(perfil),
      email: correo,
      email_anterior: perfil.email,
      eliminado_en: new Date().toISOString(),
      eliminado_por_nombre: quien,
    })
    .eq("id", id)
    .is("eliminado_en", null);
  if (errorPerfil) {
    console.error("[eliminar-cuenta] no se pudo marcar el perfil", id, errorPerfil);
    return { error: /eliminado_en|email_anterior|eliminado_por/i.test(errorPerfil.message) ? "Falta correr la migración 1078 en Supabase." : "No se pudo eliminar la cuenta. Inténtalo de nuevo." };
  }

  // Sin acceso: correo que no existe, clave que nadie sabe, ingreso bloqueado y sin verificación en dos pasos.
  const { error: errorAuth } = await supabase.auth.admin.updateUserById(id, {
    email: correo,
    email_confirm: true,
    password: `${randomUUID()}${randomUUID()}`,
    ban_duration: BLOQUEO_SUSPENDIDA,
    user_metadata: {},
  });
  if (errorAuth) {
    console.error("[eliminar-cuenta] no se pudo quitar el acceso", id, errorAuth);
    return { error: "La cuenta quedó marcada como eliminada, pero no se pudo quitar su acceso. Vuelve a pulsar Eliminar." };
  }
  try {
    const { data } = await supabase.auth.admin.mfa.listFactors({ userId: id });
    for (const f of data?.factors ?? []) await supabase.auth.admin.mfa.deleteFactor({ id: f.id, userId: id });
  } catch {
    // La cuenta ya no tiene con qué entrar: un factor que quede no se puede usar.
  }
  await cerrarSesionesDe(id).catch(() => undefined);
  await quitarLoQueHacia(supabase, id);
  return {};
}
