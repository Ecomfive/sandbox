// Pedidos Dropi › Pedidos: la lista «Por revisar» de la izquierda (21 dic 2026, pedido de María José): todas las alertas, con su número, las
// mismas que el Seguimiento de guías (mismo nombre, mismo criterio, misma función de la base) más «Producto sin costo». Sin React.

import { ALERTAS, type CodigoAlerta, type GuiaConAlerta, type InfoAlerta } from "./seguimiento-guias";

export interface ItemRevision {
  /** El código de una alerta del Seguimiento, o «sin_costo». */
  id: CodigoAlerta | "sin_costo";
  titulo: string;
  ayuda: string;
  cantidad: number;
  gravedad: InfoAlerta["gravedad"];
  /** «sin_costo» no filtra la tabla: lleva a Costos del mes (el costo se mira por producto, no por orden). */
  hrefPropio?: string;
}

/** El orden en que pidió María José verlas; las que no nombró van detrás. */
const ORDEN: CodigoAlerta[] = ["pagada_sin_entregar", "sin_pago", "pago_distinto", "pagada_y_cobrada", "cobro_sin_pago", "sin_guia", "devolucion_por_confirmar", "devolucion_sin_llegada"];

/** Todas las alertas (aunque tengan 0), con su cantidad, y al final «Producto sin costo» si se puede calcular (unidades sin costo del mes). */
export function itemsDeRevision(porAlerta: Partial<Record<CodigoAlerta, number>>, unidadesSinCosto: number | null, hrefCostos: string): ItemRevision[] {
  const lista: ItemRevision[] = [...ALERTAS]
    .sort((a, b) => ORDEN.indexOf(a.codigo) - ORDEN.indexOf(b.codigo))
    .map((a) => ({ id: a.codigo, titulo: a.titulo, ayuda: a.ayuda, cantidad: porAlerta[a.codigo] ?? 0, gravedad: a.gravedad }));
  if (unidadesSinCosto !== null) {
    lista.push({
      id: "sin_costo",
      titulo: "Producto sin costo",
      ayuda: "Unidades entregadas del período cuyo producto no tiene un costo de compra. Se corrigen en Costos del mes.",
      cantidad: unidadesSinCosto,
      gravedad: "warning",
      hrefPropio: hrefCostos,
    });
  }
  return lista;
}

/** La alerta de cada orden (referencia → código), para el punto de la tabla y el filtro. */
export function alertaPorReferencia(guias: Pick<GuiaConAlerta, "referencia" | "alerta">[]): Map<string, CodigoAlerta> {
  return new Map(guias.map((g) => [g.referencia, g.alerta]));
}

/** Las referencias en alerta de un código, opcionalmente solo las de ciertos estados. */
export function referenciasDeAlerta(guias: Pick<GuiaConAlerta, "referencia" | "alerta" | "estado">[], codigo: CodigoAlerta, estados: string[]): string[] {
  return guias.filter((g) => g.alerta === codigo && (estados.length === 0 || estados.includes(g.estado))).map((g) => g.referencia);
}
