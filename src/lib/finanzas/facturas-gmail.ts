// Facturas del equipo › Gmail desde el servidor (migración 1033). Conexión de cada persona (tokens cifrados con
// `FACTURAS_TOKEN_KEY` en `fac_gmail`), renovación del access token con el refresh token y la lectura por la API de Gmail:
// buscar, traer un mensaje y bajar un PDF. Solo GET: nunca se envía, borra ni cambia nada del correo. La lógica pura está en
// `facturas-gmail-oauth.ts` y `facturas-correo.ts`.

import type { SupabaseClient } from "@supabase/supabase-js";
import { cifrar, descifrar } from "../seguridad/cifrado-tokens";
import { decodificarBase64Url, type MensajeGmail } from "./facturas-correo";
import { gmailNecesitaRenovar, leerConfigGmail, leerTokensGmail, URL_REVOCAR_GOOGLE, URL_TOKENS_GOOGLE, type ConfigGmail, type TokensGmail } from "./facturas-gmail-oauth";

export const SIN_MIGRACION_FACTURAS = "Falta correr la migración 1033 (Facturas del equipo) en Supabase.";
const API = "https://gmail.googleapis.com/gmail/v1/users/me";

export const configGmail = () => leerConfigGmail(process.env);

export interface ConexionGmail {
  usuario_id: string;
  correo: string;
  access_token_cifrado: string;
  refresh_token_cifrado: string;
  access_expira: string;
  conectado_en: string;
  leer_desde: string;
  ultima_lectura: string | null;
  ultimo_error: string | null;
}

/** La conexión de una persona: `null` sin conectar; `{ error }` sin la migración. */
export async function leerConexionGmail(supabase: SupabaseClient, usuarioId: string): Promise<ConexionGmail | null | { error: string }> {
  const { data, error } = await supabase
    .from("fac_gmail")
    .select("usuario_id, correo, access_token_cifrado, refresh_token_cifrado, access_expira, conectado_en, leer_desde, ultima_lectura, ultimo_error")
    .eq("usuario_id", usuarioId)
    .maybeSingle();
  if (error) return { error: SIN_MIGRACION_FACTURAS };
  return (data as ConexionGmail | null) ?? null;
}

async function pedirTokens(cfg: ConfigGmail, cuerpo: Record<string, string>): Promise<TokensGmail> {
  const r = await fetch(URL_TOKENS_GOOGLE, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...cuerpo, client_id: cfg.clientId, client_secret: cfg.clientSecret }).toString(),
    signal: AbortSignal.timeout(20_000),
  });
  const json = await r.json().catch(() => null);
  if (!r.ok) {
    const motivo = json && typeof json === "object" && typeof (json as Record<string, unknown>).error === "string" ? (json as Record<string, string>).error : `HTTP ${r.status}`;
    throw new Error(motivo === "invalid_grant" ? "Google ya no acepta el permiso: vuelve a pulsar «Conectar mi correo»." : `Google rechazó el pedido de tokens (${motivo}).`);
  }
  const t = leerTokensGmail(json, Date.now());
  if (!t) throw new Error("Google respondió sin tokens.");
  return t;
}

/** Cambia el código del retorno por los tokens. */
export const intercambiarCodigoGmail = (cfg: ConfigGmail, codigo: string) => pedirTokens(cfg, { grant_type: "authorization_code", code: codigo, redirect_uri: cfg.redirectUri });

