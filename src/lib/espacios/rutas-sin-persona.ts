// Las rutas que nadie abre con su sesión: las tareas automáticas (cron de Vercel) y los avisos de otras plataformas (webhooks). Aquí se decide en qué espacio trabaja cada una.
import { after, NextResponse } from "next/server";
import { ESPACIO_1_ID, ES_UUID, aislamientoActivo } from "@/lib/espacios/constantes";
import { ejecutarEnEspacio } from "@/lib/espacios/actual";
import { tareaDeCron } from "@/lib/espacios/catalogo-conexiones";
import { espacioDeRuta } from "@/lib/espacios/credenciales";
import { esPeticionDeCron } from "@/lib/seguridad/cron";

// ---------------------------------------------------------------------------------------------------------------------
// Tareas automáticas
// ---------------------------------------------------------------------------------------------------------------------
type RutaCron = (request: Request) => Promise<Response> | Response;

/** La dirección del propio sistema. Solo la que dice Vercel (nunca la cabecera `Host` de la petición): ahí se manda el secreto de los crons. */
function direccionPropia(): string | null {
  const v = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : (process.env.PORTAL_URL ?? "");
  return /^https:\/\/[a-z0-9.-]+$/i.test(v.trim().replace(/\/+$/, "")) ? v.trim().replace(/\/+$/, "") : null;
}

/** Los espacios activos (menos el 1) que tienen encendida la tarea de este cron. */
async function espaciosConTarea(tarea: string): Promise<string[]> {
  const { createServiceClientGlobal } = await import("@/lib/supabase/server");
  const { data, error } = await createServiceClientGlobal().from("espacio_tareas").select("workspace_id, workspaces(activo)").eq("tarea", tarea).eq("activa", true);
  if (error) return []; // sin la migración 1209 todavía no hay ninguna
  return ((data ?? []) as unknown as { workspace_id: string; workspaces: { activo: boolean } | { activo: boolean }[] | null }[])
    .filter((f) => (Array.isArray(f.workspaces) ? f.workspaces[0] : f.workspaces)?.activo === true && f.workspace_id !== ESPACIO_1_ID)
    .map((f) => f.workspace_id);
}

async function anotarCorrida(espacio: string, tarea: string, ok: boolean): Promise<void> {
  const { createServiceClientGlobal } = await import("@/lib/supabase/server");
  await createServiceClientGlobal().from("espacio_tareas").update({ ultima_en: new Date().toISOString(), ultimo_ok: ok }).eq("workspace_id", espacio).eq("tarea", tarea);
}

/** Llama a esta misma ruta una vez por cada espacio: cada uno corre aparte, con su propio tiempo, y lo que falle en uno no toca a los demás. */
async function repartir(request: Request, tarea: string): Promise<void> {
  const base = direccionPropia();
  const espacios = await espaciosConTarea(tarea);
  if (!espacios.length) return;
  if (!base) return console.error("[espacios] no se sabe la dirección del sistema: las tareas de los demás espacios no corrieron.");
  const { pathname, searchParams } = new URL(request.url);
  await Promise.all(
    espacios.map(async (e) => {
      const q = new URLSearchParams(searchParams);
      q.set("espacio", e);
      await fetch(`${base}${pathname}?${q}`, { headers: { authorization: request.headers.get("authorization") ?? "" }, cache: "no-store", signal: AbortSignal.timeout(280_000) }).catch((error) =>
        console.error(`[espacios] ${pathname}: ${error instanceof Error ? error.name : "falló"}`),
      );
    }),
  );
}

/**
 * Envuelve un cron. La vuelta de siempre trabaja en el Espacio 1; además, por cada espacio que tenga encendida su tarea se pide la misma ruta con `?espacio=`, que solo se
 * acepta con el secreto de los crons y si ese espacio la tiene encendida. `cron` es el nombre de la carpeta.
 */
