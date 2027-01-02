// iComfly (13 nov 2026, pedido de Hernán): el sistema habla con el «Conector Claude» de cada tienda (servidor MCP) como cliente OAuth, igual que Claude.ai.
// Aquí lo que va por red: registrar el cliente, cambiar el código por los tokens, renovarlos y llamar las herramientas (`tools/call`). Los tokens se guardan
// cifrados en `tienda_icomfly` (migración 0284) y nunca salen del servidor. Las piezas sin red, con prueba, están en `icomfly-oauth.ts`.

import type { SupabaseClient } from "@supabase/supabase-js";
import { prefijoDelEspacio } from "@/lib/espacios/registro";
import { cifrar } from "@/lib/seguridad/cifrado-tokens";
import {
  claveIcomfly,
  clavesIcomfly,
  contenidoHerramienta,
  descifrarIcomfly,
  ICOMFLY_API,
  leerTokensIcomfly,
  nuevoPkce,
  respuestaRpc,
  urlAutorizacionIcomfly,
  venceProntoIcomfly,
  type TokensIcomfly,
} from "./icomfly-oauth";
import { conversacionesParaMirar, formaDe, primeraConversacion } from "./forma-conector";
import { idsDeFlujos, textosDeFlujo } from "./flujos-icomfly";
import { resumenDeLogs } from "./ia-icomfly";
import { resumenDeSaldo } from "./saldo-deepseek";
import { argumentosPara, canalesYNumeros, detalleDeParametros, codigosDe, cruceRemitenteTipo, detalleSinNumero, etiquetasDeAsesor, mensajesRepetidos, funcionesDeActividad, funcionesDePedidos, LECTURAS_DEL_EQUIPO, funcionesDeLeido, nombresDeLista, nombresQueInteresan, parametrosConObligatorios, primerPedido, valoresDeEstado, resumenDeLista, sinDatos, type Dato, type Valores } from "./prueba-conector";

export const SIN_MIGRACION_ICOMFLY = "Falta correr la migración 0284 (iComfly) en Supabase.";
const PROTOCOLO = "2025-06-18";
const TIEMPO = 25_000;
// Velocidad del chat (21 dic 2026, Hernán: «se queda pegado» y «iComfly no respondió (504)»): una LECTURA espera menos (12 s) y, si iComfly contesta 502/503/504 o se pasa
// del tiempo, se reintenta una vez; un ENVÍO espera lo de siempre y nunca se repite solo (no se manda dos veces el mismo mensaje).
const TIEMPO_LECTURA = 12_000;
/** Lo que solo lee (se puede repetir sin efectos): `tools/list` y las funciones que empiezan por ver_, listar_, buscar_, obtener_, info_, consultar_, detalle_. */
const esLectura = (metodo: string, params: unknown) =>
  metodo === "tools/list" || (metodo === "tools/call" && /^(ver|listar|buscar|obtener|info|consultar|detalle)_/.test(String((params as { name?: unknown })?.name ?? "")));
/** El salto de línea entre el resumen de una prueba y su detalle. */
const SALTO = String.fromCharCode(10);

export interface ConexionIcomfly {
  tiendaId: string;
  mcpUrl: string;
  conectado: boolean;
  conectadoEn: string | null;
  ultimaPrueba: string | null;
  /** El detalle de la última prueba (debajo del resumen): campos y valores de estado de las funciones de lectura, sin datos de clientes. */
  detallePrueba: string | null;
  ultimoError: string | null;
}

type Fila = Record<string, unknown>;
const falta = (m: string | undefined) => /tienda_icomfly|schema cache|does not exist/i.test(m ?? "");

/** La conexión de cada tienda (sin tokens). `null` si falta la migración. */
export async function conexionesIcomfly(supabase: SupabaseClient, tiendaIds: string[]): Promise<Map<string, ConexionIcomfly> | null> {
  if (!tiendaIds.length) return new Map();
  const { data, error } = await supabase.from("tienda_icomfly").select("tienda_id, mcp_url, access_cifrado, conectado_en, ultima_prueba, ultimo_error").in("tienda_id", tiendaIds);
  if (error) return falta(error.message) ? null : new Map();
  return new Map(
    (data ?? []).map((f) => [
      f.tienda_id as string,
      {
        tiendaId: f.tienda_id as string,
        mcpUrl: f.mcp_url as string,
        conectado: !!f.access_cifrado,
        conectadoEn: (f.conectado_en as string | null) ?? null,
        // Solo el resumen: lo de debajo es el detalle técnico de la prueba y no va a la pantalla.
        ultimaPrueba: (f.ultima_prueba as string | null)?.split(SALTO)[0] ?? null,
        detallePrueba: (f.ultima_prueba as string | null)?.split(SALTO).slice(1).join("\n") || null,
        ultimoError: (f.ultimo_error as string | null) ?? null,
      },
    ]),
  );
}

/** Guarda (o cambia) la dirección del conector de una tienda. Cambiarla borra la autorización anterior. */
export async function guardarUrlConector(supabase: SupabaseClient, tiendaId: string, mcpUrl: string): Promise<{ error?: string }> {
  const { data: antes, error: e1 } = await supabase.from("tienda_icomfly").select("mcp_url").eq("tienda_id", tiendaId).maybeSingle();
  if (e1) return { error: falta(e1.message) ? SIN_MIGRACION_ICOMFLY : "No se pudo leer la conexión." };
  const cambia = !antes || antes.mcp_url !== mcpUrl;
  const { error } = await supabase.from("tienda_icomfly").upsert(
    {
      tienda_id: tiendaId,
      mcp_url: mcpUrl,
      ...(cambia ? { access_cifrado: null, refresh_cifrado: null, expira_en: null, conectado_en: null, ultima_prueba: null, ultimo_error: null } : {}),
      actualizado_en: new Date().toISOString(),
    },
    { onConflict: "tienda_id" },
  );
  return error ? { error: "No se pudo guardar la dirección del conector." } : {};
}

