// La prueba del pago que trae una entrega (1 dic 2026, regla de Jhokser). Entregado y pagado son cosas distintas, y con esta prueba el pedido queda con
// un **pago previo solo en el sistema**: en Shopify no cambia hasta que Finanzas confirma el dinero.
//
//   · Servientrega (interior): la guía en «Entrega App» (no entrega nada sin que se pague).
//   · Monday (ciudad), según cómo pagó: en efectivo, el repartidor anotó «Efectivo» y el monto; por Yappy, transferencia o tarjeta, además la foto del comprobante.
//
// Pago por adelantado, cambios, retiros o un monto menor que el pedido no dan prueba: los revisa Finanzas. Lógica pura, con prueba.

import { formaDePago } from "@/lib/monday/columnas";

export interface FilaPago {
  estado_grupo: string;
  forma_pago: string | null;
  monto_cobrado: number | string | null;
  comprobantes: string[] | null;
}

export interface GuiaPago {
  guia: string;
  estado: string | null;
  estado_grupo: string;
}

/** Cuánto puede faltar en lo cobrado (centavos de vuelto). */
const TOLERANCIA = 0.5;

const NOMBRE_FORMA = { yappy: "Yappy", transferencia: "transferencia", tarjeta: "tarjeta" } as const;

/** La prueba del pago que trae la entrega (pago previo, por confirmar); null si no la hay. Con guía de Servientrega, Monday no cuenta. */
export function pagoDeEntrega(total: number, filas: readonly FilaPago[], guias: readonly GuiaPago[]): string | null {
  if (guias.length) {
    const g = guias.find((x) => x.estado_grupo === "entregado" && /^\s*entrega\s+app\b/i.test(x.estado ?? ""));
    return g ? `Servientrega: «Entrega App» (guía ${g.guia})` : null;
  }
  for (const f of filas) {
    if (f.estado_grupo !== "entregado") continue;
    const forma = formaDePago(f.forma_pago);
    const monto = Number(f.monto_cobrado ?? 0);
    if (monto > 0 && total > 0 && monto < total - TOLERANCIA) continue;
    if (forma === "efectivo" && monto > 0) return `Monday: el repartidor anotó efectivo ($${monto.toFixed(2)})`;
    if ((forma === "yappy" || forma === "transferencia" || forma === "tarjeta") && (f.comprobantes?.length ?? 0) > 0) return `Monday: pago por ${NOMBRE_FORMA[forma]} con comprobante`;
  }
  return null;
}

/** Cuántas horas sin cambios en Monday hacen falta para dar por entregado un pedido que ya está pagado. */
export const HORAS_ENTREGA_PREPAGADA = 4;

/**
 * Un pedido **con el pago confirmado** y entregado en ciudad: el pago no sirve de prueba de la entrega, así que se espera unas horas a que Monday siga
 * diciendo «Entregado» antes de marcarlo en Shopify (y de que iComfly le escriba al cliente), por si fue un error que se corrige (1 dic 2026, pedido de
 * Jhokser). Servientrega no espera: su estado es de fiar.
 */
export function entregaPrepagadaEnEspera(
  estadoPago: string | null,
  filas: readonly { estado_grupo: string; forma_pago: string | null; actualizado_monday: string | null }[],
  conGuiaEntregada: boolean,
  ahora: number,
): boolean {
  if (conGuiaEntregada) return false;
  const entregadas = filas.filter((f) => f.estado_grupo === "entregado");
  const prepagado = /^paid$/i.test(estadoPago ?? "") || entregadas.some((f) => /previo\s*pago|adelantad/i.test(f.forma_pago ?? ""));
  if (!prepagado) return false;
  const ultimo = Math.max(...entregadas.map((f) => Date.parse(f.actualizado_monday ?? "")).filter((x) => Number.isFinite(x)));
  return Number.isFinite(ultimo) && ahora - ultimo < HORAS_ENTREGA_PREPAGADA * 3_600_000;
}
