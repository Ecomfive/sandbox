// Los movimientos de inventario que vienen de las tiendas (lo que el WMS descuenta de un pedido de Shopify) y sus reversas no son movimientos internos de la bodega (24 dic 2026, pedido de
// Jhokser): hoy se esconden del historial de la ficha de Inventario. Cuando el WMS se encienda se verán aparte, como «movimientos de tienda», separados de los internos. Sin red, con prueba.

/** El `origen` de los movimientos que hace un pedido de una tienda (reserva, liberación y salida). */
export const ORIGEN_DE_TIENDA = "pedido";

/** Las reversas de esos descuentos se escriben «Reversa Shopify #N» (o «Reversa 2 …»): quedan escondidas con ellos. */
export const PREFIJO_DE_REVERSA = "Reversa";

/** ¿Este movimiento es de una tienda (o la reversa de uno)? */
export function esMovimientoDeTienda(m: { origen: string; referencia: string | null }): boolean {
  return m.origen === ORIGEN_DE_TIENDA || (m.referencia ?? "").startsWith(PREFIJO_DE_REVERSA);
}
