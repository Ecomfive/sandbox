// Cuándo una entrega pasa sola a «Pagado» (1 dic 2026, regla de Jhokser). Entregado y pagado son cosas distintas: marcar «Entregado» no cobra nada (en iComfly se apagó «Marcar como pagado al entregar») y
// «Pagado» en Shopify **no se puede quitar**, así que va al final y solo con prueba del pago:
//
//   · Servientrega (interior): la guía en «Entrega App» (no entrega nada sin que se pague).
//   · Monday (ciudad), según cómo pagó: en efectivo, el repartidor anotó «Efectivo» y el monto; por Yappy, transferencia o tarjeta, además la foto del comprobante.
//
// Pago por adelantado, cambios, retiros o un monto menor que el pedido los decide Finanzas («Acreditado y pagado»). Lo que pasa a pagado lleva «no acreditado» hasta que Finanzas confirme el dinero.
// Lógica pura, con prueba.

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

/** Por qué la entrega de un pedido ya se puede marcar como pagada; null si todavía no. Con guía de Servientrega, Monday no cuenta. */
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

/** El mensaje «Entregado a destino» de la tienda, ya lleno: la plantilla aprobada que pregunta si el producto llegó bien. Null si no la tiene o cambió. */
export function mensajeEntregado(
  plantillas: readonly { nombre: string; idioma: string; cuerpo: string; variables: number[] }[],
  cliente: string | null,
  lineas: readonly { producto: string | null; es_servicio: boolean | null }[],
): { nombre: string; idioma: string; cuerpo: string; valores: string[] } | null {
  const p = plantillas.find((x) => /te lleg[oó] bien el producto/i.test(x.cuerpo) && x.variables.length === 2);
  if (!p) return null;
  const nombre = (cliente ?? "").trim().split(/\s+/)[0] || "buen día";
  const productos = lineas.filter((l) => !l.es_servicio && l.producto).map((l) => String(l.producto).split("|")[0].trim()).filter(Boolean);
  // WhatsApp no admite saltos de línea ni valores muy largos en una variable.
  const pedido = ([...new Set(productos)].join(" y ") || "tu compra").replace(/\s+/g, " ").slice(0, 160);
  return { nombre: p.nombre, idioma: p.idioma, cuerpo: p.cuerpo, valores: [nombre.slice(0, 60), pedido] };
}
