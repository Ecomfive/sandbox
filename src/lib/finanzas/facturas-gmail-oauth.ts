// Facturas del equipo › «Conectar mi correo» (OAuth 2.0 de Google, solo lectura de Gmail; migración 1033). Lógica pura: la
// configuración (variables de servidor), la dirección de autorización, el `state` firmado contra CSRF (HMAC con la clave
// `FACTURAS_TOKEN_KEY`, con vencimiento, atado a la persona y a un número de una sola vez que también va en una cookie
// httpOnly) y la lectura de la respuesta de tokens. La app de Google es «Externa» y publicada sin verificar (16 dic 2026): se
// conectan cuentas @ecomfive.io, Gmail de trabajo (p. ej. el de marketing) y Gmail personales (19 dic 2026); Google muestra una vez el aviso «app no
// verificada», el permiso no vence y el proyecto admite hasta 100 cuentas en toda su vida. La conexión vive en `facturas-gmail.ts`. Prueba en
// `facturas-gmail-oauth.test.ts`.

import { randomBytes } from "node:crypto";
import { claveDesdeTexto, firmarHmac, firmasIguales } from "../seguridad/cifrado-tokens";

export interface ConfigGmail {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  clave: Buffer;
}

export const URL_AUTORIZACION_GOOGLE = "https://accounts.google.com/o/oauth2/v2/auth";
export const URL_TOKENS_GOOGLE = "https://oauth2.googleapis.com/token";
export const URL_REVOCAR_GOOGLE = "https://oauth2.googleapis.com/revoke";
/** Solo leer el correo: nunca enviar, borrar ni cambiar nada. */
export const ALCANCE_GMAIL = "https://www.googleapis.com/auth/gmail.readonly";
export const COOKIE_STATE_GMAIL = "fac_gmail_nonce";
export const MINUTOS_STATE_GMAIL = 10;
const PROPOSITO = "facturas-gmail-state";

/** Las variables que faltan para conectar (vacío = todo listo). Nunca devuelve valores. */
export function variablesGmailFaltantes(env: Record<string, string | undefined>): string[] {
  const faltan: string[] = [];
  for (const n of ["GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "GMAIL_REDIRECT_URI", "FACTURAS_TOKEN_KEY"]) if (!env[n]?.trim()) faltan.push(n);
  if (env.FACTURAS_TOKEN_KEY?.trim() && !claveDesdeTexto(env.FACTURAS_TOKEN_KEY)) faltan.push("FACTURAS_TOKEN_KEY (mínimo 32 caracteres)");
  if (env.GMAIL_REDIRECT_URI?.trim() && !/^https:\/\/[^\s]+$|^http:\/\/localhost(:\d+)?\//.test(env.GMAIL_REDIRECT_URI.trim())) faltan.push("GMAIL_REDIRECT_URI (https)");
  return faltan;
}

export function leerConfigGmail(env: Record<string, string | undefined>): ConfigGmail | null {
  if (variablesGmailFaltantes(env).length) return null;
  return {
    clientId: env.GMAIL_CLIENT_ID!.trim(),
    clientSecret: env.GMAIL_CLIENT_SECRET!.trim(),
    redirectUri: env.GMAIL_REDIRECT_URI!.trim(),
    clave: claveDesdeTexto(env.FACTURAS_TOKEN_KEY)!,
  };
}

export const nuevoNonceGmail = () => randomBytes(16).toString("base64url");

/** El `state`: `<datos base64url>.<firma>`; los datos llevan la persona, el número de una vez y el vencimiento. */
export function firmarStateGmail(datos: { usuarioId: string; nonce: string; vence: number }, clave: Buffer): string {
  const cuerpo = Buffer.from(JSON.stringify({ u: datos.usuarioId, n: datos.nonce, v: datos.vence })).toString("base64url");
  return `${cuerpo}.${firmarHmac(cuerpo, clave, PROPOSITO)}`;
}

/** Verifica el `state` del retorno: firma, vencimiento, misma persona y mismo número que la cookie. */
export function verificarStateGmail(
  state: string | null,
  esperado: { usuarioId: string; nonceCookie: string | null | undefined; ahora: number },
  clave: Buffer,
): { ok: true } | { ok: false; motivo: string } {
  if (!state || state.length > 600) return { ok: false, motivo: "Falta el state." };
  const [cuerpo, firma, ...resto] = state.split(".");
  if (!cuerpo || !firma || resto.length) return { ok: false, motivo: "State mal formado." };
  if (!firmasIguales(firma, firmarHmac(cuerpo, clave, PROPOSITO))) return { ok: false, motivo: "La firma del state no coincide." };
  let d: { u?: unknown; n?: unknown; v?: unknown };
  try {
    d = JSON.parse(Buffer.from(cuerpo, "base64url").toString("utf8"));
  } catch {
    return { ok: false, motivo: "State mal formado." };
  }
  if (typeof d.v !== "number" || d.v < esperado.ahora) return { ok: false, motivo: "La autorización tardó demasiado: vuelve a pulsar «Conectar mi correo»." };
  if (d.u !== esperado.usuarioId) return { ok: false, motivo: "La autorización la empezó otra persona." };
  if (typeof d.n !== "string" || !esperado.nonceCookie || !firmasIguales(d.n, esperado.nonceCookie)) return { ok: false, motivo: "La autorización no se empezó en este navegador." };
  return { ok: true };
}

/**
 * La pantalla de Google. `access_type=offline` + `prompt=consent` para que siempre devuelva el refresh token. Siempre pide
 * elegir la cuenta (`select_account`): el correo del perfil no siempre es el que se quiere conectar (Gmail de marketing). Con
 * `correoSugerido` lo deja marcado como sugerencia; sin él («Agregar otro correo») no sugiere ninguno.
 */
export function urlAutorizacionGmail(cfg: Pick<ConfigGmail, "clientId" | "redirectUri">, state: string, correoSugerido?: string | null): string {
  const p = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: cfg.redirectUri,
    response_type: "code",
    scope: ALCANCE_GMAIL,
    access_type: "offline",
    prompt: "consent select_account",
    include_granted_scopes: "true",
    state,
  });
  if (correoSugerido && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correoSugerido)) p.set("login_hint", correoSugerido);
  return `${URL_AUTORIZACION_GOOGLE}?${p.toString()}`;
}

export interface TokensGmail {
  accessToken: string;
  /** Solo viene al conectar (o si Google lo rota). */
  refreshToken: string | null;
  accessExpira: string;
  alcances: string[];
}

/** La respuesta del punto de tokens (código o renovación); null si no trae lo necesario. */
export function leerTokensGmail(v: unknown, ahora: number): TokensGmail | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const access = typeof o.access_token === "string" ? o.access_token : "";
  const exp = Number(o.expires_in);
  if (!access || !Number.isFinite(exp) || exp <= 0) return null;
  return {
    accessToken: access,
    refreshToken: typeof o.refresh_token === "string" && o.refresh_token ? o.refresh_token : null,
    accessExpira: new Date(ahora + exp * 1000).toISOString(),
    alcances: typeof o.scope === "string" ? o.scope.split(/\s+/).filter(Boolean) : [],
  };
}

/** ¿Hay que renovar el access token? (le quedan menos de 5 minutos). */
export function gmailNecesitaRenovar(accessExpira: string, ahora: number): boolean {
  const t = Date.parse(accessExpira);
  return Number.isNaN(t) || t - ahora < 5 * 60_000;
}
