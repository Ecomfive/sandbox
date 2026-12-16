// «Republicar en Pack x2» (16 dic 2026, pedido del equipo): de una publicación de un producto suelto se crea en Dropi una publicación nueva del pack de dos
// unidades. El sistema calcula los valores: el costo de mercancía es el del producto suelto por 2, el fulfillment es UNO solo (el pedido sale en una guía) y el
// precio de venta es el del suelto por 2 menos ese fulfillment (se le descuenta el que se ahorra). El ID del producto suelto no se toca: sigue activo y con su stock.
// Importa con rutas relativas porque lo usan el servidor, el favorito (en JavaScript simple, por `datos` del cambio) y la prueba.

import { detectarPack } from "./vincular";

/** Unidades del pack. */
export const UNIDADES_PACK = 2;
/** Lo que admite Dropi en el nombre del producto (el mismo de `dropi-guardado.ts`). */
const MAX_NOMBRE = 40;
/** Unidades temporales con que nace el ID del pack (Dropi no deja publicar con 0): se sacan enseguida, igual que en «Republicar (B280)». */
export const UNIDADES_TEMPORALES_PACK = 100;

const r2 = (n: number) => Math.round(n * 100) / 100;

export interface ValoresPack {
  /** (precio suelto × 2) − fulfillment. */
  precio: number;
  /** costo suelto × 2. */
  costo: number;
  /** Uno solo: el del producto suelto. */
  fulfillment: number;
}

/**
 * Los valores del pack x2 a partir de los del producto suelto. null si falta alguno de los tres (el costo, el fulfillment o el precio) o si el precio que queda
 * no es mayor que cero.
 */
export function valoresPackX2(suelto: { precio: number | null; costo: number | null; fulfillment: number | null }): ValoresPack | null {
  const { precio, costo, fulfillment } = suelto;
  if (precio === null || costo === null || fulfillment === null) return null;
  if (![precio, costo, fulfillment].every((n) => Number.isFinite(n) && n >= 0)) return null;
  const valores = { precio: r2(precio * UNIDADES_PACK - fulfillment), costo: r2(costo * UNIDADES_PACK), fulfillment: r2(fulfillment) };
  return valores.precio > 0 ? valores : null;
}

/** El nombre del pack en Dropi: «Pack x2 » + el del producto, sin pasar de 40 caracteres (se corta en una palabra entera). */
export function nombrePackX2(nombre: string): string {
  const prefijo = `Pack x${UNIDADES_PACK} `;
  const base = nombre.replace(/\s+/g, " ").trim();
  if ((prefijo + base).length <= MAX_NOMBRE) return prefijo + base;
  const sitio = MAX_NOMBRE - prefijo.length;
  const corte = base.slice(0, sitio + 1);
  const hastaPalabra = corte.includes(" ") && base[sitio] !== " " ? corte.slice(0, corte.lastIndexOf(" ")) : base.slice(0, sitio);
  return prefijo + (hastaPalabra.trim() || base.slice(0, sitio).trim());
}

/** Si el nombre ya es de un pack o combo: a esos no se les ofrece otro pack x2. */
export const yaEsPack = (nombre: string) => {
  const p = detectarPack(nombre);
  return p.combo || p.unidades !== null;
};

/** El SKU que se escribe en «Nombre de la guía de envío» del pack: el del compuesto si existe y, si no, el que le correspondería (`PACK/` + el del suelto). null si no cabe en 40. */
export function guiaDelPack(codigoSuelto: string | null, codigoPack: string | null): string | null {
  const g = (codigoPack ?? (codigoSuelto ? `PACK/${codigoSuelto}` : "")).trim();
  return g && g.length <= MAX_NOMBRE ? g : null;
}

/** Lo que viaja en `datos` de un cambio «republicar» de pack x2. */
export interface DatosPackX2 {
  pack: typeof UNIDADES_PACK;
  /** El nombre del producto nuevo en Dropi. */
  nombre: string;
  /** El nombre de la guía de envío (null = se deja el del suelto). */
  nombreGuia: string | null;
  /** Lo que se guarda en la publicación nueva del sistema. */
  costo: number;
  fulfillment: number;
  /** El compuesto x2 de Producto al que queda vinculada la publicación nueva, si existe. */
  comboId: string | null;
  /** Unidades temporales con que nace. */
  temporal: number;
}

/** `datos` de un cambio «republicar» de pack x2, revisado; null si no es uno. */
export function normalizarDatosPackX2(v: unknown): DatosPackX2 | null {
  const d = typeof v === "object" && v !== null ? (v as Record<string, unknown>) : null;
  if (!d || d.pack !== UNIDADES_PACK) return null;
  const nombre = typeof d.nombre === "string" ? d.nombre.trim() : "";
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x >= 0 && x < 1e9 ? r2(x) : null);
  const costo = num(d.costo);
  const fulfillment = num(d.fulfillment);
  if (!nombre || nombre.length > MAX_NOMBRE || costo === null || fulfillment === null) return null;
  const guia = typeof d.nombreGuia === "string" && d.nombreGuia.trim() && d.nombreGuia.trim().length <= MAX_NOMBRE ? d.nombreGuia.trim() : null;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return {
    pack: UNIDADES_PACK,
    nombre,
    nombreGuia: guia,
    costo,
    fulfillment,
    comboId: typeof d.comboId === "string" && uuid.test(d.comboId) ? d.comboId : null,
    temporal: typeof d.temporal === "number" && Number.isInteger(d.temporal) && d.temporal > 0 && d.temporal <= 1000 ? d.temporal : UNIDADES_TEMPORALES_PACK,
  };
}
