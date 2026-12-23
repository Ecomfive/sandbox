// Reportería › Pedidos (22 dic 2026): en qué punto del ciclo está cada pedido. El ciclo se cierra cuando el pedido se entregó y el dinero está acreditado,
// cuando volvió y despacho recibió el producto, o cuando se anuló sin haber salido. Sin base ni React, con prueba.

import type { Cobro } from "./cobros";
import type { Salida } from "./salidas";

export const CICLOS = { cerrado: "Ciclo cerrado", falta: "Falta un paso", en_camino: "En camino", revisar: "Por revisar" } as const;
export type GrupoCiclo = keyof typeof CICLOS;
export const esCiclo = (v: unknown): v is GrupoCiclo => typeof v === "string" && Object.hasOwn(CICLOS, v);

/** Días en camino sin ningún movimiento para que alguien lo revise. */
export const DIAS_SIN_MOVIMIENTO = 10;

export interface DatosCiclo {
  estado: string;
  confirmado: boolean;
  cierreMes: string | null;
  /** Despacho recibió lo que volvió (pistoleo, guía de devolución entregada o los asesores lo verificaron). */
  devolucionRecibida: boolean;
  /** Cambios, reembolsos o retiros sin terminar. */
  casosAbiertos: number;
  salidas: readonly Salida[];
  cobro: Cobro;
  /** Lo que cobró el repartidor, si es menos que el pedido. */
  cobradoDeMenos: number | null;
  /** El último movimiento conocido (AAAA-MM-DD). */
  movidoEn: string | null;
}

export interface Ciclo {
  grupo: GrupoCiclo;
  /** Qué falta o qué pasa, en palabras. */
  paso: string;
}

const dias = (desde: string, hoy: string) => Math.round((Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000);

export function cicloDe(d: DatosCiclo, hoy: string): Ciclo {
  const c = (grupo: GrupoCiclo, paso: string): Ciclo => ({ grupo, paso });
  if (d.cierreMes) return c("cerrado", d.cierreMes);
  const ultima = d.salidas.at(-1) ?? null;
  const entregas = d.salidas.filter((s) => s.tipo === "primera" || s.tipo === "reentrega");
  const ultimaEntrega = entregas.at(-1) ?? null;

  if (d.estado === "cancelada" || d.estado === "no_gestionada") {
    if (!d.salidas.length) return c("cerrado", "Anulado antes de salir");
    if (ultimaEntrega?.grupo === "entregado") return c("revisar", "Anulado, pero el reparto lo da por entregado");
    if (ultima?.grupo === "en_ruta" || ultima?.grupo === "novedad") return c("revisar", "Anulado, pero sigue en ruta");
    return d.devolucionRecibida ? c("cerrado", "Anulado y devuelto") : c("falta", "Recibir la devolución");
  }
  if (d.estado === "devuelta") {
    if (ultimaEntrega?.grupo === "entregado") return c("revisar", "Devuelto, pero el reparto lo da por entregado");
    if (d.casosAbiertos) return c("falta", "Cerrar el cambio o reembolso");
    return d.devolucionRecibida ? c("cerrado", "Devuelto") : c("falta", "Recibir la devolución");
  }
  if (d.estado === "entregada") {
    if (ultimaEntrega && ultimaEntrega.grupo !== "entregado" && !entregas.some((s) => s.grupo === "entregado")) return c("revisar", "Entregado, pero el reparto dice otra cosa");
    if (!d.salidas.length && d.cobro.estado !== "acreditado") return c("revisar", "Entregado sin registro de entrega");
    if (d.cobradoDeMenos !== null && d.cobro.estado !== "acreditado") return c("revisar", "El repartidor cobró menos que el pedido");
    if (d.cobro.estado !== "acreditado" && d.cobro.estado !== "no_aplica") return c("falta", "Acreditar el pago");
    if (d.casosAbiertos) return c("falta", "Cerrar el cambio o reembolso");
    return c("cerrado", "Entregado y acreditado");
  }
  if (d.estado === "en_transito" || d.salidas.length) {
    if (ultimaEntrega?.grupo === "entregado") return c("revisar", "El reparto lo da por entregado y el pedido no");
    if (d.movidoEn && dias(d.movidoEn, hoy) >= DIAS_SIN_MOVIMIENTO) return c("revisar", `En camino, ${dias(d.movidoEn, hoy)} días sin moverse`);
    return c("en_camino", ultima?.grupo === "novedad" ? "Con novedad" : ultima?.grupo === "devuelto" ? "Volviendo" : "En ruta");
  }
  return c("falta", d.confirmado ? "Despachar" : "Confirmar");
}