/** Registra el sistema como cliente en iComfly para esa dirección de retorno (registro dinámico, sin secreto: PKCE). */
async function registrarCliente(redirectUri: string): Promise<string> {
  const r = await fetch(`${ICOMFLY_API}/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_name: "Ecomfive Sistema",
      redirect_uris: [redirectUri],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: "mcp read",
    }),
    signal: AbortSignal.timeout(TIEMPO),
  });
  const j = (await r.json().catch(() => ({}))) as { client_id?: string; error_description?: string; error?: string };
  if (!r.ok || !j.client_id) throw new Error(`iComfly no registró el cliente (${r.status}${j.error_description || j.error ? `: ${j.error_description ?? j.error}` : ""}).`);
  return j.client_id;
}

/** Empieza la autorización: registra el cliente si hace falta, guarda el verificador PKCE (cifrado) y devuelve a dónde mandar a la persona. */
export async function empezarAutorizacion(supabase: SupabaseClient, tiendaId: string, redirectUri: string, state: string): Promise<{ url: string } | { error: string }> {
  const clave = claveIcomfly();
  if (!clave) return { error: "Falta la clave para cifrar los tokens (ICOMFLY_TOKEN_KEY o, mientras no esté, SUPABASE_SERVICE_ROLE_KEY)." };
  const { data: f, error } = await supabase.from("tienda_icomfly").select("mcp_url, client_id, redirect_uri").eq("tienda_id", tiendaId).maybeSingle();
  if (error) return { error: falta(error.message) ? SIN_MIGRACION_ICOMFLY : "No se pudo leer la conexión." };
  if (!f) return { error: "Primero pega la dirección del conector de la tienda." };
  let clientId = (f.client_id as string | null) ?? null;
  try {
    if (!clientId || f.redirect_uri !== redirectUri) clientId = await registrarCliente(redirectUri);
  } catch (e) {
    return { error: (e as Error).message };
  }
  const { verificador, desafio } = nuevoPkce();
  const { error: e2 } = await supabase
    .from("tienda_icomfly")
    .update({ client_id: clientId, redirect_uri: redirectUri, pkce_cifrado: cifrar(verificador, clave), actualizado_en: new Date().toISOString() })
    .eq("tienda_id", tiendaId);
  if (e2) return { error: "No se pudo preparar la autorización." };
  return { url: urlAutorizacionIcomfly({ clientId, redirectUri, desafio, state, recurso: f.mcp_url as string }) };
}

async function pedirTokens(cuerpo: Record<string, string>): Promise<TokensIcomfly> {
  const r = await fetch(`${ICOMFLY_API}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(cuerpo).toString(),
    signal: AbortSignal.timeout(TIEMPO),
  });
  const j = await r.json().catch(() => ({}));
  const t = r.ok ? leerTokensIcomfly(j, Date.now()) : null;
  if (!t) throw new Error(`iComfly no entregó los tokens (${r.status}${(j as { error?: string }).error ? `: ${(j as { error?: string }).error}` : ""}).`);
  return t;
}

/** Termina la autorización: cambia el código por los tokens y los guarda cifrados. */
export async function terminarAutorizacion(supabase: SupabaseClient, tiendaId: string, codigo: string, usuarioId: string): Promise<{ error?: string }> {
  const claves = clavesIcomfly();
  const clave = claves[0];
  if (!clave) return { error: "Falta la clave para cifrar los tokens." };
  const { data: f } = await supabase.from("tienda_icomfly").select("mcp_url, client_id, redirect_uri, pkce_cifrado").eq("tienda_id", tiendaId).maybeSingle();
  const verificador = f?.pkce_cifrado ? (descifrarIcomfly(f.pkce_cifrado as string, claves)?.texto ?? null) : null;
  if (!f || !f.client_id || !f.redirect_uri || !verificador) return { error: "La autorización no se empezó desde el sistema: vuelve a pulsar «Conectar iComfly»." };
  try {
    const t = await pedirTokens({ grant_type: "authorization_code", code: codigo, redirect_uri: f.redirect_uri as string, client_id: f.client_id as string, code_verifier: verificador, resource: f.mcp_url as string });
    await guardarTokens(supabase, tiendaId, t, clave, { conectadoPor: usuarioId });
    return {};
  } catch (e) {
    await supabase.from("tienda_icomfly").update({ ultimo_error: (e as Error).message.slice(0, 300) }).eq("tienda_id", tiendaId);
    return { error: (e as Error).message };
  }
}

async function guardarTokens(supabase: SupabaseClient, tiendaId: string, t: TokensIcomfly, clave: Buffer, extra: { conectadoPor?: string } = {}) {
  tokens.delete(`${await prefijoDelEspacio()}${tiendaId}`);
  const ahora = new Date().toISOString();
  await supabase
    .from("tienda_icomfly")
    .update({
      access_cifrado: cifrar(t.access, clave),
      ...(t.refresh ? { refresh_cifrado: cifrar(t.refresh, clave) } : {}),
      expira_en: t.expiraEn,
      pkce_cifrado: null,
      ultimo_error: null,
      actualizado_en: ahora,
      ...(extra.conectadoPor ? { conectado_en: ahora, conectado_por: extra.conectadoPor } : {}),
    })
    .eq("tienda_id", tiendaId);
}

