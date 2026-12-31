// Facturas del equipo › Gmail desde el servidor (migraciones 1033 y 1034). Las conexiones de cada persona (una o varias,
// tokens cifrados con `FACTURAS_TOKEN_KEY` en `fac_gmail`), renovación del access token con el refresh token y la lectura por la API de Gmail:
// buscar, traer un mensaje y bajar un PDF. Solo GET: nunca se envía, borra ni cambia nada del correo. La lógica pura está en
// `facturas-gmail-oauth.ts` y `facturas-correo.ts`.

import type { SupabaseClient } from "@supabase/supabase-js";
import { cifrar, descifrar } from "../seguridad/cifrado-tokens";
import { decodificarBase64Url, type MensajeGmail } from "./facturas-correo";
import { gmailNecesitaRenovar, leerConfigGmail, leerTokensGmail, URL_REVOCAR_GOOGLE, URL_TOKENS_GOOGLE, type ConfigGmail, type TokensGmail } from "./facturas-gmail-oauth";

export const SIN_MIGRACION_FACTURAS = "Falta correr las migraciones 1033 y 1034 (Facturas del equipo) en Supabase.";
/** Un buzón se conecta una sola vez en todo el sistema. */
export const CORREO_DE_OTRA_PERSONA = "Ese correo ya lo conectó otra persona del equipo.";
const API = "https://gmail.googleapis.com/gmail/v1/users/me";

export const configGmail = () => leerConfigGmail(process.env);

export interface ConexionGmail {
  id: string;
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

const COLUMNAS = "id, usuario_id, correo, access_token_cifrado, refresh_token_cifrado, access_expira, conectado_en, leer_desde, ultima_lectura, ultimo_error";

/** Los correos que conectó una persona (el primero que conectó, primero); `{ error }` sin las migraciones. */
export async function leerConexionesGmail(supabase: SupabaseClient, usuarioId: string): Promise<ConexionGmail[] | { error: string }> {
  const { data, error } = await supabase.from("fac_gmail").select(COLUMNAS).eq("usuario_id", usuarioId).order("conectado_en").order("id");
  if (error) return { error: SIN_MIGRACION_FACTURAS };
  return (data ?? []) as ConexionGmail[];
}

/** Una conexión de la persona: `null` si no existe o es de otra persona; `{ error }` sin las migraciones. */
export async function leerConexionGmail(supabase: SupabaseClient, usuarioId: string, conexionId: string): Promise<ConexionGmail | null | { error: string }> {
  const { data, error } = await supabase.from("fac_gmail").select(COLUMNAS).eq("id", conexionId).eq("usuario_id", usuarioId).maybeSingle();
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
    throw new Error(motivo === "invalid_grant" ? "Google ya no acepta el permiso: vuelve a conectar el correo." : `Google rechazó el pedido de tokens (${motivo}).`);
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

/**
 * Guarda la conexión con los tokens cifrados: si la persona ya tenía ese correo, renueva sus permisos (lo leído y desde
 * cuándo busca se mantienen); si es nuevo, lo agrega. Si el correo lo conectó otra persona, no lo toca.
 */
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
  const { data: hay, error: errorHay } = await supabase.from("fac_gmail").select("id, usuario_id").eq("correo", correo.toLowerCase()).maybeSingle();
  if (errorHay) return { error: SIN_MIGRACION_FACTURAS };
  if (hay && hay.usuario_id !== usuarioId) return { error: CORREO_DE_OTRA_PERSONA };
  const permisos = {
    access_token_cifrado: cifrar(t.accessToken, cfg.clave),
    refresh_token_cifrado: cifrar(t.refreshToken, cfg.clave),
    access_expira: t.accessExpira,
    ultimo_error: null,
    actualizado_en: ahora,
  };
  const { error } = hay
    ? await supabase.from("fac_gmail").update(permisos).eq("id", hay.id)
    : await supabase.from("fac_gmail").insert({ usuario_id: usuarioId, correo: correo.toLowerCase(), conectado_en: ahora, leer_desde: leerDesde, ...permisos });
  if (error?.code === "23505") return { error: CORREO_DE_OTRA_PERSONA };
  return error ? { error: /fac_gmail|column/.test(error.message) ? SIN_MIGRACION_FACTURAS : error.message } : {};
}

/** Quita el permiso en Google; si no responde, el token guardado se borra igual. */
export async function revocarGmail(cfg: ConfigGmail, refreshCifrado: string): Promise<void> {
  const refresh = descifrar(refreshCifrado, cfg.clave);
  if (!refresh) return;
  await fetch(URL_REVOCAR_GOOGLE, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: refresh }).toString(),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
}

/** Revoca el permiso en Google (si se puede) y borra esa conexión de la persona; lo ya leído queda. */
export async function desconectarGmail(supabase: SupabaseClient, cfg: ConfigGmail | null, usuarioId: string, conexionId: string): Promise<{ error?: string; correo?: string }> {
  const c = await leerConexionGmail(supabase, usuarioId, conexionId);
  if (!c) return { error: "Ese correo ya no está conectado." };
  if ("error" in c) return c;
  if (c && cfg) {
    await revocarGmail(cfg, c.refresh_token_cifrado);
  }
  const { error } = await supabase.from("fac_gmail").delete().eq("id", c.id).eq("usuario_id", usuarioId);
  return error ? { error: error.message } : { correo: c.correo };
}

/** Un access token vigente: lo descifra y, si está por vencer, lo renueva y guarda el nuevo. */
export async function tokenGmail(
  supabase: SupabaseClient,
  cfg: ConfigGmail,
  c: Pick<ConexionGmail, "id" | "access_token_cifrado" | "refresh_token_cifrado" | "access_expira">,
  /** Dónde está guardada la conexión: la de una persona (Facturas) o el correo de los bancos. */
  tabla: "fac_gmail" | "conc_buzon" = "fac_gmail",
): Promise<string> {
  if (!gmailNecesitaRenovar(c.access_expira, Date.now())) {
    const token = descifrar(c.access_token_cifrado, cfg.clave);
    if (token) return token;
  }
  const refresh = descifrar(c.refresh_token_cifrado, cfg.clave);
  if (!refresh) throw new Error("No se pueden leer los permisos guardados (cambió FACTURAS_TOKEN_KEY): vuelve a conectar el correo.");
  const t = await pedirTokens(cfg, { grant_type: "refresh_token", refresh_token: refresh });
  const { error } = await supabase
    .from(tabla)
    .update({
      access_token_cifrado: cifrar(t.accessToken, cfg.clave),
      ...(t.refreshToken ? { refresh_token_cifrado: cifrar(t.refreshToken, cfg.clave) } : {}),
      access_expira: t.accessExpira,
      actualizado_en: new Date().toISOString(),
    })
    .eq("id", c.id);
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
