// Gestión de tienda › Logística (12 nov 2026, como la pantalla de Mi Reto Digital, con lo que hay). Solo lectura. De Shopify llega si el pedido se
// despachó («fulfilled»), la zona por la etiqueta (CIUDAD, INTERIOR/SERVIENTREGA) y la nota con la fecha que pidió el cliente; **no** llegan la guía,
// la fecha de envío ni si se entregó o se devolvió (Kenku no los carga en Shopify). Por eso «en ruta» cuenta los días desde el pedido y un pedido
// despachado queda en ruta hasta que se sepa más. Sin base: con prueba.

import type { EstadoPedido } from "./resumen";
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
export function etapaConEntrega(estado: EstadoPedido, entrega: { grupo: string } | null | undefined): EtapaLogistica | null {
  const e = etapaLogistica(estado);
  if (e !== "en_ruta" || !entrega) return e;
  if (entrega.grupo === "entregado") return "entregado";
  if (entrega.grupo === "rechazado" || entrega.grupo === "cancelado") return "devuelto";
  return "en_ruta";
}

/**
 * Si el equipo marcó el pedido como anulado (13 nov 2026, despacho de Kenku): con la etiqueta «ANULADO/VERIFICADO» el pedido **no se prepara** y se
 * procede a cancelar (puede estar mal etiquetado, con la dirección por mejorar, sin stock o reprogramado para una fecha que aún no se puede enviar);
 * «Cancelado» igual. Para Logística no está por preparar ni en ruta. No cambia el estado de la orden: es solo cómo se agrupa en Logística.
 */
export function anuladoPorEtiqueta(etiquetas: string[] | string | null | undefined): boolean {
  const lista = Array.isArray(etiquetas) ? etiquetas : etiquetasDe(etiquetas ?? null);
  return lista.some((e) => /^anulad[oa](\s*\/|\s*$)/i.test(e.trim()) || /^cancelad[oa]$/i.test(e.trim()));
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