/** El token ya leído de cada tienda, mientras el proceso viva (sin leer la base en cada llamada del chat); se vuelve a leer al minuto o antes de que venza. */
const tokens = new Map<string, { token: string; mcpUrl: string; hasta: number }>();

/** El token vigente de la tienda (lo renueva si vence en menos de 2 minutos). */
async function tokenVigente(supabase: SupabaseClient, tiendaId: string): Promise<{ token: string; mcpUrl: string } | { error: string }> {
  const guardado = tokens.get(`${await prefijoDelEspacio()}${tiendaId}`);
  if (guardado && guardado.hasta > Date.now()) return { token: guardado.token, mcpUrl: guardado.mcpUrl };
  const r = await tokenDeLaBase(supabase, tiendaId);
  if (!("error" in r)) tokens.set(`${await prefijoDelEspacio()}${tiendaId}`, { ...r, hasta: Date.now() + 60_000 });
  return r;
}

async function tokenDeLaBase(supabase: SupabaseClient, tiendaId: string): Promise<{ token: string; mcpUrl: string } | { error: string }> {
  const claves = clavesIcomfly();
  const clave = claves[0];
  if (!clave) return { error: "Falta la clave para descifrar los tokens." };
  const { data: f, error } = await supabase.from("tienda_icomfly").select("mcp_url, client_id, access_cifrado, refresh_cifrado, expira_en").eq("tienda_id", tiendaId).maybeSingle();
  if (error) return { error: falta(error.message) ? SIN_MIGRACION_ICOMFLY : "No se pudo leer la conexión con iComfly." };
  if (!f?.access_cifrado) return { error: "La tienda no está conectada a iComfly." };
  const a = descifrarIcomfly(f.access_cifrado as string, claves);
  if (!a) return { error: "No se pudo leer el token de iComfly: vuelve a conectar la tienda." };
  const acceso = a.texto;
  const r = f.refresh_cifrado ? descifrarIcomfly(f.refresh_cifrado as string, claves) : null;
  const refresh = r?.texto ?? null;
  // Tokens guardados con la clave anterior (derivada de la clave de servicio): se vuelven a cifrar con `ICOMFLY_TOKEN_KEY` (auditoría de seguridad, 18 nov 2026).
  // Solo si nadie los cambió mientras tanto (otra petición pudo renovarlos): si no, no se pisan los nuevos.
  if (a.anterior || r?.anterior) {
    let cambio = supabase
      .from("tienda_icomfly")
      .update({ access_cifrado: cifrar(acceso, clave), ...(refresh ? { refresh_cifrado: cifrar(refresh, clave) } : {}) })
      .eq("tienda_id", tiendaId)
      .eq("access_cifrado", f.access_cifrado as string);
    if (f.refresh_cifrado) cambio = cambio.eq("refresh_cifrado", f.refresh_cifrado as string);
    const { error: e } = await cambio;
    if (e) console.error("iComfly: no se pudieron volver a cifrar los tokens con la clave nueva", e.message);
  }
  if (!venceProntoIcomfly((f.expira_en as string | null) ?? null, Date.now())) return { token: acceso, mcpUrl: f.mcp_url as string };
  if (!refresh || !f.client_id) return { token: acceso, mcpUrl: f.mcp_url as string };
  try {
    const t = await pedirTokens({ grant_type: "refresh_token", refresh_token: refresh, client_id: f.client_id as string, resource: f.mcp_url as string });
    await guardarTokens(supabase, tiendaId, t, clave);
    return { token: t.access, mcpUrl: f.mcp_url as string };
  } catch (e) {
    await supabase.from("tienda_icomfly").update({ ultimo_error: (e as Error).message.slice(0, 300) }).eq("tienda_id", tiendaId);
    return { error: "iComfly no renovó el acceso: vuelve a conectar la tienda." };
  }
}

/** Una sesión MCP por tienda, mientras el proceso viva (el servidor la puede dar o no). */
const sesiones = new Map<string, { id: string | null; vence: number }>();
let siguienteId = 1;

async function rpc(url: string, token: string, metodo: string, params: unknown, sesion: string | null, notificacion = false, espera = TIEMPO) {
  const id = siguienteId++;
  const r = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
      "MCP-Protocol-Version": PROTOCOLO,
      ...(sesion ? { "Mcp-Session-Id": sesion } : {}),
    },
    body: JSON.stringify(notificacion ? { jsonrpc: "2.0", method: metodo, params } : { jsonrpc: "2.0", id, method: metodo, params }),
    signal: AbortSignal.timeout(espera),
  });
  const texto = await r.text();
  return { status: r.status, sesion: r.headers.get("mcp-session-id"), respuesta: notificacion ? null : respuestaRpc(texto, id) };
}

/** Las sesiones que se están abriendo: dos llamadas a la vez comparten una en vez de abrir dos. */
const abriendo = new Map<string, Promise<string | null>>();

async function sesionDe(tiendaId: string, url: string, token: string, nueva = false): Promise<string | null> {
  const s = sesiones.get(tiendaId);
  if (!nueva && s && s.vence > Date.now()) return s.id;
  let apertura = abriendo.get(tiendaId);
  if (!apertura) {
    apertura = abrirSesion(tiendaId, url, token).finally(() => abriendo.delete(tiendaId));
    abriendo.set(tiendaId, apertura);
  }
  return apertura;
}

