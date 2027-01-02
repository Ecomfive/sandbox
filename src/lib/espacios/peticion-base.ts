// El `fetch` con el que el cliente de servicio habla con la base (PostgREST). Hace tres cosas:
// 1. Con los espacios encendidos manda la cabecera `x-espacio`: la base cambia a un rol que no se salta las reglas y separa tablas, vistas y funciones (migración 1208).
//    Lo que ve todos los espacios a propósito (`createServiceClientGlobal`) manda `x-espacios-todos`: sin ninguna de las dos, la base solo da el Espacio 1 (migración 1281).
// 2. Si la llave de un upsert no existe (42P10), prueba la otra forma (`workspace_id,clave` ↔ `clave`): así el servidor sirve antes y después de la 1207.
// 3. Antes de eso ya manda la llave de hoy (`ajustarOnConflict`): con la de antes, cada guardado fallaba una vez y llenaba de errores el registro de la base (1 ene 2027: 11 mil al día).
import { ajustarOnConflict } from "@/lib/espacios/on-conflict";
import { FUNCION_CERRAR_SESIONES } from "@/lib/seguridad/sesiones";

type Fetch = typeof fetch;

export interface OpcionesPeticion {
  activo: () => boolean;
  resolver: () => Promise<string | null>;
  /** ¿Este cliente ve TODOS los espacios a propósito? Solo el global, y solo con los espacios encendidos: apagados, todo es el Espacio 1. */
  todos?: () => boolean;
  /** Lo que no es de un espacio y se usa antes de saber quién es la persona (tope de intentos de ingreso). */
  sinEspacio?: (ruta: string) => boolean;
  /** El `fetch` de verdad (en las pruebas, uno falso). */
  base?: Fetch;
}

/** Rutas de PostgREST que no llevan espacio: el tope de intentos (`limite_*`), que corre antes del ingreso. */
export const RUTA_SIN_ESPACIO = (ruta: string) => /\/rest\/v1\/rpc\/limite_[a-z_]+$/.test(ruta);

/** Cerrar las sesiones de una cuenta toca Supabase Auth: el rol de un espacio no puede, tampoco con los espacios apagados. */
const RUTA_DE_SERVICIO = (ruta: string) => ruta.endsWith(`/rpc/${FUNCION_CERRAR_SESIONES}`);

/** `clave` ↔ `workspace_id,clave` en la dirección de un upsert; null si no es un upsert con llave. */
export function otraLlave(url: URL): URL | null {
  const llave = url.searchParams.get("on_conflict");
  if (!llave) return null;
  const partes = llave.split(",").map((c) => c.trim());
  const otra = partes.includes("workspace_id") ? partes.filter((c) => c !== "workspace_id") : ["workspace_id", ...partes];
  if (otra.length === 0) return null;
  const nueva = new URL(url);
  nueva.searchParams.set("on_conflict", otra.join(","));
  return nueva;
}

/** La dirección de un upsert con la llave de hoy; la misma si no hay nada que cambiar. */
export function conLlaveDeHoy(url: URL): URL {
  const llave = url.searchParams.get("on_conflict");
  if (!llave) return url;
  const hoy = ajustarOnConflict(decodeURIComponent(url.pathname.split("/").pop() ?? ""), llave.split(",").map((c) => c.trim())).join(",");
  if (hoy === llave) return url;
  const nueva = new URL(url);
  nueva.searchParams.set("on_conflict", hoy);
  return nueva;
}

export function fetchConEspacio(op: OpcionesPeticion): Fetch {
  return async (entrada, init) => {
    const pedir = op.base ?? fetch;
    const url = new URL(typeof entrada === "string" ? entrada : entrada instanceof URL ? entrada.href : entrada.url);
    if (!url.pathname.startsWith("/rest/v1/")) return pedir(entrada, init);

    const cabeceras = new Headers(init?.headers ?? (entrada instanceof Request ? entrada.headers : undefined));
    // Nunca las que vengan de afuera.
    cabeceras.delete("x-espacio");
    cabeceras.delete("x-espacios-todos");
    if (op.activo()) {
      if (!(op.sinEspacio ?? RUTA_SIN_ESPACIO)(url.pathname)) {
        const espacio = await op.resolver();
        if (!espacio) throw new Error(`Consulta a «${url.pathname.replace("/rest/v1/", "")}» sin espacio de trabajo.`);
        cabeceras.set("x-espacio", espacio);
      }
    } else if (op.todos?.() || RUTA_DE_SERVICIO(url.pathname)) cabeceras.set("x-espacios-todos", "1");
    const conCabecera = { ...init, headers: cabeceras };

    const destino = conLlaveDeHoy(url);
    const respuesta = await pedir(destino === url || entrada instanceof Request ? entrada : destino, conCabecera);
    // Sin llave que coincida, la base no guardó nada: es seguro repetir. El cuerpo es texto (supabase-js), se puede mandar otra vez.
    if (respuesta.status === 400 && typeof init?.body === "string") {
      const otra = otraLlave(entrada instanceof Request ? url : destino);
      if (otra && ((await respuesta.clone().json().catch(() => null)) as { code?: string } | null)?.code === "42P10") return pedir(otra, conCabecera);
    }
    return respuesta;
  };
}
