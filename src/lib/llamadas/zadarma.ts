import { credenciales, sonLasDelPrincipal } from "@/lib/espacios/credenciales";
import { createHash, createHmac } from "node:crypto";

// Zadarma (19 dic 2026, pedido de Hernán): las llamadas a clientes salen de la central de Zadarma de cada país. Hay una cuenta por país: Costa Rica y otra para todas las tiendas de
// Panamá. Las claves viven solo en Vercel (`ZADARMA_CR_KEY` / `ZADARMA_CR_SECRET`, `ZADARMA_PA_KEY` / `ZADARMA_PA_SECRET`) y nunca salen del servidor.
// API: https://zadarma.com/en/support/api/ (firma como el cliente oficial, github.com/zadarma/user-api-v1).

const BASE = "https://api.zadarma.com";

/**
 * La extensión SIP con que se llama en cada país (Hernán, 19 dic 2026: en Costa Rica «siempre elijan esta extensión SIP 6283»: en Zadarma es la SIP 62833, la que sale en su teléfono web). Si hace falta otra, se cambia en Vercel con
 * `ZADARMA_<PAIS>_SIP` sin tocar el código.
 */
const SIP_POR_PAIS: Record<string, string> = { CR: "62833" };

export interface CuentaZadarma {
  pais: string;
  key: string;
  secret: string;
  sip: string | null;
}

/** La cuenta de Zadarma del país (por su código: CR, PA), o null si sus claves no están en Vercel. */
export async function cuentaZadarma(codigoPais: string): Promise<CuentaZadarma | null> {
  const env = await credenciales();
  const c = codigoPais.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(c)) return null;
  const key = env[`ZADARMA_${c}_KEY`]?.trim();
  const secret = env[`ZADARMA_${c}_SECRET`]?.trim();
  if (!key || !secret) return null;
  const sip = env[`ZADARMA_${c}_SIP`]?.trim() || (sonLasDelPrincipal(env) ? SIP_POR_PAIS[c] : null) || null;
  return { pais: c, key, secret, sip };
}

/** Los parámetros ordenados por nombre y en formato de formulario (espacios como «+»), como `http_build_query` con RFC1738 del cliente oficial. */
export function parametrosZadarma(params: Record<string, string>): string {
  return Object.keys(params)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k])}`.replace(/%20/g, "+"))
    .join("&")
    .replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** La firma del encabezado Authorization: base64 del HMAC-SHA1 en hexadecimal de método + parámetros + md5(parámetros). */
export function firmaZadarma(metodo: string, params: Record<string, string>, secret: string): string {
  const texto = parametrosZadarma(params);
  const md5 = createHash("md5").update(texto, "utf8").digest("hex");
  const hex = createHmac("sha1", secret).update(metodo + texto + md5, "utf8").digest("hex");
  return Buffer.from(hex, "utf8").toString("base64");
}

export class ErrorZadarma extends Error {}

/** Llama a un método de la API (GET, o PUT/POST con los parámetros en el cuerpo). Devuelve el JSON si `status` es «success»; si no, lanza ErrorZadarma con el motivo. */
export async function apiZadarma<T = Record<string, unknown>>(cuenta: CuentaZadarma, metodo: string, params: Record<string, string> = {}, verbo: "GET" | "PUT" | "POST" = "GET"): Promise<T> {
  const todos = { ...params, format: "json" };
  const texto = parametrosZadarma(todos);
  const auth = `${cuenta.key}:${firmaZadarma(metodo, todos, cuenta.secret)}`;
  const url = verbo === "GET" ? `${BASE}${metodo}?${texto}` : `${BASE}${metodo}`;
  let r: Response;
  try {
    r = await fetch(url, {
      method: verbo,
      headers: { Authorization: auth, ...(verbo === "GET" ? {} : { "Content-Type": "application/x-www-form-urlencoded" }) },
      body: verbo === "GET" ? undefined : texto,
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
  } catch (e) {
    throw new ErrorZadarma(`Zadarma no respondió (${e instanceof Error ? e.message : String(e)}).`);
  }
  if (r.status === 429) throw new ErrorZadarma("Zadarma pidió esperar: demasiadas consultas seguidas. Prueba en un minuto.");
  const cuerpo = (await r.json().catch(() => null)) as (T & { status?: string; message?: string }) | null;
  if (!cuerpo) throw new ErrorZadarma(`Zadarma respondió ${r.status} sin datos.`);
  if (cuerpo.status !== "success") {
    const m = String(cuerpo.message ?? `respondió ${r.status}`);
    throw new ErrorZadarma(/not authorized|signature|auth/i.test(m) ? `Zadarma no aceptó las claves (${m}). Revisa la Key y el Secret en Vercel.` : `Zadarma: ${m}`);
  }
  return cuerpo;
}

/** Un número para Zadarma: solo dígitos con el código del país (Costa Rica 506, Panamá 507). Los de 8 dígitos (CR) o 7-8 (PA) se completan con el código del país. */
export function numeroParaLlamar(telefono: string, codigoPais: string): string | null {
  const d = String(telefono ?? "").replace(/\D/g, "").replace(/^00/, "");
  if (!d) return null;
  const prefijo = codigoPais.toUpperCase() === "CR" ? "506" : codigoPais.toUpperCase() === "PA" ? "507" : null;
  if (prefijo && d.startsWith(prefijo) && d.length >= prefijo.length + 7) return d;
  if (prefijo && (d.length === 8 || (prefijo === "507" && d.length === 7))) return prefijo + d;
  return d.length >= 10 ? d : null;
}

/**
 * El número que alguien escribe para llamar («Llamar» de Gestión de tienda, 19 dic 2026): con «+» o «00» delante es internacional (código del país y número, de 8 a 15 dígitos);
 * sin eso, 8 dígitos (7 en Panamá) son del país de la pantalla y 10 o más ya traen el código del país (el «+» no es obligatorio). Devuelve solo dígitos, con el código del país, o null.
 */
export function numeroEscrito(texto: string, codigoPais: string): string | null {
  const t = String(texto ?? "").trim();
  if (!t || /[a-z]/i.test(t)) return null;
  if (/^(\+|00)/.test(t)) {
    const d = t.replace(/\D/g, "").replace(/^00/, "");
    return d.length >= 8 && d.length <= 15 ? d : null;
  }
  return numeroParaLlamar(t, codigoPais);
}

/**
 * A dónde se puede llamar (28 dic 2026, revisión de seguridad): los países donde se vende. Fuera de la lista quedan los números caros o de tarificación especial de cualquier parte del
 * mundo, que una cuenta robada podría marcar con el saldo de la empresa. Un administrador puede llamar a cualquiera. `numero` = solo dígitos, con el código del país.
 */
const CODIGOS_PERMITIDOS = ["502", "503", "504", "505", "506", "507", "51", "52", "57", "58", "593"];
export const numeroPermitido = (numero: string): boolean => CODIGOS_PERMITIDOS.some((c) => numero.startsWith(c));
export const PAIS_NO_PERMITIDO = "A ese país no se llama desde el sistema. Si hace falta, lo llama un administrador.";

/** Cómo escribir el número en cada país (la ayuda junto al campo). */
export const FORMATO_NUMERO: Record<string, string> = {
  CR: "8 dígitos, por ejemplo 8888 7777. De otro país: su código y el número, por ejemplo 58 414 123 4567 (el + es opcional).",
  PA: "7 u 8 dígitos, por ejemplo 6123 4567. De otro país: su código y el número, por ejemplo 58 414 123 4567 (el + es opcional).",
};