async function abrirSesion(tiendaId: string, url: string, token: string): Promise<string | null> {
  const ini = await rpc(url, token, "initialize", { protocolVersion: PROTOCOLO, capabilities: {}, clientInfo: { name: "Ecomfive Sistema", version: "1.0" } }, null);
  if (ini.status === 401) throw new Error("iComfly rechazó el acceso: vuelve a conectar la tienda.");
  if (!ini.respuesta || ini.respuesta.error) throw new Error(`iComfly no inició la conexión (${ini.status}${ini.respuesta?.error?.message ? `: ${ini.respuesta.error.message}` : ""}).`);
  // El aviso de «listo» no tiene respuesta: no se espera (antes podía sumar hasta 25 s a la primera llamada).
  void rpc(url, token, "notifications/initialized", {}, ini.sesion, true).catch(() => null);
  sesiones.set(tiendaId, { id: ini.sesion, vence: Date.now() + 10 * 60_000 });
  return ini.sesion;
}

/** Llama un método MCP de la tienda (con sesión; si la sesión venció, la renueva una vez). */
async function llamar(supabase: SupabaseClient, tiendaId: string, metodo: string, params: unknown): Promise<{ result: unknown } | { error: string }> {
  const acceso = await tokenVigente(supabase, tiendaId);
  if ("error" in acceso) return acceso;
  const lectura = esLectura(metodo, params);
  const espera = lectura ? TIEMPO_LECTURA : TIEMPO;
  // Una lectura que falla por iComfly (502/503/504 o se pasó del tiempo) se intenta otra vez; un envío no.
  for (let intento = 0; intento < (lectura ? 2 : 1); intento++) {
    try {
      let saturado = false;
      for (const nueva of [false, true]) {
        const sesion = await sesionDe(tiendaId, acceso.mcpUrl, acceso.token, nueva);
        const r = await rpc(acceso.mcpUrl, acceso.token, metodo, params, sesion, false, espera);
        if ((r.status === 404 || r.status === 400) && !nueva) continue;
        if (r.status === 401) {
          tokens.delete(`${await prefijoDelEspacio()}${tiendaId}`);
          return { error: "iComfly rechazó el acceso: vuelve a conectar la tienda." };
        }
        if (!r.respuesta) {
          if (r.status >= 502 && r.status <= 504 && lectura && intento === 0) {
            saturado = true;
            break;
          }
          return { error: r.status >= 500 ? "iComfly está lento o caído en este momento: se vuelve a intentar solo." : `iComfly no respondió (${r.status}).` };
        }
        if (r.respuesta.error) return { error: r.respuesta.error.message ?? "iComfly devolvió un error." };
        return { result: r.respuesta.result };
      }
      if (saturado) continue;
      return { error: "iComfly no aceptó la sesión." };
    } catch (e) {
      const tarde = (e as Error).name === "TimeoutError";
      if (tarde && lectura && intento === 0) continue;
      return { error: tarde ? "iComfly tardó demasiado en responder: se vuelve a intentar solo." : (e as Error).message };
    }
  }
  return { error: "iComfly está lento o caído en este momento: se vuelve a intentar solo." };
}

export interface HerramientaIcomfly {
  name: string;
  description?: string;
  inputSchema?: unknown;
}

/** Las herramientas que el conector de la tienda permite. */
export async function herramientasIcomfly(supabase: SupabaseClient, tiendaId: string): Promise<{ herramientas: HerramientaIcomfly[] } | { error: string }> {
  const todas: HerramientaIcomfly[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 20; i++) {
    const r = await llamar(supabase, tiendaId, "tools/list", cursor ? { cursor } : {});
    if ("error" in r) return r;
    const res = r.result as { tools?: HerramientaIcomfly[]; nextCursor?: string };
    todas.push(...(res.tools ?? []));
    if (!res.nextCursor) break;
    cursor = res.nextCursor;
  }
  return { herramientas: todas };
}

/** Llama una herramienta del conector (`ver_conversacion_whatsapp`, `enviar_mensaje_whatsapp`…) y devuelve lo que contestó. */
export async function herramientaIcomfly(supabase: SupabaseClient, tiendaId: string, nombre: string, args: Record<string, unknown>): Promise<{ datos: unknown } | { error: string }> {
  const r = await llamar(supabase, tiendaId, "tools/call", { name: nombre, arguments: args });
  if ("error" in r) return r;
  const c = contenidoHerramienta(r.result);
  if (c.esError) return { error: typeof c.datos === "string" ? c.datos.slice(0, 700) : `iComfly no pudo hacer «${nombre}».` };
  return { datos: c.datos };
}

