// Gestión de tienda › Logística (12 nov 2026, como la pantalla de Mi Reto Digital, con lo que hay). Solo lectura. De Shopify llega si el pedido se
// despachó («fulfilled»), la zona por la etiqueta (CIUDAD, INTERIOR/SERVIENTREGA) y la nota con la fecha que pidió el cliente; **no** llegan la guía,
// la fecha de envío ni si se entregó o se devolvió (Kenku no los carga en Shopify). Por eso «en ruta» cuenta los días desde el pedido y un pedido
// despachado queda en ruta hasta que se sepa más. Sin base: con prueba.

import type { EstadoPedido } from "./resumen";
import { esCierreSinEntrega, type EntregaParaClasificar } from "./estado-entrega";
import { etiquetasDe } from "./ordenes-finanzas";
import { diasHasta, type Programado } from "./programado";

/** En qué punto de la logística va un pedido (los cancelados y sin confirmar no son de logística). */
export type EtapaLogistica = "por_preparar" | "en_ruta" | "entregado" | "devuelto";

export function etapaLogistica(estado: EstadoPedido): EtapaLogistica | null {
  if (estado === "confirmado") return "por_preparar";
  if (estado === "en_camino") return "en_ruta";
  if (estado === "entregado") return "entregado";
  if (estado === "devuelto") return "devuelto";
  return null;
}

/**
 * La etapa con lo que dice Monday (las entregas de ciudad): un pedido despachado que Monday marca entregado está entregado; rechazado o
 * cancelado, devuelto. Sin Monday, lo de Shopify.
 */
export function etapaConEntrega(estado: EstadoPedido, entrega: EntregaParaClasificar | null | undefined): EtapaLogistica | null {
  const e = etapaLogistica(estado);
  if (e !== "en_ruta" || !entrega) return e;
  if (entrega.grupo === "entregado") return "entregado";
  // Rechazado o devuelto, también cuando el repartidor dejó el estado en POSPUESTO/FALLIDO pero su comentario dice que el cliente lo rechazó (10 dic 2026): no sigue «en ruta».
  if (entrega.grupo === "rechazado" || entrega.grupo === "cancelado" || esCierreSinEntrega(entrega)) return "devuelto";
  return "en_ruta";
}

/**
 * Si el equipo marcó el pedido como anulado (13 nov 2026, despacho de Kenku): con la etiqueta «ANULADO/VERIFICADO» el pedido **no se prepara** y se
 * procede a cancelar (puede estar mal etiquetado, con la dirección por mejorar, sin stock o reprogramado para una fecha que aún no se puede enviar);
 * «Cancelado» igual. Para Logística no está por preparar ni en ruta. No cambia el estado de la orden: es solo cómo se agrupa en Logística.
 */
export function anuladoPorEtiqueta(etiquetas: string[] | string | null | undefined): boolean {
  const lista = Array.isArray(etiquetas) ? etiquetas : etiquetasDe(etiquetas ?? null);
  return lista.some((e) => /^anulad[oa](?![a-z])/i.test(e.trim()) || /^cancelad[oa]$/i.test(e.trim()));
}

/** Desde cuántos días en ruta (contados desde el pedido) se marca como demorado. */
export const DIAS_DEMORA = 5;

/**
 * La transportista: la guardada en el pedido o la de la etiqueta de zona («INTERIOR/SERVIENTREGA» → Servientrega). Null si la etiqueta solo dice
 * la zona («CIUDAD»).
 */
export function transportistaDe(guardada: string | null | undefined, etiquetas: string[] | string | null | undefined): string | null {
  if (guardada?.trim()) return guardada.trim();
  const lista = Array.isArray(etiquetas) ? etiquetas : etiquetasDe(etiquetas ?? null);
  for (const e of lista) {
    const m = /^(?:ciudad|interior)\s*\/\s*(.+)$/i.exec(e.trim());
    if (m) return m[1].trim().toLowerCase().replace(/(^|\s)\S/g, (x) => x.toUpperCase());
  }
  return null;
}

/**
 * Si un pedido por preparar ya se puede preparar: sin fecha en la nota, o la fecha que pidió el cliente llega pronto (el interior tarda más: se
 * prepara con 2 días de anticipación; la ciudad, con 1).
 */
export function listoParaPreparar(programado: Programado | null | undefined, zona: string | null, hoy: string): boolean {
  if (!programado) return true;
  const margen = zona === "Interior" ? 2 : 1;
  return diasHasta(programado.fecha, hoy) <= margen;
}

/** Los días desde el pedido (AAAA-MM-DD de su día en Panamá) hasta hoy. */
export function diasDesde(dia: string, hoy: string): number {
  return Math.max(0, -diasHasta(dia, hoy));
}

