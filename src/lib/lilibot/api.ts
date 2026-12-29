/**
 * Cliente de la API de Lilibot (`https://panel.lilibot.co/api`, 29 dic 2026), el chat de la tienda Oferta VE (iComfly no existe en Venezuela). Documentación: panel.lilibot.co/api/swagger.
 *
 * - Entra con la cabecera `X-ACCESS-TOKEN: <LILIBOT_API_TOKEN>` (token de la cuenta del bot, en Ajustes › Integraciones › API). Vive solo en el servidor (variable de Vercel, nunca `NEXT_PUBLIC_`)
 *   y no se escribe en ningún registro.
 * - Por ahora SOLO LEE (GET): la API no tiene lectura de conversaciones ni mensajes, y los campos de bot se leen de a uno por su número. Escribir un campo (cambiar los precios) es otra etapa.
 */

import { credenciales } from "@/lib/espacios/credenciales";
import { CAMPOS_PRODUCTO_LILIBOT, nombreDeCampoLilibot, precioDeCampoLilibot } from "./productos";

export const LILIBOT_API = "https://panel.lilibot.co/api";

export type RespuestaLilibot = { ok: true; cuerpo: unknown } | { ok: false; status: number; error: string };

export function mensajeErrorLilibot(status: number): string {
  if (status === 401 || status === 403) return "Lilibot no aceptó el token: es inválido o se regeneró. Se crea en Lilibot › Ajustes › Integraciones › API.";
  if (status === 404) return "Lilibot no encontró lo pedido (la dirección o el número del campo cambió).";
  if (status === 429) return "Lilibot limitó las consultas. Prueba de nuevo en un minuto.";
  if (status >= 500) return `Lilibot no respondió bien (error ${status}). Prueba más tarde.`;
  return `Lilibot respondió con el error ${status}.`;
}

export async function tokenLilibot(): Promise<string | null> {
  const k = (await credenciales()).LILIBOT_API_TOKEN?.trim();
  return k ? k : null;
}

/** Una consulta de solo lectura (`GET`). La ruta empieza con «/», por ejemplo «/accounts/me». */
export async function consultarLilibot(ruta: string): Promise<RespuestaLilibot> {
  const token = await tokenLilibot();
  if (!token) return { ok: false, status: 0, error: "Falta el token de Lilibot (variable LILIBOT_API_TOKEN en Vercel)." };
  let res: Response;
  try {
    res = await fetch(`${LILIBOT_API}${ruta}`, { method: "GET", headers: { "X-ACCESS-TOKEN": token, Accept: "application/json" }, cache: "no-store", signal: AbortSignal.timeout(20_000) });
  } catch {
    return { ok: false, status: 0, error: "No se pudo llegar a Lilibot (sin respuesta o tardó más de 20 s)." };
  }
  const crudo = await res.text().catch(() => "");
  let cuerpo: unknown = null;
  try {
    cuerpo = JSON.parse(crudo);
  } catch {
    cuerpo = null;
  }
  if (!res.ok) return { ok: false, status: res.status, error: mensajeErrorLilibot(res.status) };
  if (cuerpo === null) return { ok: false, status: res.status, error: `Lilibot no mandó JSON (empieza con «${crudo.slice(0, 60).replace(/\s+/g, " ")}»).` };
  return { ok: true, cuerpo };
}

/** El texto de un campo de bot sin importar cómo lo envuelva Lilibot (`{ data: { value } }`, `{ value }`, `{ data: "texto" }`…). Null si no se reconoce. */
export function valorDeCampoBot(cuerpo: unknown): string | null {
  const mirar = (x: unknown, nivel: number): string | null => {
    if (typeof x === "string") return x;
    if (!x || typeof x !== "object" || nivel > 3) return null;
    const o = x as Record<string, unknown>;
    for (const k of ["value", "valor", "data", "field", "bot_field"]) if (k in o) { const r = mirar(o[k], nivel + 1); if (r !== null) return r; }
    return null;
  };
  return mirar(cuerpo, 0);
}

export interface FilaProductoLilibot {
  numero: number;
  campo: number;
  nombre: string | null;
  precio: string | null;
  /** El bloque del precio con su promoción, tal como está escrito. */
  bloque: string | null;
  error?: string;
}

export interface ResumenConexionLilibot {
  /** Los nombres de los datos de la cuenta que mandó Lilibot (nunca sus valores). */
  cuenta: string[];
  productos: FilaProductoLilibot[];
}

/** «Probar conexión con Lilibot»: la cuenta y los 24 «Producto NN» (en tandas de 6), solo lectura. */
export async function probarConexionLilibot(): Promise<{ ok: true; resumen: ResumenConexionLilibot } | { ok: false; error: string }> {
  const yo = await consultarLilibot("/accounts/me");
  if (!yo.ok) return { ok: false, error: yo.error };
  const cuenta = yo.cuerpo && typeof yo.cuerpo === "object" ? Object.keys((yo.cuerpo as Record<string, unknown>).data && typeof (yo.cuerpo as Record<string, unknown>).data === "object" ? ((yo.cuerpo as Record<string, unknown>).data as object) : (yo.cuerpo as object)).slice(0, 20) : [];

  const entradas = Object.entries(CAMPOS_PRODUCTO_LILIBOT).map(([n, id]) => ({ numero: Number(n), campo: id }));
  const productos: FilaProductoLilibot[] = [];
  for (let i = 0; i < entradas.length; i += 6) {
    const tanda = await Promise.all(
      entradas.slice(i, i + 6).map(async (e): Promise<FilaProductoLilibot> => {
        const r = await consultarLilibot(`/accounts/bot_fields/${e.campo}`);
        if (!r.ok) return { ...e, nombre: null, precio: null, bloque: null, error: r.error };
        const texto = valorDeCampoBot(r.cuerpo);
        if (texto === null) return { ...e, nombre: null, precio: null, bloque: null, error: "Lilibot respondió, pero no se reconoce dónde viene el texto del campo." };
        const p = precioDeCampoLilibot(texto);
        return { ...e, nombre: nombreDeCampoLilibot(texto), precio: p?.precio ?? null, bloque: p?.bloque ?? null };
      }),
    );
    productos.push(...tanda);
  }
  return { ok: true, resumen: { cuenta, productos } };
}