/** Prueba la conexión: la identidad de la tienda en iComfly y cuántas herramientas permite. Deja anotado el resultado. */
export async function probarIcomfly(supabase: SupabaseClient, tiendaId: string): Promise<{ resumen: string } | { error: string }> {
  const [info, lista] = await Promise.all([herramientaIcomfly(supabase, tiendaId, "info_tienda", {}), herramientasIcomfly(supabase, tiendaId)]);
  if ("error" in lista) {
    await supabase.from("tienda_icomfly").update({ ultimo_error: lista.error.slice(0, 300) }).eq("tienda_id", tiendaId);
    return lista;
  }
  const d = "datos" in info && info.datos && typeof info.datos === "object" ? (info.datos as Fila) : null;
  const nombre = d ? String(d.nombre ?? d.name ?? d.tienda ?? "").trim() : "";
  // Las funciones de pausa y de flujos, para ver con qué se pausa cada cosa en un chat (14 nov 2026).
  const pausa = lista.herramientas.map((h) => h.name).filter((n) => /paus|flujo|flow/i.test(n));
  // Y las de pedidos, guías, envíos y Drop (solo nombres), para ver qué se puede leer de ahí (16 dic 2026).
  const deEnvios = funcionesDePedidos(lista.herramientas.map((h) => h.name));
  // Y las que podrían dar la actividad de cada persona del equipo (2 ene 2027): solo nombres aquí; sus parámetros y su descripción quedan debajo.
  const deActividad = funcionesDeActividad(lista.herramientas.map((h) => h.name));
  const resumen = `${nombre || "Conectada"} · ${lista.herramientas.length} funciones${pausa.length ? ` · pausa: ${pausa.join(", ")}` : ""}${deEnvios.length ? ` · pedidos y envíos: ${deEnvios.join(", ")}` : ""}${deActividad.length ? ` · actividad del equipo: ${deActividad.join(", ")}` : ""}`;
  // Debajo del resumen (no se muestra en pantalla) queda qué dejan saber las funciones de lectura para «Por atender», sin datos de clientes (`prueba-conector.ts`, 30 nov 2026).
  const detalle: string[] = [];
  // Costa Rica (19 dic 2026): para saber si la dirección se puede cambiar en Drop desde aquí, qué piden y para qué sirven las funciones de pedidos que escriben (solo la definición, nunca datos).
  const DE_DIRECCION = /^(actualizar_pedido|despachar_pedido|asignar_guia_pedido|detalle_pedido|editar_formulario_pedido|ver_formulario_pedido|cambiar_estado_pedido|correcciones_pendientes)$|direcc|address/i;
  const definiciones = lista.herramientas.filter((h) => DE_DIRECCION.test(h.name)).slice(0, 15);
  if (definiciones.length) {
    detalle.push("— funciones de pedidos y dirección (definición)");
    for (const h of definiciones) {
      const props = h.inputSchema && typeof h.inputSchema === "object" ? ((h.inputSchema as { properties?: Record<string, { description?: string; type?: string }> }).properties ?? {}) : {};
      const params = parametrosConObligatorios(h.inputSchema).join(", ");
      detalle.push(`  ${h.name}(${params}): ${(h.description ?? "").replace(/\s+/g, " ").slice(0, 400)}`);
      for (const [k, v] of Object.entries(props).slice(0, 30)) if (v?.description) detalle.push(`    · ${k.slice(0, 40)}: ${String(v.description).replace(/\s+/g, " ").slice(0, 700)}`);
    }
  }
  let reloj: ReturnType<typeof setTimeout> | undefined;
  const canales: string[] = ["— canales y números: no respondió a tiempo"];
  const pruebas = Promise.all([queEntrega(supabase, tiendaId, lista.herramientas, detalle).catch(() => detalle.push("No se pudo terminar la prueba.")), canalesDeLosChats(supabase, tiendaId, canales).catch(() => canales.push("No se pudo terminar el conteo."))]);
  await Promise.race([pruebas, new Promise((listo) => (reloj = setTimeout(listo, TOPE_PRUEBA)))]);
  clearTimeout(reloj);
  await supabase.from("tienda_icomfly").update({ ultima_prueba: [resumen, ...canales, ...detalle].join(SALTO).slice(0, 30_000), ultimo_error: null }).eq("tienda_id", tiendaId);
  return { resumen };
}

/** Cuántos flujos se leen, como mucho, para reconocer sus mensajes (cada uno es una llamada de solo lectura a iComfly). */
const MAX_FLUJOS_A_LEER = 40;

/**
 * Los textos que mandan los flujos de automatización de la tienda (18 dic 2026): `reglas_automatizacion` da la lista y `ver_flujo` el detalle de cada uno, con el texto exacto de sus mensajes.
 * Solo lectura. Sirve para saber si un mensaje del equipo sin nombre lo mandó un flujo o una persona (`flujos-icomfly.ts`). Devuelve los textos, cuántos flujos se leyeron y, si algo falló, por qué.
 */
export async function textosDeFlujosDeIcomfly(supabase: SupabaseClient, tiendaId: string): Promise<{ textos: string[]; flujos: number; error?: string }> {
  const lista = await herramientaIcomfly(supabase, tiendaId, "reglas_automatizacion", { solo_activas: false, limite: 100 });
  if ("error" in lista) return { textos: [], flujos: 0, error: lista.error.slice(0, 200) };
  const ids = idsDeFlujos(lista.datos, MAX_FLUJOS_A_LEER);
  const textos: string[] = [];
  let leidos = 0;
  for (let i = 0; i < ids.length; i += 6) {
    const tanda = await Promise.all(ids.slice(i, i + 6).map((id) => herramientaIcomfly(supabase, tiendaId, "ver_flujo", { flujo_id: id })));
    for (const r of tanda) {
      if ("error" in r) continue;
      leidos++;
      for (const t of textosDeFlujo(r.datos)) if (!textos.includes(t)) textos.push(t);
    }
  }
  return { textos, flujos: leidos, ...(ids.length && !leidos ? { error: "iComfly no dejó leer ningún flujo" } : {}) };
}

/** Cuántos chats sin número se abren, como mucho, para ver si el detalle sí lo trae. */
const MAX_SIN_NUMERO = 30;

