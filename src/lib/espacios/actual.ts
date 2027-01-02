// El espacio de trabajo de esta petición. La cookie `espacio_actual` solo dice cuál quiere ver la persona: se comprueba SIEMPRE contra `workspace_miembros`
// (una cookie de un espacio al que no pertenece, o escrita a mano, no vale y se ignora). Sin cookie válida entra al Espacio 1 si es miembro, y si no, al primero que tenga.
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { AsyncLocalStorage } from "node:async_hooks";
import { createServiceClientGlobal } from "@/lib/supabase/server";
import { unaVezPorLectura } from "@/lib/seguridad/memo-lectura";
import { ESPACIO_1_ID, ESPACIO_COOKIE, ES_UUID, aislamientoActivo } from "@/lib/espacios/constantes";
import { compartido } from "@/lib/espacios/global";
import { CABECERA_PAGINA, OTRO_ESPACIO, paginaDeOtroEspacio } from "@/lib/espacios/pagina";

export interface EspacioResumen {
  id: string;
  nombre: string;
}

export interface EspacioDeSesion {
  /** El espacio en el que trabaja ahora. */
  id: string;
  nombre: string;
  /** Su rol en ESTE espacio (cada espacio tiene sus roles). */
  rolId: string | null;
  /** Todos los espacios de los que es miembro, para el selector. */
  todos: EspacioResumen[];
  /** Administra la plataforma (crea espacios, ve la pantalla «Espacios»). Se marca a mano en la base, nunca desde la app. */
  adminPlataforma: boolean;
}

type FilaMiembro = { workspace_id: string; rol_id: string | null; perfiles?: { admin_plataforma: boolean } | { admin_plataforma: boolean }[] | null; workspaces: { id: string; nombre: string; activo: boolean } | { id: string; nombre: string; activo: boolean }[] | null };

/** Elige el espacio: la cookie si es de un espacio donde es miembro; si no, el Espacio 1 o el primero por nombre. Sin espacios: null. Sin tocar la base (se prueba sola). */
export function elegirEspacio(filas: { id: string; nombre: string; rolId: string | null }[], cookie: string | undefined, adminPlataforma = false): EspacioDeSesion | null {
  if (filas.length === 0) return null;
  const ordenadas = [...filas].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const elegida =
    (cookie && ES_UUID.test(cookie) ? ordenadas.find((f) => f.id === cookie.toLowerCase()) : undefined) ??
    ordenadas.find((f) => f.id === ESPACIO_1_ID) ??
    ordenadas[0];
  return { id: elegida.id, nombre: elegida.nombre, rolId: elegida.rolId, todos: ordenadas.map((f) => ({ id: f.id, nombre: f.nombre })), adminPlataforma };
}

async function leer(perfilId: string): Promise<EspacioDeSesion | null> {
  const { data, error } = await createServiceClientGlobal()
    .from("workspace_miembros")
    .select("workspace_id, rol_id, workspaces(id, nombre, activo), perfiles(admin_plataforma)")
    .eq("perfil_id", perfilId)
    .eq("activo", true);
  if (error) {
    // Sin la migración 1200 todavía no hay espacios: ni el aislamiento puede estar encendido.
    const codigo = String((error as { code?: unknown }).code ?? "");
    if (codigo === "42P01" || codigo === "PGRST205") return null;
    throw new Error("No se pudieron leer los espacios de la persona.");
  }
  const crudas = (data ?? []) as unknown as FilaMiembro[];
  const perfilDe = crudas.map((f) => (Array.isArray(f.perfiles) ? f.perfiles[0] : f.perfiles)).find(Boolean);
  const filas = crudas
    .map((f) => ({ f, w: Array.isArray(f.workspaces) ? f.workspaces[0] : f.workspaces }))
    .filter(({ w }) => !!w && w.activo)
    .map(({ f, w }) => ({ id: f.workspace_id, nombre: w!.nombre, rolId: f.rol_id }));
  let cookie: string | undefined;
  try {
    cookie = (await cookies()).get(ESPACIO_COOKIE)?.value;
  } catch {
    cookie = undefined; // fuera de una petición (cron): sin cookie
  }
  const elegido = elegirEspacio(filas, cookie, perfilDe?.admin_plataforma === true);
  // La página que pide es de otro espacio (se cambió en otra pestaña, o ya no es miembro del que tenía abierto): nada se lee ni se guarda en el equivocado.
  const dePagina = ((await llaveDeLaPeticion()) as Headers | null)?.get(CABECERA_PAGINA);
  if (paginaDeOtroEspacio(dePagina, elegido?.id)) throw new Error(OTRO_ESPACIO);
  return elegido;
}

