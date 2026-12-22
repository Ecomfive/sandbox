/**
 * El enlace de un aviso de SKU de Shopify (22 dic 2026, pedido de Jhokser: el aviso solo llevaba a Productos de Shopify y había que buscar a mano
 * cuál era el producto): lleva la tienda, los productos que hay que mirar (`abrir`, los ids de `tienda_variantes`) y, si entre ellos hay un aviso en
 * rojo, `ver=revisar` para que la pantalla corra «Revisar» sola y se vea qué le pasa.
 */
export const MAX_RESALTADOS = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Los ids de variante de un parámetro `abrir`: solo los que tienen forma de id, sin repetir y hasta `MAX_RESALTADOS`. */
export function idsDeEnlace(valor: string | string[] | undefined): string[] {
  const texto = Array.isArray(valor) ? valor.join(",") : (valor ?? "");
  return [...new Set(texto.split(",").map((s) => s.trim()).filter((s) => UUID.test(s)))].slice(0, MAX_RESALTADOS);
}

/** Adónde lleva el aviso: a la tienda y, si hay productos concretos, a esos productos resaltados. */
export function enlaceDeAviso(tiendaId: string, ids: readonly string[], conAviso: boolean): string {
  const limpios = idsDeEnlace(ids.join(","));
  const base = `/tienda-tiendas/productos?tienda=${tiendaId}`;
  if (!limpios.length) return base;
  return `${base}&abrir=${limpios.join(",")}${conAviso ? "&ver=revisar" : ""}`;
}
