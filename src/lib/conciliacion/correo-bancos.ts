// Los archivos que los bancos mandan por correo (30 dic 2026): qué se busca en Gmail y qué adjuntos se aceptan. Lógica pura, con prueba. Solo entra lo de los remitentes que
// se autorizaron y cuyo dominio comprobó Google; aun así queda «por cargar»: un correo falso no puede poner un depósito en la conciliación sin que lo vea una persona.

import { correoDe, dominioDe, dominioVerificadoDe, type MensajeGmail, type ParteGmail } from "../finanzas/facturas-correo";

export const MAX_ARCHIVO_CORREO = 10 * 1024 * 1024;
export const MAX_REMITENTES = 15;
const EXTENSION = /\.(xlsx|xls|csv|txt)$/i;
/** Un dominio de correo gratuito dejaría entrar a cualquiera: ahí va el correo completo. */
const GRATUITOS = new Set(["gmail.com", "googlemail.com", "hotmail.com", "outlook.com", "live.com", "yahoo.com", "yahoo.es", "icloud.com", "proton.me", "protonmail.com", "aol.com"]);

/** «alertas@banco.com» o «banco.com», en minúscula; null si no sirve. */
export function normalizarRemitente(v: unknown): string | null {
  const t = String(v ?? "").trim().toLowerCase().replace(/^@/, "");
  if (t.length > 120) return null;
  if (/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(t)) return t;
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(t) && !GRATUITOS.has(t) ? t : null;
}

/** La búsqueda: solo de esos remitentes y desde ese día. null sin remitentes: no se busca nada. */
export function consultaBancos(remitentes: readonly string[], desde: string): string | null {
  const de = remitentes.map(normalizarRemitente).filter((r): r is string => !!r);
  if (!de.length || !/^\d{4}-\d{2}-\d{2}$/.test(desde)) return null;
  return `{${de.map((r) => `from:${r}`).join(" ")}} -in:spam -in:trash -from:me after:${desde.replaceAll("-", "/")}`;
}

/** La búsqueda de Gmail es aproximada: se vuelve a comprobar el correo exacto (o el dominio y sus subdominios) y que Google haya verificado el dominio. */
export function remitenteAutorizado(m: MensajeGmail, remitentes: readonly string[]): boolean {
  const de = (m.payload?.headers ?? []).find((h) => (h.name ?? "").toLowerCase() === "from")?.value ?? "";
  const correo = correoDe(de);
  const dominio = dominioDe(de);
  if (!correo || !dominio || dominioVerificadoDe(m.payload) !== dominio) return false;
  return remitentes.some((r) => (r.includes("@") ? correo === r : dominio === r || dominio.endsWith(`.${r}`)));
}

export interface AdjuntoBanco {
  nombre: string;
  attachmentId: string | null;
  data: string | null;
  bytes: number;
}

/** Los Excel y CSV de un mensaje; lo demás (PDF, imágenes) no se puede cargar. */
export function adjuntosDeBanco(m: MensajeGmail): AdjuntoBanco[] {
  const r: AdjuntoBanco[] = [];
  const ver = (p: ParteGmail, nivel: number) => {
    if (nivel > 12) return;
    const nombre = (p.filename ?? "").trim();
    const bytes = Number(p.body?.size ?? 0);
    if (EXTENSION.test(nombre) && (p.body?.attachmentId || p.body?.data) && bytes <= MAX_ARCHIVO_CORREO) r.push({ nombre: nombre.slice(-150), attachmentId: p.body?.attachmentId ?? null, data: p.body?.data ?? null, bytes });
    for (const h of p.parts ?? []) ver(h, nivel + 1);
  };
  if (m.payload) ver(m.payload, 0);
  return r.slice(0, 10);
}

/** ¿El contenido es de una hoja de cálculo? Excel moderno (ZIP), Excel viejo (OLE) o texto; muchos bancos mandan un «.xls» que por dentro es HTML o texto. */
export function pareceHoja(b: Uint8Array): boolean {
  if (!b.length) return false;
  const empieza = (...x: number[]) => x.every((v, i) => b[i] === v);
  if (empieza(0x50, 0x4b, 0x03, 0x04) || empieza(0xd0, 0xcf, 0x11, 0xe0)) return true;
  if (empieza(0xff, 0xfe) || empieza(0xfe, 0xff)) return true;
  return !b.slice(0, 4096).includes(0) && String.fromCharCode(...b.slice(0, 5)) !== "%PDF-";
}

/** Lee los mensajes uno por uno. El que falla no frena a los demás ni se da por leído: se intenta otra vez en la próxima lectura, y el motivo queda a la vista. */
export async function leerCadaMensaje(ids: readonly string[], limite: number, guardar: (id: string) => Promise<number>, ahora: () => number = Date.now): Promise<{ nuevos: number; fallo: string | null }> {
  let nuevos = 0;
  let fallidos = 0;
  let motivo = "";
  for (const id of ids) {
    if (ahora() > limite) break;
    try {
      nuevos += await guardar(id);
    } catch (e) {
      fallidos++;
      motivo ||= e instanceof Error ? e.message : "no se pudo leer";
    }
  }
  return { nuevos, fallo: fallidos ? `${fallidos === 1 ? "Un mensaje no se pudo leer" : `${fallidos} mensajes no se pudieron leer`} y se intenta otra vez en la próxima lectura: ${motivo}`.slice(0, 200) : null };
}
