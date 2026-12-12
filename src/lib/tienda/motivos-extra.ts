// Los motivos de anulación que no son del manual (12 dic 2026, pedido de Jhokser: una asesora puso en Shopify una etiqueta MOT-… nueva y no salía en el sistema,
// porque la lista era fija). Hay dos orígenes, y los dos salen en «Cancelar pedido» bajo «Otros motivos»:
//  - los que alguien crea desde la ficha del pedido (tabla `tienda_motivos_anulacion`);
//  - los que ya están puestos en pedidos de Shopify (cualquier etiqueta «MOT-…» que llegó por el aviso del pedido): salen solos, sin crearlos aquí.
// Shopify no tiene una lista de etiquetas: una etiqueta existe desde que un pedido la lleva. Un motivo creado aquí queda en Shopify al cancelar con él.

import { MOTIVOS_ANULACION, type MotivoAnulacion } from "./gestion-atc";

/** El grupo bajo el que salen, después de las preguntas del manual. */
export const GRUPO_OTROS_MOTIVOS = "Otros motivos";
/** Lo más largo de una etiqueta de motivo (la acción de cancelar la corta ahí). */
export const MAX_ETIQUETA_MOTIVO = 40;
/** Lo más corto del nombre sin el «MOT-» (para que una etiqueta diga algo). */
const MIN_NOMBRE = 3;
/** Cuántos motivos propios se pueden crear (tope contra basura, no un límite del negocio). */
export const MAX_MOTIVOS_PROPIOS = 60;

export interface MotivoExtra {
  etiqueta: string;
  /** Cuándo se usa, en palabras del equipo. */
  cuando: string;
  origen: "sistema" | "shopify";
  /** Quién lo creó (solo los del sistema). */
  por?: string | null;
}

const clave = (t: string) => t.toLocaleLowerCase("es").replace(/\s+/g, " ").trim();

/** «cliente ya compró» → «MOT-CLIENTE-YA-COMPRO»: mayúsculas, sin tildes, guiones y siempre con el «MOT-» (el sistema reconoce el motivo por ese comienzo). */
export function normalizarMotivoNuevo(texto: unknown): { etiqueta: string } | { error: string } {
  if (typeof texto !== "string") return { error: "Escribe el nombre del motivo." };
  let t = texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (t.startsWith("MOT-")) t = t.slice(4);
  if (t.length < MIN_NOMBRE) return { error: `El nombre del motivo necesita al menos ${MIN_NOMBRE} letras (por ejemplo, «cliente ya compró»).` };
  const etiqueta = `MOT-${t}`;
  if (etiqueta.length > MAX_ETIQUETA_MOTIVO) return { error: `Ese nombre es muy largo: la etiqueta puede tener hasta ${MAX_ETIQUETA_MOTIVO} caracteres con el «MOT-» (esta tendría ${etiqueta.length}).` };
  return { etiqueta };
}

/** ¿Es una etiqueta de motivo puesta en Shopify? Empieza por «MOT-», sin comas ni espacios de más, y cabe en la acción de cancelar. */
export function esMotivoDeShopify(etiqueta: string): boolean {
  const e = etiqueta.trim();
  return /^mot-\S(?:[^,]{0,34}\S)?$/i.test(e) && e.length <= MAX_ETIQUETA_MOTIVO;
}

/** Las etiquetas de motivo que aparecen en esos pedidos y no son del manual, una vez cada una (sin repetir por mayúsculas). */
export function detectarMotivos(etiquetasPorPedido: string[][]): string[] {
  const delManual = new Set(MOTIVOS_ANULACION.map((m) => clave(m.etiqueta)));
  const vistas = new Map<string, string>();
  for (const lista of etiquetasPorPedido) {
    for (const bruta of lista) {
      const e = bruta.trim();
      if (!esMotivoDeShopify(e) || delManual.has(clave(e)) || vistas.has(clave(e))) continue;
      vistas.set(clave(e), e);
    }
  }
  return [...vistas.values()].sort((a, b) => a.localeCompare(b, "es"));
}

/** Los creados desde el sistema y los detectados en Shopify, juntos y sin repetir (manda el creado aquí, que trae su descripción). */
export function unirMotivosExtra(guardados: MotivoExtra[], detectados: string[]): MotivoExtra[] {
  const delManual = new Set(MOTIVOS_ANULACION.map((m) => clave(m.etiqueta)));
  const salida: MotivoExtra[] = [];
  const vistos = new Set<string>();
  for (const g of guardados) {
    if (delManual.has(clave(g.etiqueta)) || vistos.has(clave(g.etiqueta))) continue;
    vistos.add(clave(g.etiqueta));
    salida.push(g);
  }
  for (const d of detectados) {
    if (vistos.has(clave(d))) continue;
    vistos.add(clave(d));
    salida.push({ etiqueta: d, cuando: "Etiqueta puesta en Shopify", origen: "shopify" });
  }
  return salida;
}

/** La lista completa que ve quien cancela: los del manual y, después, los extra (bajo «Otros motivos»). */
export function motivosCon(extras: MotivoExtra[]): MotivoAnulacion[] {
  return [
    ...MOTIVOS_ANULACION,
    ...extras.map((x): MotivoAnulacion => ({ etiqueta: x.etiqueta, pregunta: GRUPO_OTROS_MOTIVOS, cuando: x.cuando || (x.origen === "shopify" ? "Etiqueta puesta en Shopify" : "Creado desde el sistema") })),
  ];
}
