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
  /** La vía de envío de Compras (`VIAS_ENVIO`); null si no se eligió. */
  via?: string | null;
}

/** El producto unido a una fila de Filtro (`skus_maestros(...)`): Supabase lo da como objeto o como lista de uno. */
export function productoDeFiltro<P extends { nombre: string }>(fila: { skus_maestros?: unknown }): P | null {
  const p = Array.isArray(fila.skus_maestros) ? fila.skus_maestros[0] : fila.skus_maestros;
  return (p as P | null | undefined) ?? null;
}

/** Cómo se llama una fila de Filtro: el nombre de su producto; el texto que se escribió antes, solo si no tiene producto. */
export const nombreDeFiltro = (fila: { nombre: unknown; skus_maestros?: unknown }): string => productoDeFiltro(fila)?.nombre || String(fila.nombre ?? "");

/** Una compra sin nombre propio: vacía, con su código o con el texto por defecto. A esa se le pone el nombre del producto. */
export const compraSinTitulo = (c: { nombre: string | null; codigo: string | null }): boolean => !c.nombre || c.nombre === c.codigo || c.nombre === "Orden de compra";

/** El «Tipo de Envío» de Filtro con la clave que usa Compras para la vía de envío. */
const VIA_DE_ENVIO: Record<string, string> = { aereo: "aire", maritimo: "mar" };
export const viaDesdeFiltro = (tipoEnvio: string | null | undefined): string | null => VIA_DE_ENVIO[tipoEnvio ?? ""] ?? null;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function sugeridoDesdeFiltro(fila: { sku_maestro_id: string | null; qty_producto: number | string | null; precio_unitario: number | string | null; tipo_envio?: string | null }): SugeridoCompra | null {
  if (!fila.sku_maestro_id || !UUID.test(fila.sku_maestro_id)) return null;
  const qty = Number(fila.qty_producto);
  const cantidad = Number.isInteger(qty) && qty > 0 && qty < 1e7 ? qty : 0;
  const precio = fila.precio_unitario === null || fila.precio_unitario === "" ? NaN : Number(fila.precio_unitario);
  return { skuId: fila.sku_maestro_id, cantidad, costo: Number.isFinite(precio) && precio > 0 ? precio : null, via: viaDesdeFiltro(fila.tipo_envio) };
}

/** La compra lleva el producto de Filtro si tiene una línea con él o con una de sus variantes. */
export function compraLlevaProducto(skuFiltro: string, variantes: string[], skusCompra: (string | null)[]): boolean {
  const validos = new Set([skuFiltro, ...variantes]);
  return skusCompra.some((s) => s !== null && validos.has(s));
}

/** Las etapas de una compra ya aprobada: desde «04 - En Producción» en adelante. Antes de eso solo se está cotizando. */
export const ETAPAS_COMPRA_APROBADA = ["produccion", "tracking", "llegada_puerto_lote_1", "llegada_puerto_lote_2", "llegada_puerto_lote_3", "en_bodega", "completado"];

/** El «Estado del Registro» de la fila de Filtro según la etapa de su compra (22 dic 2026): Aprobado solo cuando la compra se aprobó. */
export const estadoFiltroSegunEtapa = (etapa: string | null | undefined): "aprobado" | "enviado_cotizacion" =>
  ETAPAS_COMPRA_APROBADA.includes(etapa ?? "") ? "aprobado" : "enviado_cotizacion";

/** Lo que hace falta saber de una fila de Filtro para decidir si pasa a Compras en lote. */
export interface FilaParaPasar {
  id: string;
  nombre: string;
  estadoRegistro: string;
  skuId: string | null;
  cantidad: number | string | null;
  compraCodigo: string | null;
  tieneCompra: boolean;
  /** El producto vinculado; null si no existe. */
  producto: { codigo: string; clase: string; tipo: string | null; conVariantes: boolean } | null;
  /** El código de una compra sin cerrar que ya lleva este producto en el mismo país. */
  compraAbierta: string | null;
}

/** Una fila revisada: `motivo` null = pasa; `activar` = está en Test y pasa a Activo al comprarlo. */
export interface FilaRevisada {
  id: string;
  nombre: string;
  motivo: string | null;
  activar: boolean;
}

/** Qué filas pasan a Compras en lote y por qué no pasan las demás. Lógica pura. */
export function revisarFilasParaPasar(filas: FilaParaPasar[]): FilaRevisada[] {
  const vistos = new Set<string>();
  return filas.map((f) => {
    const motivo = motivoNoPasa(f, vistos);
    if (!motivo && f.skuId) vistos.add(f.skuId);
    return { id: f.id, nombre: f.nombre, motivo, activar: !motivo && f.producto?.clase === "test" };
  });
}

function motivoNoPasa(f: FilaParaPasar, vistos: Set<string>): string | null {
  if (f.tieneCompra) return `Ya pasó a Compras${f.compraCodigo ? ` (${f.compraCodigo})` : ""}`;
  if (f.estadoRegistro === "aprobado" || f.estadoRegistro === "descartado") return `Está ${f.estadoRegistro === "aprobado" ? "Aprobado" : "Descartado"} en Filtro`;
  if (!f.skuId) return "No tiene producto vinculado";
  if (!f.producto) return "Su producto ya no existe";
  const qty = Number(f.cantidad);
  if (!Number.isInteger(qty) || qty <= 0) return "No tiene cantidad (QTY Producto)";
  if (f.producto.tipo === "combo") return `${f.producto.codigo} es un compuesto: se compran sus componentes`;
  if (f.producto.conVariantes) return `${f.producto.codigo} tiene variantes: pásalo desde su ficha y elige la variante`;
  if (f.producto.clase === "inactivo" || f.producto.clase === "descontinuado") return `${f.producto.codigo} está ${f.producto.clase === "inactivo" ? "Inactivo" : "Descontinuado"}`;
  if (f.compraAbierta) return `${f.producto.codigo} ya está en una compra abierta (${f.compraAbierta})`;
  if (vistos.has(f.skuId)) return `${f.producto.codigo} está repetido en la selección`;
  return null;
}