/**
 * Por qué un pedido va a «A verificar» en Logística (13 nov 2026, regla de Hernán: «si en Monday dice algo, lo asignamos; si le falta asignarle, hay que
 * verificar por qué»); null si no hay nada que verificar. Lo que Monday o Servientrega dicen se asigna solo al leerlos; aquí queda lo que no se puede:
 * en camino sin ningún registro, o un pedido cerrado en el sistema que Monday o Servientrega contradicen. Los anulados van aparte.
 */
export function razonAVerificar(p: {
  estado: EstadoPedido;
  etiquetas?: string[] | null;
  entrega?: { grupo: string; estado: string | null; fuente?: "monday" | "siscore" } | null;
}): string | null {
  if (anuladoPorEtiqueta(p.etiquetas ?? null)) return null;
  const e = p.entrega;
  const quien = e?.fuente === "siscore" ? "Servientrega" : "Monday";
  if (p.estado === "en_camino" && !e) return "Sin registro en Monday ni en Servientrega: preguntar al repartidor o buscar la guía";
  if (p.estado === "entregado" && e && (e.grupo === "rechazado" || e.grupo === "cancelado" || e.grupo === "devuelto"))
    return `El sistema lo tiene entregado y ${quien} dice ${e.estado ?? "devuelto"}`;
  if (p.estado === "entregado" && e && quien === "Monday" && e.grupo === "en_ruta") return `El sistema lo tiene entregado y Monday dice ${e.estado ?? "en ruta"}`;
  if (p.estado === "devuelto" && e?.grupo === "entregado") return `El sistema lo tiene devuelto y ${quien} dice ${e.estado ?? "entregado"}`;
  return null;
}

// ── Como la Logística de Mi Reto Digital (1 dic 2026, pedido de Hernán): días sin movimiento, sin transportista y entrega promedio ──

/** Desde cuántos días sin movimiento un pedido en ruta se marca (tarjeta «Sin movimiento 3+ días»). */
export const DIAS_SIN_MOVIMIENTO = 3;

/** El día (AAAA-MM-DD) de una fecha que puede venir como día o como momento (ISO): el momento, en hora de Panamá. */
export const diaDe = (x: string) => (/^\d{4}-\d{2}-\d{2}$/.test(x) ? x : new Date(x).toLocaleDateString("en-CA", { timeZone: "America/Panama" }));

/**
 * Días sin movimiento de un pedido: desde el último movimiento de la guía (Servientrega) o de la fila de Monday; sin registro, desde que salió y, sin
 * eso, desde el pedido. Es lo que dice si un paquete está trabado (los días desde el pedido no lo dicen).
 */
export function diasSinMovimiento(p: { entrega?: { movidoEn?: string | null } | null; despachadoEn?: string | null; creado: string }, hoy: string): number {
  const base = p.entrega?.movidoEn ?? p.despachadoEn ?? p.creado;
  return diasDesde(diaDe(base), hoy);
}

/** En ruta sin transportista: no tiene guía de Servientrega ni fila en Monday (nadie lo registró como llevado). */
export const sinTransportista = (p: { entrega?: unknown }) => !p.entrega;

/**
 * Cuánto tarda en entregarse, en días, de los entregados con fecha de salida y de entrega: el promedio con un decimal y cuántos se contaron
 * (`null` sin ninguno). `zona`: «Ciudad» (Monday) o «Interior» (Servientrega), por la fuente de la entrega.
 */
export function entregaPromedio(
  pedidos: { despachadoEn?: string | null; entrega?: { fuente?: string; grupo: string; fecha: string | null } | null }[],
  zona: "Ciudad" | "Interior",
): { dias: number | null; pedidos: number } {
  const dias: number[] = [];
  for (const p of pedidos) {
    const e = p.entrega;
    if (!e || e.grupo !== "entregado" || !e.fecha || !p.despachadoEn) continue;
    if ((e.fuente === "siscore") !== (zona === "Interior")) continue;
    const d = diasDesde(diaDe(p.despachadoEn), diaDe(e.fecha));
    if (d <= 60) dias.push(d);
  }
  if (!dias.length) return { dias: null, pedidos: 0 };
  return { dias: Math.round((dias.reduce((s, x) => s + x, 0) / dias.length) * 10) / 10, pedidos: dias.length };
}

/** Los estados de la guía (o de Monday) de esos pedidos, con cuántos hay de cada uno, del más común al menos (para el filtro de Logística). */
export function estadosDeGuia(pedidos: { entrega?: { estado: string | null } | null }[]): { estado: string; n: number }[] {
  const c = new Map<string, number>();
  for (const p of pedidos) {
    const e = (p.entrega?.estado ?? "").replace(/\s+/g, " ").trim() || "Sin registro";
    c.set(e, (c.get(e) ?? 0) + 1);
  }
  return [...c].map(([estado, n]) => ({ estado, n })).sort((a, b) => b.n - a.n || a.estado.localeCompare(b.estado, "es"));
}