/** ¿Un chat sin número es de otro canal o iComfly no entrega el dato? Solo cuentas, sin nombres ni teléfonos. */
async function canalesDeLosChats(supabase: SupabaseClient, tiendaId: string, lineas: string[]): Promise<void> {
  const pedir = async (herramienta: string) => {
    const r = await herramientaIcomfly(supabase, tiendaId, herramienta, { limite: 500 });
    return "error" in r ? herramientaIcomfly(supabase, tiendaId, herramienta, { limite: 50 }) : r;
  };
  const [recientes, pendientes] = await Promise.all([pedir("listar_conversaciones_recientes"), pedir("mensajes_sin_responder")]);
  if ("error" in recientes) {
    lineas[0] = "— canales y números: iComfly no entregó las conversaciones";
    return;
  }
  const r = canalesYNumeros(recientes.datos, "error" in pendientes ? null : pendientes.datos);
  lineas.splice(0, lineas.length, "— canales y números", ...r.lineas.map((l) => `  ${l}`));
  const abrir = r.sinNumero.slice(0, MAX_SIN_NUMERO);
  const abiertos: { canal: string; contacto: unknown }[] = [];
  const i = lineas.push(`  sin número en la lista: ${r.sinNumero.length}; sin abrir todavía`) - 1;
  for (let n = 0; n < abrir.length; n += 5) {
    await Promise.all(
      abrir.slice(n, n + 5).map(async (c) => {
        const v = await herramientaIcomfly(supabase, tiendaId, "ver_conversacion_whatsapp", { conversation_id: c.id, limite: 1 });
        if (!("error" in v)) abiertos.push({ canal: c.canal, contacto: (v.datos as { contacto?: unknown } | null)?.contacto });
      }),
    );
    lineas[i] = `  sin número en la lista: ${r.sinNumero.length}; abiertos ${abiertos.length}: ${detalleSinNumero(abiertos)}`;
  }
}

/** Las páginas que prueban la conexión tienen 60 segundos: la prueba se corta antes y queda lo que alcanzó a llegar. */
const TOPE_PRUEBA = 40_000;

/**
 * ¿Alguna función deja saber qué chats piden un asesor o tienen el bot apagado? Llama solo funciones de lectura. Cada una escribe en su renglón de `lineas`, así que lo que no llegue a tiempo queda marcado.
 */
async function queEntrega(supabase: SupabaseClient, tiendaId: string, herramientas: HerramientaIcomfly[], lineas: string[]): Promise<void> {
  lineas.push(`funciones que interesan: ${nombresQueInteresan(herramientas.map((h) => h.name)).join(", ")}`);
  // Los errores del bot de los últimos días (30 dic 2026): con esto se vigila que la IA de iComfly no se quede sin créditos (`ia-icomfly.ts`). Solo muestras cortas, sin datos de clientes.
  if (herramientas.some((x) => x.name === "get_bot_logs")) {
    const errores = await herramientaIcomfly(supabase, tiendaId, "get_bot_logs", { dias: 3, limite: 20, solo_errores: true });
    lineas.push("error" in errores ? `— get_bot_logs solo errores: falló (${sinDatos(errores.error).slice(0, 160)})` : `— get_bot_logs solo errores: ${resumenDeLogs(errores.datos)}`);
    // Y sin filtro (30 dic 2026): el aviso de créditos de iComfly de esa mañana no salió en «solo errores»; con esto se ve si quedó anotado en los registros completos y cómo.
    const todos = await herramientaIcomfly(supabase, tiendaId, "get_bot_logs", { dias: 2, limite: 50 });
    lineas.push("error" in todos ? `— get_bot_logs sin filtro (2 días): falló (${sinDatos(todos.error).slice(0, 160)})` : `— get_bot_logs sin filtro (2 días): ${resumenDeLogs(todos.datos)}`);
    // El saldo de DeepSeek (30 dic 2026): lo que de verdad dice si la IA de iComfly se quedó sin créditos. Solo el monto, nunca la llave.
    lineas.push(`— saldo de DeepSeek: ${await resumenDeSaldo()}`);
  }
  // Leído y no leído (28 dic 2026): nombre, parámetros y descripción, para saber si el conector deja marcar un chat como no leído.
  for (const nombre of funcionesDeLeido(herramientas.map((h) => h.name))) {
    const h = herramientas.find((x) => x.name === nombre);
    if (h) lineas.push(`  leído: ${nombre}(${parametrosConObligatorios(h.inputSchema).join(", ")}): ${sinDatos(h.description ?? "sin descripción").slice(0, 260)}`);
  }
  // Actividad del equipo (2 ene 2027): qué piden y para qué sirven las funciones que podrían dar el tiempo y las acciones de cada persona (solo la definición, nunca datos).
  const deActividad = funcionesDeActividad(herramientas.map((h) => h.name));
  if (!deActividad.length) lineas.push("— actividad del equipo: el conector no trae funciones con esos nombres (usuario, equipo, agente, actividad, productividad, rendimiento…)");
  for (const nombre of deActividad.slice(0, 15)) {
    const h = herramientas.find((x) => x.name === nombre);
    if (h) lineas.push(`  actividad: ${nombre}(${parametrosConObligatorios(h.inputSchema).join(", ")}): ${sinDatos(h.description ?? "sin descripción").slice(0, 260)}`);
  }
  // La lista de chats recientes (28 dic 2026): qué significa cada parámetro (sobre todo `solo`, que podría traer directo los no leídos).
  const lista = herramientas.find((x) => x.name === "listar_conversaciones_recientes");
  if (lista) lineas.push(`  chats recientes: ${sinDatos(lista.description ?? "sin descripción").slice(0, 300)}${SALTO}  parámetros: ${sinDatos(detalleDeParametros(lista.inputSchema))}`);
  const mirar = async (nombre: string, valores: Valores, fijar: Dato[], extra: (datos: unknown) => string = () => ""): Promise<unknown> => {
    const h = herramientas.find((x) => x.name === nombre);
    const i = lineas.push(`— ${nombre}: ${h ? "no respondió a tiempo" : "no está"}`) - 1;
    if (!h) return null;
    const firma = `— ${nombre}(${parametrosConObligatorios(h.inputSchema).join(", ")})`;
    const args = argumentosPara(h.inputSchema, valores, fijar);
    if (!args) {
      lineas[i] = `${firma}: no se llamó, pide un dato que no se sabe llenar`;
      return null;
    }
    const r = await herramientaIcomfly(supabase, tiendaId, nombre, args);
    if ("error" in r) {
      lineas[i] = `${firma} con {${Object.keys(args).join(", ")}}: falló (${sinDatos(r.error).slice(0, 160)})`;
      return null;
    }
    const mas = extra(r.datos);
    lineas[i] = [`${firma} con {${Object.keys(args).join(", ")}}: ${resumenDeLista(r.datos)}`, mas, `campos: ${formaDe(r.datos).join(", ")}`].filter(Boolean).join(`${SALTO}  `);
    return r.datos;
  };
  const codigos = (datos: unknown) => `códigos: ${codigosDe(datos).join(", ") || "ninguno"}`;
  const [etiquetas, recientes] = await Promise.all([
    mirar("listar_etiquetas_chat", {}, [], (d) => {
      const e = etiquetasDeAsesor(d);
      return `${e.total} etiquetas; de asesor: ${e.deAsesor.map((x) => `«${x.nombre}» (id ${x.id ?? "?"}, chats ${x.chats ?? "?"})`).join(", ") || "ninguna"}`;
    }),
    mirar("listar_conversaciones_recientes", { limite: 50 }, ["limite"]),
    // Actividad del equipo (2 ene 2027, solo lectura): cuántas personas salen y qué campos trae cada respuesta (nombres y tipos, nunca nombres de personas ni correos). Va al principio
    // del detalle: lo guardado se corta a los 30.000 caracteres y estas líneas quedaban al final, fuera.
    ...LECTURAS_DEL_EQUIPO.map((nombre) => mirar(nombre, {}, [])),
  ]);
  const asesor = etiquetasDeAsesor(etiquetas).deAsesor.sort((a, b) => (b.chats ?? 0) - (a.chats ?? 0))[0];
  const conversacion = primeraConversacion(recientes) ?? undefined;
  await Promise.all([
    mirar("listar_pedidos_por_etiqueta", { etiqueta: asesor?.nombre ?? "REQUERIMIENTO HUMANO", etiquetaId: asesor?.id ?? undefined, limite: 100, dias: 30 }, ["etiqueta", "etiquetaId", "limite", "dias"]),
    mirar("get_bot_logs", { limite: 200, dias: 7, conversacion }, ["limite", "dias"], codigos),
    mirar("buscar_en_chats", { texto: "asesor", limite: 100, dias: 30 }, ["texto", "limite", "dias"], (d) => `mensajes de la tienda que se repiten: ${mensajesRepetidos(d).join(" · ") || "ninguno"}`),
    mirar("ver_reparto_chats", {}, [], codigos),
    mirar("ver_reparto_de_un_chat", { conversacion }, ["conversacion"], codigos),
    mirar("ver_estado_venta_chat", { conversacion }, ["conversacion"], codigos),
    remitentesDeMensajes(supabase, tiendaId, recientes, lineas),
    flujosDeLosChats(herramientas, mirar, recientes, lineas),
  ]);
  await pedidosYEnvios(herramientas, mirar, lineas);
}