export function enCadaEspacio(cron: string, ruta: RutaCron): RutaCron {
  const tarea = tareaDeCron(cron);
  return async (request) => {
    if (aislamientoActivo() && tarea && esPeticionDeCron(request)) {
      const pedido = new URL(request.url).searchParams.get("espacio");
      if (pedido !== null) {
        const espacio = pedido.toLowerCase();
        if (!ES_UUID.test(espacio) || !(await espaciosConTarea(tarea.clave)).includes(espacio)) return new NextResponse("Not Found", { status: 404 });
        const r = await Promise.resolve(ejecutarEnEspacio(espacio, () => ruta(request))).catch((error) => {
          console.error(`[espacios] ${cron}: ${error instanceof Error ? error.message : "falló"}`);
          return NextResponse.json({ error: "No se pudo correr la tarea." }, { status: 500 });
        });
        await anotarCorrida(espacio, tarea.clave, r.ok);
        return r;
      }
      // Se piden ya (no al terminar lo del Espacio 1, que puede gastar todo el tiempo de la función) y Vercel espera a que salgan.
      after(ejecutarEnEspacio(ESPACIO_1_ID, () => repartir(request, tarea.clave)).catch((error) => console.error(`[espacios] ${cron}: ${error instanceof Error ? error.message : "no se repartió"}`)));
    }
    return ejecutarEnEspacio(ESPACIO_1_ID, () => ruta(request));
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Avisos de otras plataformas
// ---------------------------------------------------------------------------------------------------------------------
/** La dirección de un aviso para un espacio nuevo lleva su id; la del Espacio 1 sigue siendo la de siempre. */
export const PARAMETRO_ESPACIO = "e";

/** El id que trae la dirección. No abre nada por sí solo: el aviso tiene que venir firmado con el secreto que guardó ESE espacio. */
export const espacioDeLaDireccion = async (request: Request): Promise<string | null> => new URL(request.url).searchParams.get(PARAMETRO_ESPACIO);

/** Una tienda de Shopify se reconoce por su dominio: solo puede estar en un espacio. */
export const espacioDeLaTienda = async (request: Request): Promise<string | null> => {
  const dominio = (request.headers.get("x-shopify-shop-domain") ?? "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/.test(dominio)) return null;
  const { appsDeEntorno } = await import("@/lib/tienda/shopify-app");
  return appsDeEntorno(process.env).some((a) => a.dominio === dominio) ? null : espacioDeRuta(`shopify:${dominio}`);
};

/** 360dialog no firma ni deja parámetros: la palabra secreta de un espacio nuevo empieza por su id («<id sin guiones>-<palabra>»). */
export const espacioDeLaPalabra = async (request: Request): Promise<string | null> => {
  const m = /^([0-9a-f]{8})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{4})([0-9a-f]{12})-[0-9a-f]{64}$/.exec(new URL(request.url).pathname.split("/").pop() ?? "");
  return m ? m.slice(1).join("-") : null;
};
export const palabraDelEspacio = (espacio: string, azar: string) => `${espacio.toLowerCase().replaceAll("-", "")}-${azar}`;

/**
 * Envuelve un webhook. `deQuien` dice de qué espacio parece ser; todo lo demás (la firma, la palabra secreta) lo comprueba la ruta con las claves de ESE espacio, así que
 * decir otro espacio solo consigue que la firma no cuadre. Sin espacio en el aviso, el 1, como siempre.
 */
export function enEspacioDelAviso<A extends unknown[]>(deQuien: (request: Request) => Promise<string | null>, ruta: (request: Request, ...resto: A) => Promise<Response>): (request: Request, ...resto: A) => Promise<Response> {
  return async (request, ...resto) => {
    const dicho = aislamientoActivo() ? await deQuien(request).catch(() => null) : null;
    if (dicho !== null && (!ES_UUID.test(dicho) || dicho.toLowerCase() === ESPACIO_1_ID)) return new NextResponse("Not Found", { status: 404 });
    return ejecutarEnEspacio(dicho?.toLowerCase() ?? ESPACIO_1_ID, () => ruta(request, ...resto));
  };
}
