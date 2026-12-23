// Solo se importa desde acciones del servidor: usa las claves OPENAI_API_KEY o ANTHROPIC_API_KEY (nunca NEXT_PUBLIC_).
// Elige con qué IA de texto se trabaja: la que tenga clave (`AI_PROVEEDOR=openai|anthropic` fuerza una si hay las dos).
// El CRM (`uso` «crm»: el motivo de cada chat y «Analizar con IA», 2 nov 2026, pedido de Hernán) prefiere Claude si tiene clave, para
// usar el crédito de Anthropic, y lo demás sigue igual; `AI_PROVEEDOR_CRM=openai|anthropic` lo fuerza.
import { credenciales, type Credenciales } from "@/lib/espacios/credenciales";
import { registrarConsumo, type ContextoConsumo } from "@/lib/ia/consumo";
import { costoTexto } from "@/lib/ia/precios";
import { cuerpoMensaje, extraerMensaje, mensajeErrorClaude, MODELO_CLAUDE, usoDeMensaje } from "./anthropic";
import { openaiConectado, modeloTexto, pedirTexto } from "./openai-api";
import type { EntradaTexto, RespuestaTexto } from "./openai";

export type ProveedorIA = "openai" | "anthropic";

const claudeConectado = (env: Credenciales) => !!env.ANTHROPIC_API_KEY?.trim();

/** Para qué se pide la IA: «crm» prefiere Claude (esfuerzo bajo); «analisis» (la interpretación y el chat de Anuncios Meta) razona con esfuerzo medio; «general», la de siempre. */
export type UsoIA = "general" | "crm" | "analisis";

/** Qué IA de texto se usa, o null si no hay ninguna clave. */
export async function proveedorTexto(uso: UsoIA = "general"): Promise<ProveedorIA | null> {
  const env = await credenciales();
  if (uso === "crm") {
    const forzadoCrm = env.AI_PROVEEDOR_CRM?.trim().toLowerCase();
    if (forzadoCrm === "openai" && openaiConectado(env)) return "openai";
    if (forzadoCrm !== "openai" && claudeConectado(env)) return "anthropic";
  }
  const forzado = env.AI_PROVEEDOR?.trim().toLowerCase();
  if (forzado === "anthropic" && claudeConectado(env)) return "anthropic";
  if (forzado === "openai" && openaiConectado(env)) return "openai";
  if (openaiConectado(env)) return "openai";
  if (claudeConectado(env)) return "anthropic";
  return null;
}

export const NOMBRE_PROVEEDOR: Record<ProveedorIA, string> = { openai: "OpenAI", anthropic: "Claude" };

/** El nombre del modelo de texto en uso (para guardarlo con lo que genera). */
export async function modeloDeTexto(uso: UsoIA = "general"): Promise<string> {
  const p = await proveedorTexto(uso);
  return p === "anthropic" ? process.env.ANTHROPIC_MODEL?.trim() || MODELO_CLAUDE : modeloTexto();
}

async function pedirClaude(entrada: EntradaTexto, buscar: boolean, consumo: ContextoConsumo | undefined, uso: UsoIA): Promise<RespuestaTexto> {
  const clave = (await credenciales()).ANTHROPIC_API_KEY?.trim();
  if (!clave) return { error: "Falta conectar Claude (la clave ANTHROPIC_API_KEY)." };
  const modelo = process.env.ANTHROPIC_MODEL?.trim() || MODELO_CLAUDE;
  const anotar = (uso: { tokensEntrada: number; tokensSalida: number; busquedas: number }, ok: boolean, error?: string) =>
    consumo ? registrarConsumo(consumo, { proveedor: "anthropic", modelo, ...uso, costoUsd: costoTexto(modelo, uso), ok, error }) : Promise.resolve();
  const sinUso = { tokensEntrada: 0, tokensSalida: 0, busquedas: 0 };
  let r: Response;
  try {
    r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": clave, "anthropic-version": "2023-06-01" },
      // El CRM clasifica y resume: con esfuerzo bajo alcanza y gasta menos.
      body: JSON.stringify(cuerpoMensaje(modelo, entrada, buscar, uso === "crm" ? "low" : uso === "analisis" ? "medium" : undefined)),
      signal: AbortSignal.timeout(170_000),
      cache: "no-store",
    });
  } catch (e) {
    const error = (e as Error)?.name === "TimeoutError" ? "Claude tardó demasiado. Vuelve a intentar." : "No se pudo conectar con Claude.";
    await anotar(sinUso, false, error);
    return { error };
  }
  let json: unknown = null;
  try {
    json = await r.json();
  } catch {
    // Sin JSON: se informa por el código.
  }
  if (!r.ok) {
    const error = mensajeErrorClaude(r.status, (json as { error?: { message?: string } } | null)?.error?.message ?? "");
    await anotar(sinUso, false, error);
    return { error };
  }
  const respuesta = extraerMensaje(json);
  await anotar(usoDeMensaje(json), !("error" in respuesta), "error" in respuesta ? respuesta.error : undefined);
  return respuesta;
}

/** Pide un texto a la IA conectada (con búsqueda en internet). Devuelve el texto y las fuentes, o el error en palabras claras. Nunca lanza. */
export async function pedirIA(entrada: EntradaTexto, buscar = true, consumo?: ContextoConsumo, uso: UsoIA = "general"): Promise<RespuestaTexto> {
  const p = await proveedorTexto(uso);
  if (!p) return { error: "Falta conectar una IA de texto (la clave OPENAI_API_KEY o ANTHROPIC_API_KEY en Vercel)." };
  return p === "anthropic" ? pedirClaude(entrada, buscar, consumo, uso) : pedirTexto(entrada, buscar, consumo);
}

/** Las IA de texto que tienen clave (la confirmación con IA usa las dos a la vez y compara). */
export async function proveedoresConectados(): Promise<ProveedorIA[]> {
  const env = await credenciales();
  return [...(openaiConectado(env) ? (["openai"] as const) : []), ...(claudeConectado(env) ? (["anthropic"] as const) : [])];
}

/** Pide un texto a una IA en particular (sin búsqueda en internet). Por defecto Claude con esfuerzo bajo (clasificar y resumir); con `uso` «analisis», esfuerzo medio. Nunca lanza. */
export async function pedirIAEn(proveedor: ProveedorIA, entrada: EntradaTexto, consumo?: ContextoConsumo, uso: UsoIA = "crm"): Promise<RespuestaTexto> {
  return proveedor === "anthropic" ? pedirClaude(entrada, false, consumo, uso) : pedirTexto(entrada, false, consumo);
}