/**
 * Cómo marca iComfly quién escribió cada mensaje (18 dic 2026, pedido de Jhokser: ver en el chat qué asesor escribió directo en iComfly): abre algunos chats recientes y anota los NOMBRES de los
 * campos de los mensajes y los códigos de tipo de remitente (bot, agente…), nunca nombres de personas, teléfonos ni lo que dice un mensaje.
 */
async function remitentesDeMensajes(supabase: SupabaseClient, tiendaId: string, recientes: unknown, lineas: string[]): Promise<void> {
  const ids = conversacionesParaMirar(recientes, 6);
  const i = lineas.push(`— ver_conversacion_whatsapp (quién escribe cada mensaje): ${ids.length ? "no respondió a tiempo" : "sin conversaciones para abrir"}`) - 1;
  if (!ids.length) return;
  const mensajes: unknown[] = [];
  let abiertos = 0;
  await Promise.all(
    ids.map(async (id) => {
      const v = await herramientaIcomfly(supabase, tiendaId, "ver_conversacion_whatsapp", { conversation_id: id, limite: 40 });
      if ("error" in v) return;
      abiertos++;
      const lista = (v.datos as { mensajes?: unknown } | null)?.mensajes;
      if (Array.isArray(lista)) mensajes.push(...lista.slice(0, 80));
    }),
  );
  const juntos = { mensajes };
  lineas[i] = [
    `— ver_conversacion_whatsapp (quién escribe cada mensaje): ${mensajes.length} mensajes de ${abiertos} chats`,
    `  códigos: ${codigosDe(juntos).join(", ") || "ninguno"}`,
    `  quién × tipo: ${cruceRemitenteTipo(mensajes)}`,
    `  campos: ${formaDe(juntos).join(", ")}`,
  ].join(SALTO);
}

/** Funciones de iComfly que hablan de flujos, campañas o automatizaciones (solo se anota su descripción, no se llama ninguna que cambie algo). */
const FUNCIONES_DE_FLUJOS = /flujo|flow|campana|retencion|automatiz|programad/i;

/**
 * ¿Cómo se distingue un mensaje de un flujo de iComfly de uno que una persona escribió en su panel? (18 dic 2026) Anota qué dicen las funciones de flujos y qué devuelve `ver_flujos_chat` de
 * algunos chats (solo lectura): nombres de campos, códigos y nombres de flujo de la tienda, nunca datos de un cliente. De las funciones que cambian algo solo se anota su descripción.
 */
