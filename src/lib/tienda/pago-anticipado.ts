// Pagado anticipado (26 dic 2026, pedido de María José): el cliente pagó por Yappy o transferencia antes de recibir. La asesora sube el comprobante y lo marca en la ficha;
// en Shopify solo queda «no acreditado» (el «Pagado» lo pone quien concilia, con el dinero en el banco). Desde ese momento el pedido **no se cobra al entregar**: la guía sale
// PAGADO, el repartidor ve «No cobrar» y la guía por WhatsApp no pide plata. Aquí está la regla, en un solo lugar; pura, con prueba.

/** ¿El pedido ya está pagado y no se cobra al entregar? Alcanza con el comprobante; si un día se decide esperar a que Conciliación vea el dinero, se cambia aquí. */
export function noSeCobra(o: { estado_pago?: unknown; pago_anticipado_en?: unknown } | null | undefined): boolean {
  return !!o?.pago_anticipado_en || /^paid$/i.test(String(o?.estado_pago ?? ""));
}

export interface PedidoParaMarcar {
  pago_anticipado_en: string | null;
  acreditado_en: string | null;
  cierre_mes: string | null;
  cod_cobrado: number | string | null;
  estado_entrega: string | null;
}

/** Por qué no se puede marcar «Pagado anticipado»; null si se puede. */
export function bloqueoAlMarcar(o: PedidoParaMarcar, acreditado: boolean, comprobantes: number): string | null {
  if (o.pago_anticipado_en) return "El pedido ya está marcado como pagado anticipado.";
  if (o.estado_entrega === "cancelada") return "El pedido está anulado.";
  if (acreditado || o.acreditado_en || o.cierre_mes) return "El pago ya está acreditado.";
  if (Number(o.cod_cobrado ?? 0) > 0) return `El repartidor ya anotó que cobró $${Number(o.cod_cobrado).toFixed(2)} en este pedido: revísalo con Despacho.`;
  if (!comprobantes) return "Sube primero el comprobante.";
  return null;
}

/** Por qué no se puede quitar la marca; null si se puede. */
export function bloqueoAlQuitar(o: PedidoParaMarcar, acreditado: boolean, estadoPago: string | null): string | null {
  if (!o.pago_anticipado_en) return "El pedido no está marcado como pagado anticipado.";
  if (acreditado || o.acreditado_en || o.cierre_mes) return "El pago ya está acreditado.";
  // Los que se marcaron cuando el botón pasaba el pedido a «Pagado» en Shopify: eso no se deshace, y sin «no acreditado» quedaría como si el dinero ya estuviera en el banco.
  if (/^paid$/i.test(estadoPago ?? "")) return "El pedido ya está «Pagado» en Shopify, y eso no se puede deshacer: lo revisa Finanzas.";
  return null;
}

/** Lo que vuelve a cobrar el repartidor al quitar la marca: el total de un pedido contra entrega que sigue vivo; si no, nada. */
export function codAlQuitar(o: { metodo_pago: string | null; total: number | string | null; estado_entrega: string | null }): number | null {
  const total = Number(o.total ?? 0);
  return o.metodo_pago === "efectivo" && total > 0 && o.estado_entrega !== "cancelada" && o.estado_entrega !== "devuelta" ? Math.round(total * 100) / 100 : null;
}

/** Una fila de Envíos Delivery: «todo» = no se cobra nada; «parte» = lleva varios pedidos y solo alguno está pagado. */
export type Prepago = "todo" | "parte" | null;

const VIAJES_APARTE = ["CAMBIO", "RETIRO", "COMPLEMENTO"];

/**
 * Qué tan pagada está una fila, según los pedidos que lleva. Un cambio, un retiro o un complemento es otro viaje (lo que se cobra ahí no es el pedido) y lo que el
 * repartidor ya cobró se respeta.
 */
export function prepagoDeFila(f: { estado: string | null; formaPago: string | null; cobrado: number | null }, pedidos: readonly string[], prepagados: ReadonlySet<string>): Prepago {
  const forma = (f.formaPago ?? "").trim().toUpperCase();
  if (VIAJES_APARTE.includes(forma) || (f.cobrado ?? 0) > 0) return null;
  if (f.estado === "ENTREGADO" && forma && forma !== "PREVIO PAGO") return null;
  const pagados = pedidos.filter((id) => prepagados.has(id)).length;
  return !pagados ? null : pagados === pedidos.length ? "todo" : "parte";
}