/** El espacio de la persona en esta petición (una consulta por petición). */
export const getEspacioActual = cache((perfilId: string): Promise<EspacioDeSesion | null> => unaVezPorLectura(`espacio:${perfilId}`, () => leer(perfilId)));

/** Para cron y webhooks, que no tienen persona: ejecuta `tarea` con ESTE espacio como el de la petición. */
const forzado = (compartido.forzado ??= new AsyncLocalStorage<string>());
export const ejecutarEnEspacio = <T>(espacioId: string, tarea: () => T): T => forzado.run(espacioId, tarea);

/**
 * Envuelve una ruta sin persona (cron, webhook) para que trabaje en el Espacio 1. Las conexiones que las alimentan (Shopify, WhatsApp, Monday, Effi…) usan claves de Vercel,
 * que son de ese espacio: ninguna de estas rutas toca otro. También vale para lo que dejan pendiente con `after`.
 */
export function enEspacioPrincipal<A extends unknown[], R>(ruta: (...args: A) => R): (...args: A) => R {
  return (...args) => ejecutarEnEspacio(ESPACIO_1_ID, () => ruta(...args));
}

/** Lo averiguado en cada petición, atado al objeto de cabeceras de ESA petición (Next crea uno por petición): nada pasa de una a otra. */
const porPeticion = new WeakMap<object, Promise<string | null>>();
async function llaveDeLaPeticion(): Promise<object | null> {
  try {
    return await headers();
  } catch {
    return null; // fuera de una petición
  }
}

/** Quien entra con un enlace o una llave propia (mensajero, extensión de uso) y no con su sesión: el resto de la petición trabaja en el espacio de ese enlace. */
export async function fijarEspacioDeLaPeticion(espacioId: string | null | undefined): Promise<void> {
  if (!aislamientoActivo()) return;
  const llave = await llaveDeLaPeticion();
  if (llave && espacioId) porPeticion.set(llave, Promise.resolve(espacioId));
}

/** Una cuenta de proveedor o de repartidor no está en `perfiles`: su espacio es el de la fila que le dio la cuenta. */
async function espacioDeCuentaExterna(usuarioId: string): Promise<string | null> {
  const db = createServiceClientGlobal();
  for (const tabla of ["proveedor_usuarios", "despacho_repartidores"]) {
    const { data } = await db.from(tabla).select("workspace_id").eq("usuario_id", usuarioId).eq("activo", true).limit(1).maybeSingle();
    if (data?.workspace_id) return data.workspace_id as string;
  }
  return null;
}

async function averiguar(): Promise<string | null> {
  const { getUsuarioIdSesion } = await import("@/lib/auth");
  const id = await getUsuarioIdSesion();
  if (!id) return null;
  return (await getEspacioActual(id))?.id ?? (await espacioDeCuentaExterna(id));
}

/** Lo que consulta el cliente de servicio en cada lectura o escritura. null = no hay petición de una persona ni espacio forzado (la consulta se rechaza). */
export async function espacioDeLaPeticion(): Promise<string | null> {
  const f = forzado.getStore();
  if (f) return f;
  const llave = await llaveDeLaPeticion();
  if (!llave) return averiguar().catch(() => null);
  const guardado = porPeticion.get(llave);
  if (guardado) return guardado;
  const valor = averiguar().catch(() => null);
  // «Nadie» también se recuerda, para no preguntar en cada consulta. Al entrar, la sesión aparece a mitad de la petición: por eso el ingreso usa el cliente global.
  porPeticion.set(llave, valor);
  return valor;
}

/** Quién es la persona de la petición, para las reglas de cuentas. */
export async function quienPide(): Promise<{ usuarioId: string | null; adminPlataforma: boolean }> {
  const { getUsuarioIdSesion } = await import("@/lib/auth");
  const usuarioId = await getUsuarioIdSesion().catch(() => null);
  return { usuarioId, adminPlataforma: usuarioId ? ((await getEspacioActual(usuarioId))?.adminPlataforma ?? false) : false };
}