async function flujosDeLosChats(
  herramientas: HerramientaIcomfly[],
  mirar: (nombre: string, valores: Valores, fijar: Dato[], extra?: (datos: unknown) => string) => Promise<unknown>,
  recientes: unknown,
  lineas: string[],
): Promise<void> {
  const delFlujo = herramientas.filter((h) => FUNCIONES_DE_FLUJOS.test(h.name)).slice(0, 18);
  lineas.push(`— funciones de flujos (18 dic 2026): ${delFlujo.length}`);
  for (const h of delFlujo) lineas.push(`  ${h.name}(${parametrosConObligatorios(h.inputSchema).join(", ")}): ${sinDatos(h.description ?? "sin descripción").slice(0, 260)}`);
  const codigos = (datos: unknown) => `códigos: ${codigosDe(datos).join(", ") || "ninguno"}; nombres: ${nombresDeLista(datos, 20).join(" · ") || "ninguno"}`;
  for (const conversacion of conversacionesParaMirar(recientes, 3)) await mirar("ver_flujos_chat", { conversacion }, ["conversacion"], codigos);
  // La forma de la lista de flujos y de un flujo (solo nombres de campos) y cuántos textos de flujos se reconocen: con ellos el chat distingue un flujo de una persona.
  const reglas = await mirar("reglas_automatizacion", { limite: 100 }, ["limite"], (d) => `ids de flujos que se reconocen: ${idsDeFlujos(d).length}`);
  const primero = idsDeFlujos(reglas)[0];
  if (primero !== undefined) await mirar("ver_flujo", { flujo: primero }, ["flujo"], (d) => `textos de mensajes que se reconocen: ${textosDeFlujo(d).length}`);
}

/** Funciones de pedidos y envíos que se leen en la prueba (solo lecturas; nada de cambiar, crear, despachar ni cancelar). */
const DESCRIPCIONES_DE_PEDIDOS = [
  "cambiar_estado_pedido",
  "cambiar_estado_entrega",
  "asignar_guia_pedido",
  "despachar_pedido",
  "cancelar_envio_automatico",
  "despachar_ya_envio_automatico",
  "ver_cola_envio_automatico",
  "stats_envio_automatico",
  "guia_del_paso",
  "pedidos_en_logistica",
  "pedidos_por_estado",
  "pedidos_sin_tracking",
  "transportadoras_activas",
  "listar_estados_pedido",
  "detalle_pedido",
  "tasa_entrega",
  "actividad_hoy",
  "desempeno_transportadora",
] as const;

/**
 * Costa Rica despacha por Drop y Drop está conectado a iComfly (16 dic 2026): ¿iComfly deja leer cómo va cada pedido en Drop (estado, guía, entregado, acreditado)
 * y cancelar o cambiar un pedido allá? Lee con las funciones de lectura (estados, transportadoras, la cola de envío automático, los pedidos recientes y el detalle de
 * uno) y anota **solo** nombres de campos, valores de estado y nombres de configuración, nunca datos de clientes; de las funciones que cambian algo (cambiar estado, despachar,
 * cancelar el envío) **no se llama ninguna**: solo se anota su descripción y sus parámetros.
 */
async function pedidosYEnvios(
  herramientas: HerramientaIcomfly[],
  mirar: (nombre: string, valores: Valores, fijar: Dato[], extra?: (datos: unknown) => string) => Promise<unknown>,
  lineas: string[],
): Promise<void> {
  lineas.push("— pedidos y envíos (16 dic 2026)");
  for (const nombre of DESCRIPCIONES_DE_PEDIDOS) {
    const h = herramientas.find((x) => x.name === nombre);
    lineas.push(h ? `  ${nombre}(${parametrosConObligatorios(h.inputSchema).join(", ")}): ${sinDatos(h.description ?? "sin descripción").slice(0, 320)}` : `  ${nombre}: no está`);
  }
  const estados = (d: unknown) => `valores de estado: ${valoresDeEstado(d).join(" · ") || "ninguno"}`;
  const [, , , recientes] = await Promise.all([
    mirar("listar_estados_pedido", {}, [], (d) => `estados: ${nombresDeLista(d).join(", ") || "ninguno"}`),
    mirar("transportadoras_activas", {}, [], (d) => `transportadoras: ${nombresDeLista(d).join(", ") || "ninguna"}`),
    mirar("ver_cola_envio_automatico", { limite: 10 }, ["limite"], estados),
    mirar("listar_pedidos_recientes", { limite: 20 }, ["limite"], estados),
  ]);
  // Un pedido entregado (si hay) y uno en camino: su detalle trae la línea de tiempo de estados (cuándo se confirmó, salió y se entregó).
  const [entregados, enCamino] = await Promise.all([
    mirar("listar_pedidos_recientes", { limite: 3, estado: "Entregado" }, ["limite", "estado"], estados),
    Promise.resolve(recientes),
  ]);
  const pedido = primerPedido(entregados) ?? primerPedido(enCamino) ?? undefined;
  await Promise.all([
    mirar("detalle_pedido", { pedido }, ["pedido"], estados),
    mirar("actividad_hoy", {}, [], estados),
    mirar("desempeno_transportadora", { limite: 10 }, ["limite"], estados),
    mirar("pedidos_por_estado", { limite: 20 }, ["limite"], estados),
    mirar("pedidos_en_logistica", { limite: 20 }, ["limite"], estados),
    mirar("stats_envio_automatico", {}, [], estados),
  ]);
}

/** Desconecta: borra los tokens (la dirección del conector queda). */
export async function desconectarIcomfly(supabase: SupabaseClient, tiendaId: string): Promise<{ error?: string }> {
  sesiones.delete(tiendaId);
  const { error } = await supabase
    .from("tienda_icomfly")
    .update({ access_cifrado: null, refresh_cifrado: null, expira_en: null, conectado_en: null, ultima_prueba: null, actualizado_en: new Date().toISOString() })
    .eq("tienda_id", tiendaId);
  return error ? { error: "No se pudo desconectar." } : {};
}
