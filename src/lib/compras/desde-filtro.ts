/**
 * Filtro de productos › «Pasar a Compras»: lo que la compra nueva deja elegido a partir de la fila de Filtro (el producto,
 * la cantidad y el costo unitario si ya se cotizaron). Lógica pura, sin base.
 */
export interface SugeridoCompra {
  skuId: string;
  /** 0 = sin cantidad todavía (el campo queda vacío para escribirla). */
  cantidad: number;
  /** Costo unitario en USD; null si no se cotizó. */
  costo?: number | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function sugeridoDesdeFiltro(fila: { sku_maestro_id: string | null; qty_producto: number | string | null; precio_unitario: number | string | null }): SugeridoCompra | null {
  if (!fila.sku_maestro_id || !UUID.test(fila.sku_maestro_id)) return null;
  const qty = Number(fila.qty_producto);
  const cantidad = Number.isInteger(qty) && qty > 0 && qty < 1e7 ? qty : 0;
  const precio = fila.precio_unitario === null || fila.precio_unitario === "" ? NaN : Number(fila.precio_unitario);
  return { skuId: fila.sku_maestro_id, cantidad, costo: Number.isFinite(precio) && precio > 0 ? precio : null };
}

/** La compra lleva el producto de Filtro si tiene una línea con él o con una de sus variantes. */
export function compraLlevaProducto(skuFiltro: string, variantes: string[], skusCompra: (string | null)[]): boolean {
  const validos = new Set([skuFiltro, ...variantes]);
  return skusCompra.some((s) => s !== null && validos.has(s));
}
