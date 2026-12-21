// Salidas por venta del WMS (21 dic 2026): decide, pedido por pedido, qué le toca al inventario. Parte pura (sin base de datos) para poder
// probarla; el que la usa contra la base es `salidas-venta-servidor.ts`.
//
// Reglas:
//  * Un pedido que salió (despachado, entregado o devuelto) y todavía no descontó, se descuenta si salió desde el día de corte de su tienda.
//    El día de salida es el primero que se sepa: despachada_en, entregada_en, fecha_envio o la fecha del pedido.
//  * Si alguna línea no tiene SKU, o su SKU no está vinculado a un producto, el pedido NO se descuenta a medias: queda «con problema» y
//    sale en la lista hasta que se vincule (así el conteo nunca queda inexacto sin que se vea).
//  * Un pedido cancelado que había reservado, libera su reserva.

export const FASES_QUE_SALIERON = ["despachada", "entregada", "devuelta"] as const;

export interface LineaConciliar {
  producto: string | null;
  sku: string | null;
  skuMaestroId: string | null;
  cantidad: number;
}

export interface OrdenConciliar {
  fase: string | null;
  stockReservado: boolean;
  stockDescontado: boolean;
  /** Primer momento conocido de la salida (ISO o AAAA-MM-DD). */
  salidaEn: string | null;
  lineas: LineaConciliar[];
}

export type PlanSalida = { accion: "nada" } | { accion: "despachar" } | { accion: "liberar" } | { accion: "problema"; detalle: string };

const SOLO_DIA = /^\d{4}-\d{2}-\d{2}$/;

/** El día (AAAA-MM-DD) en Panamá de un momento; una fecha sin hora se toma tal cual. */
export function diaPanama(valor: string | null | undefined): string | null {
  if (!valor) return null;
  if (SOLO_DIA.test(valor)) return valor;
  const t = Date.parse(valor);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toLocaleDateString("en-CA", { timeZone: "America/Panama" });
}

/** El primer momento conocido en que el pedido salió. */
export function salidaDe(o: { despachada_en?: string | null; entregada_en?: string | null; fecha_envio?: string | null; fecha?: string | null }): string | null {
  return o.despachada_en || o.entregada_en || o.fecha_envio || o.fecha || null;
}

/** Texto corto de las líneas que impiden descontar; null si todas tienen producto. */
export function problemaDeLineas(lineas: LineaConciliar[]): string | null {
  const sinSku = lineas.filter((l) => !l.sku);
  const sinProducto = lineas.filter((l) => l.sku && !l.skuMaestroId);
  const partes: string[] = [];
  if (sinSku.length) partes.push(`${sinSku.length === 1 ? "1 línea sin SKU" : `${sinSku.length} líneas sin SKU`}: ${sinSku.map((l) => l.producto ?? "sin nombre").slice(0, 2).join(", ")}`);
  if (sinProducto.length) partes.push(`SKU sin producto en el sistema: ${[...new Set(sinProducto.map((l) => l.sku))].slice(0, 3).join(", ")}`);
  return partes.length ? partes.join(" · ") : null;
}

export function planificarOrden(o: OrdenConciliar, desde: string): PlanSalida {
  if (o.fase === "cancelada") return o.stockReservado && !o.stockDescontado ? { accion: "liberar" } : { accion: "nada" };
  if (!o.fase || !(FASES_QUE_SALIERON as readonly string[]).includes(o.fase)) return { accion: "nada" };
  if (o.stockDescontado) return { accion: "nada" };
  const dia = diaPanama(o.salidaEn);
  if (!dia || dia < desde) return { accion: "nada" };
  if (!o.lineas.length) return { accion: "nada" };
  const problema = problemaDeLineas(o.lineas);
  return problema ? { accion: "problema", detalle: problema } : { accion: "despachar" };
}