/** Un GET a la API de Gmail con el token; error legible si falla. */
async function getGmail<T>(token: string, ruta: string): Promise<T> {
  const r = await fetch(`${API}${ruta}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" }, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) {
    if (r.status === 401) throw new Error("Google no aceptó el acceso al correo: vuelve a conectar.");
    if (r.status === 403) throw new Error("Gmail negó la lectura (¿está habilitada la Gmail API en Google Cloud?).");
    if (r.status === 429) throw new Error("Gmail pidió esperar: demasiadas lecturas seguidas.");
    throw new Error(`Gmail respondió ${r.status}.`);
  }
  return (await r.json()) as T;
}

/** El correo de la cuenta conectada. */
export async function correoDeLaCuenta(token: string): Promise<string> {
  const p = await getGmail<{ emailAddress?: string }>(token, "/profile");
  const correo = String(p.emailAddress ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+$/.test(correo)) throw new Error("Gmail no devolvió el correo de la cuenta.");
  return correo;
}

/** Guarda (o reemplaza) la conexión de la persona con los tokens cifrados. */
export async function guardarConexionGmail(
  supabase: SupabaseClient,
  cfg: ConfigGmail,
  usuarioId: string,
  correo: string,
  t: TokensGmail,
  leerDesde: string,
): Promise<{ error?: string }> {
  if (!t.refreshToken) return { error: "Google no devolvió el permiso permanente: vuelve a conectar." };
  const ahora = new Date().toISOString();
  const { error } = await supabase.from("fac_gmail").upsert(
    {
      usuario_id: usuarioId,
      correo,
      access_token_cifrado: cifrar(t.accessToken, cfg.clave),
      refresh_token_cifrado: cifrar(t.refreshToken, cfg.clave),
      access_expira: t.accessExpira,
      conectado_en: ahora,
      leer_desde: leerDesde,
      ultimo_error: null,
      actualizado_en: ahora,
    },
    { onConflict: "usuario_id" },
  );
  return error ? { error: /fac_gmail/.test(error.message) ? SIN_MIGRACION_FACTURAS : error.message } : {};
}

/** Revoca el permiso en Google (si se puede) y borra la conexión; lo ya leído queda. */
export async function desconectarGmail(supabase: SupabaseClient, cfg: ConfigGmail | null, usuarioId: string): Promise<{ error?: string }> {
  const c = await leerConexionGmail(supabase, usuarioId);
  if (c && "error" in c) return c;
  if (c && cfg) {
    const refresh = descifrar(c.refresh_token_cifrado, cfg.clave);
    if (refresh) {
      await fetch(URL_REVOCAR_GOOGLE, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: refresh }).toString(),
        signal: AbortSignal.timeout(15_000),
      }).catch(() => null);
    }
  }
  const { error } = await supabase.from("fac_gmail").delete().eq("usuario_id", usuarioId);
  return error ? { error: error.message } : {};
}

/** Un access token vigente: lo descifra y, si está por vencer, lo renueva y guarda el nuevo. */
export async function tokenGmail(supabase: SupabaseClient, cfg: ConfigGmail, c: ConexionGmail): Promise<string> {
  if (!gmailNecesitaRenovar(c.access_expira, Date.now())) {
    const token = descifrar(c.access_token_cifrado, cfg.clave);
    if (token) return token;
  }
  const refresh = descifrar(c.refresh_token_cifrado, cfg.clave);
  if (!refresh) throw new Error("No se pueden leer los permisos guardados (cambió FACTURAS_TOKEN_KEY): vuelve a conectar el correo.");
  const t = await pedirTokens(cfg, { grant_type: "refresh_token", refresh_token: refresh });
  const { error } = await supabase
    .from("fac_gmail")
    .update({
      access_token_cifrado: cifrar(t.accessToken, cfg.clave),
      ...(t.refreshToken ? { refresh_token_cifrado: cifrar(t.refreshToken, cfg.clave) } : {}),
      access_expira: t.accessExpira,
      actualizado_en: new Date().toISOString(),
    })
    .eq("usuario_id", c.usuario_id);
  if (error) throw new Error(`No se pudo guardar el permiso renovado: ${error.message}`);
  return t.accessToken;
}

/** Los ids de los mensajes que cumplen la búsqueda (de lo más nuevo a lo más viejo), hasta `maximo`. */
export async function buscarMensajes(token: string, q: string, maximo: number): Promise<string[]> {
  const ids: string[] = [];
  let pagina: string | undefined;
  do {
    const p = new URLSearchParams({ q, maxResults: String(Math.min(500, maximo - ids.length)) });
    if (pagina) p.set("pageToken", pagina);
    const r = await getGmail<{ messages?: { id?: string }[]; nextPageToken?: string }>(token, `/messages?${p.toString()}`);
    for (const m of r.messages ?? []) if (m.id && /^[A-Za-z0-9_-]{1,100}$/.test(m.id)) ids.push(m.id);
    pagina = r.nextPageToken;
  } while (pagina && ids.length < maximo);
  return ids;
}

export const traerMensaje = (token: string, id: string) => getGmail<MensajeGmail>(token, `/messages/${encodeURIComponent(id)}?format=full`);

/** Los bytes de un adjunto. */
export async function traerAdjunto(token: string, mensajeId: string, adjuntoId: string): Promise<Buffer> {
  const r = await getGmail<{ data?: string }>(token, `/messages/${encodeURIComponent(mensajeId)}/attachments/${encodeURIComponent(adjuntoId)}`);
  if (!r.data) throw new Error("El adjunto vino vacío.");
  return decodificarBase64Url(r.data);
}
