import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { OPCIONES_COOKIE_SESION } from "@/lib/supabase/cookies";
import { conEspacio } from "@/lib/espacios/cliente-con-espacio";
import { ESPACIO_1_ID, aislamientoActivo } from "@/lib/espacios/constantes";
import { espacioDeLaPeticion, quienPide } from "@/lib/espacios/actual";
import { bucketDelEspacio, registroEnBase } from "@/lib/espacios/archivos";
import { administradorDelEspacio, espaciosDeCuentas, negarCuenta, type OpcionesCuentas } from "@/lib/espacios/cuentas";
import { instalarGuardiaExterna } from "@/lib/espacios/guardia-externa";
import { fetchConEspacio } from "@/lib/espacios/peticion-base";
import { TABLAS_PROPIAS } from "@/lib/espacios/tablas-propias";
import { ajustarOnConflict } from "@/lib/espacios/on-conflict";
import { registrarResolverDeEspacio } from "@/lib/espacios/registro";
import { FUNCION_CERRAR_SESIONES } from "@/lib/seguridad/sesiones";

// Los cachés en memoria (src/lib/cache-ttl.ts) guardan por espacio: se les dice aquí, en el servidor, cómo saber cuál es.
registrarResolverDeEspacio(espacioDeLaPeticion);
instalarGuardiaExterna();

/** Las tablas cuyo contenido es de un espacio: las propias y los roles (cada espacio tiene los suyos). */
const TABLAS_DEL_ESPACIO: ReadonlySet<string> = new Set([...TABLAS_PROPIAS, "roles"]);

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;

const nuevoCliente = (activo: () => boolean, todos?: () => boolean) =>
  createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: { persistSession: false },
    global: { fetch: fetchConEspacio({ activo, todos, resolver: espacioDeLaPeticion }) },
  });

/**
 * El cliente de servicio SIN espacio: ve los datos de TODOS. Solo para lo que de verdad cruza espacios: la lista de espacios y de miembros, saber de quién es una
 * cuenta o un archivo, y las pantallas de la plataforma. Con los espacios apagados solo ve el Espacio 1, como todo lo demás (migración 1281). Todo lo demás usa `createServiceClient`. Quién lo usa está contado en `espacios/guardia-codigo.test.ts`.
 */
export function createServiceClientGlobal() {
  return nuevoCliente(() => false, aislamientoActivo);
}

const cuentas: OpcionesCuentas = { resolver: espacioDeLaPeticion, quien: quienPide, espaciosDe: espaciosDeCuentas(createServiceClientGlobal) };
const archivos = registroEnBase(createServiceClientGlobal);

/**
 * El cliente de servicio de la app. Con `MULTIESPACIO_ACTIVO=1` todo va al espacio de la petición y sin espacio se rechaza: tablas, vistas y funciones (las separa la base,
 * `peticion-base.ts`, y además el filtro de `cliente-con-espacio.ts`), archivos (`archivos.ts`) y cuentas (`cuentas.ts`). Apagado, es el de siempre.
 */
export function createServiceClient() {
  const cliente = nuevoCliente(aislamientoActivo);
  if (!aislamientoActivo()) return cliente;
  const { storage, auth } = cliente;
  return conEspacio(cliente, {
    esPropia: (tabla) => TABLAS_DEL_ESPACIO.has(tabla),
    seLeeAparte: (tabla) => tabla === "perfiles",
    leerDe: (tabla, espacio) => (tabla === "perfiles" && espacio !== ESPACIO_1_ID ? "perfiles_del_espacio" : tabla),
    resolver: espacioDeLaPeticion,
    ajustarOnConflict: (tabla, columnas) => ajustarOnConflict(tabla, columnas),
    estricto: true,
    partes: {
      storage: new Proxy(storage, {
        get(destino, prop) {
          if (prop === "from") return (bucket: string) => bucketDelEspacio(destino.from(bucket), bucket, espacioDeLaPeticion, archivos);
          const v = Reflect.get(destino, prop, destino);
          return typeof v === "function" ? v.bind(destino) : v;
        },
      }),
      auth: new Proxy(auth, {
        get(destino, prop) {
          if (prop === "admin") return administradorDelEspacio(destino.admin, cuentas);
          const v = Reflect.get(destino, prop, destino);
          return typeof v === "function" ? v.bind(destino) : v;
        },
      }),
      rpc: (nombre: string, argumentos?: Record<string, unknown>, opciones?: Parameters<typeof cliente.rpc>[2]) => {
        // Cerrar las sesiones de una cuenta toca Supabase Auth: el rol del espacio no puede; va aparte, después de comprobar de quién es la cuenta.
        if (nombre !== FUNCION_CERRAR_SESIONES) return cliente.rpc(nombre, argumentos, opciones);
        return (async () => {
          const no = await negarCuenta(String(argumentos?.p_usuario ?? ""), true, cuentas);
          return no ? { data: null, error: { message: no, code: "42501", details: "", hint: "" } } : await createServiceClientGlobal().rpc(nombre, argumentos);
        })();
      },
    },
  });
}

/** Cliente sin sesión guardada (llave pública): para comprobar una clave sin tocar la sesión de las cookies. */
export function createAnonClient() {
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Cliente con la sesión de auth del usuario actual (cookies), para login/logout y saber quién es. */
export async function createSessionClient() {
  const cookieStore = await cookies();
  return createServerClient(supabaseUrl, supabaseAnonKey, {
    cookieOptions: OPCIONES_COOKIE_SESION,
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Se llamó desde un Server Component sin poder escribir cookies;
          // el middleware se encarga de refrescar la sesión en ese caso.
        }
      },
    },
  });
}
