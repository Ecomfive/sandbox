"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { getUsuarioActual, getUsuarioIdSesion } from "@/lib/auth";
import { createServiceClient, createServiceClientGlobal } from "@/lib/supabase/server";
import { MODULOS } from "@/lib/modulos";
import { UN_ANO_SEGUNDOS, opcionesCookiePreferencia } from "@/lib/seguridad/opciones-cookie";
import { ESPACIO_1_ID, ESPACIO_COOKIE, ES_UUID, aislamientoActivo, creacionActiva } from "@/lib/espacios/constantes";

export type Resultado = { ok: true; id?: string } | { ok: false; error: string };

const NO = { ok: false, error: "No se pudo hacer el cambio." } as const;
const LARGO = { ok: false, error: "El nombre debe tener entre 2 y 80 letras." } as const;

/** El nombre de un espacio, sin espacios de más; null si no mide entre 2 y 80 (la misma regla de la base). */
function nombreLimpio(nombre: unknown): string | null {
  const limpio = typeof nombre === "string" ? nombre.trim().replace(/\s+/g, " ") : "";
  return limpio.length >= 2 && limpio.length <= 80 ? limpio : null;
}

/** Cambia el espacio en el que trabaja la persona. Solo a uno del que es miembro activo; si no, el mismo mensaje de siempre (no revela si existe). */
export async function cambiarEspacio(espacioId: string): Promise<Resultado> {
  if (!aislamientoActivo() || !ES_UUID.test(espacioId)) return NO;
  const perfilId = await getUsuarioIdSesion();
  if (!perfilId) return NO;
  const { data } = await createServiceClientGlobal()
    .from("workspace_miembros")
    .select("workspace_id, workspaces(activo)")
    .eq("perfil_id", perfilId)
    .eq("workspace_id", espacioId.toLowerCase())
    .eq("activo", true)
    .maybeSingle();
  const w = data ? (Array.isArray(data.workspaces) ? data.workspaces[0] : data.workspaces) : null;
  if (!data || !w?.activo) return NO;
  (await cookies()).set(ESPACIO_COOKIE, espacioId.toLowerCase(), opcionesCookiePreferencia(UN_ANO_SEGUNDOS));
  return { ok: true, id: espacioId.toLowerCase() };
}

/** Solo quien administra la plataforma (marca `admin_plataforma` en su perfil, a mano en la base). */
async function exigirAdminPlataforma(): Promise<{ perfilId: string } | null> {
  const u = await getUsuarioActual();
  if (!u || !u.espacio?.adminPlataforma) return null;
  return { perfilId: u.id };
}

/**
 * Crea un espacio NUEVO Y VACÍO: sin tiendas, sin datos, sin conexiones ni configuración de otro espacio. Solo lleva un rol «Administrador» con todos los módulos
 * y a quien lo crea como su administrador. Apagado hasta que `MULTIESPACIO_CREAR=1` (con el aislamiento encendido y probado).
 */
export async function crearEspacio(nombre: string): Promise<Resultado> {
  if (!creacionActiva()) return { ok: false, error: "Crear espacios todavía no está encendido." };
  const admin = await exigirAdminPlataforma();
  if (!admin) return NO;
  const limpio = nombreLimpio(nombre);
  if (!limpio) return LARGO;

  // La prueba en vivo: una consulta de este servidor tiene que llegar a la base con el rol que no se salta las reglas. Si no (falta la 1208 o PostgREST no la tomó), no se crea.
  const { data: diagnostico } = await createServiceClient().rpc("espacio_diagnostico");
  if ((diagnostico as { rol?: string } | null)?.rol !== "app_espacio") return { ok: false, error: "La base todavía no separa los espacios (migración 1208): no se creó." };

  const db = createServiceClientGlobal();
  const { data: espacio, error } = await db.from("workspaces").insert({ nombre: limpio, creado_por: admin.perfilId }).select("id").single();
  if (error || !espacio) return NO;
  const deshacer = async () => {
    await db.from("workspace_miembros").delete().eq("workspace_id", espacio.id);
    await db.from("roles").delete().eq("workspace_id", espacio.id);
    await db.from("workspaces").delete().eq("id", espacio.id);
  };
  const { data: rol, error: eRol } = await db.from("roles").insert({ nombre: "Administrador", workspace_id: espacio.id }).select("id").single();
  if (eRol || !rol) {
    await deshacer();
    return NO;
  }
  const { error: ePermisos } = await db.from("permisos_rol").insert(MODULOS.map((m) => ({ rol_id: rol.id, modulo: m.clave, solo_lectura: false })));
  const { error: eMiembro } = await db.from("workspace_miembros").insert({ workspace_id: espacio.id, perfil_id: admin.perfilId, rol_id: rol.id, activo: true });
  if (ePermisos || eMiembro) {
    await deshacer();
    return NO;
  }
  revalidatePath("/espacios");
  return { ok: true, id: espacio.id };
}

/** Cambia solo el nombre que se ve: los datos, la gente y las conexiones van atados al espacio, no a su nombre. */
export async function renombrarEspacio(espacioId: string, nombre: string): Promise<Resultado> {
  if (!aislamientoActivo() || !(await exigirAdminPlataforma()) || !ES_UUID.test(espacioId)) return NO;
  const limpio = nombreLimpio(nombre);
  if (!limpio) return LARGO;
  const { data, error } = await createServiceClientGlobal().from("workspaces").update({ nombre: limpio }).eq("id", espacioId.toLowerCase()).select("id").maybeSingle();
  if (error || !data) return NO;
  revalidatePath("/", "layout");
  return { ok: true, id: data.id as string };
}

/**
 * Quién entra a un espacio (que no sea el Espacio 1: ese se maneja en «Usuarios y roles») y con qué rol DE ESE espacio. `rolId` null = sin rol propio ahí (entra a la
 * lista pero sin acceso). Quitar a alguien lo marca inactivo (no se borra su historial).
 */
export async function guardarMiembro(espacioId: string, perfilId: string, entra: boolean, rolId: string | null): Promise<Resultado> {
  if (!aislamientoActivo() || !(await exigirAdminPlataforma())) return NO;
  if (![espacioId, perfilId].every((v) => ES_UUID.test(v)) || (rolId !== null && !ES_UUID.test(rolId))) return NO;
  if (espacioId.toLowerCase() === ESPACIO_1_ID) return { ok: false, error: "El Espacio 1 se maneja en «Usuarios y roles»." };
  const db = createServiceClientGlobal();
  if (rolId) {
    // El rol tiene que ser de ESTE espacio.
    const { data: rol } = await db.from("roles").select("id").eq("id", rolId).eq("workspace_id", espacioId).maybeSingle();
    if (!rol) return NO;
  }
  const { error } = await db
    .from("workspace_miembros")
    .upsert({ workspace_id: espacioId, perfil_id: perfilId, rol_id: entra ? rolId : null, activo: entra }, { onConflict: "workspace_id,perfil_id" });
  if (error) return NO;
  revalidatePath("/espacios");
  return { ok: true };
}
