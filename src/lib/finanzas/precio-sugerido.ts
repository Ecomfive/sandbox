// Precio Kenku de una compra nueva (26 dic 2026, regla de María José): se sugiere al aprobar el costo y se puede cambiar antes de guardarlo.
//  · Si el producto ya tenía precio cuando llegó la compra: costo nuevo + el mismo margen en dólares (precio − costo de la compra anterior).
//  · Si no tenía: por su costo y su tipo. Suplementos +$2.00 (costo menor a $5) o +$1.20 (desde $5); lo demás +$2.00, y la persona lo ajusta.
// Lógica pura, con prueba.

import { precioVigente, type PrecioVigencia } from "./precios-tienda";

export interface PrecioSugerido {
  precio: number;
  /** De dónde sale, para mostrarlo junto al precio. */
  motivo: string;
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const MARGEN_GENERAL = 2;
const MARGEN_MENOR = 1.2;

export interface CompraDePrecio {
  id: string;
  llegada: string | null;
  costo: number;
}

/** La compra del mismo producto que llegó justo antes de esta, con costo. */
export function compraAnterior(compras: readonly CompraDePrecio[], actual: { id: string; llegada: string | null }): CompraDePrecio | null {
  if (!actual.llegada) return null;
  return (
    compras
      .filter((c) => c.id !== actual.id && c.costo > 0 && c.llegada !== null && c.llegada < actual.llegada!)
      .sort((a, b) => b.llegada!.localeCompare(a.llegada!))[0] ?? null
  );
}

/**
 * El precio que se propone. Null si no hay con qué: sin costo, o si la compra llegó antes del primer precio cargado (ese periodo quedó sin precio a
 * propósito y no se le inventa uno).
 */
export function sugerirPrecio(d: { costo: number; llegada: string; historial: PrecioVigencia[]; anterior: CompraDePrecio | null; suplemento: boolean }): PrecioSugerido | null {
  if (!(d.costo > 0)) return null;
  const exacto = d.historial.find((p) => p.desde === d.llegada);
  if (exacto?.precio) return { precio: exacto.precio, motivo: "el que ya tiene desde esa fecha" };
  const actual = precioVigente(d.historial, d.llegada);
  if (actual && d.anterior) {
    const margen = r2(actual - d.anterior.costo);
    // Con un margen de cero o negativo, repetirlo sería vender a pérdida: se usa la regla por tipo.
    if (margen > 0) return { precio: r2(d.costo + margen), motivo: `margen de la compra anterior: $${margen.toFixed(2)}` };
  }
  if (!actual && d.historial.length) return null;
  const margen = d.suplemento && d.costo >= 5 ? MARGEN_MENOR : MARGEN_GENERAL;
  return { precio: r2(d.costo + margen), motivo: `${d.suplemento ? "suplemento" : "regla general"}: costo + $${margen.toFixed(2)}` };
}
