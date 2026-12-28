// Gestión de tienda › SKU y código de barras en Shopify (22 dic 2026, pedido de Jhokser): cada variante activa y unida a un producto nuestro debe llevar en
// Shopify nuestro «N.º/CÓDIGO» y nuestro código de barras. Un pack de varias unidades de un mismo producto lleva los del producto individual; un combo de
// productos distintos, los suyos. Lo dudoso no se escribe solo: sale con su motivo para que lo decida una persona. El nombre y la foto de Shopify no se tocan.
// Lógica pura, con prueba; sin base ni red.

import type { PacksDeDos } from "./unidades-pack";
import { productosPorNumero, textosDeSku } from "./vincular-variante";

export interface ProductoNuestro {
  id: string;
  codigo: string;
  numero: number | null;
  barras: string | null;
  /** El producto principal, si es una variante. */
  padreId: string | null;
  /** El N.º que tuvo la variante antes de llevar el de su principal (1247). */
  numeroPropio?: number | null;
}

export interface Componente {
  comboId: string;
  componenteId: string;
  cantidad: number;
}

/** Una variante tal como está ahora en Shopify, con el producto nuestro al que está unida. */
export interface VarianteViva {
  varianteId: number;
  productoId: number;
  nombre: string;
  sku: string | null;
  barras: string | null;
  skuMaestroId: string | null;
  noFisico: boolean;
}

export interface CambioSku {
  varianteId: number;
  productoId: number;
  nombre: string;
  skuAntes: string | null;
  skuDespues: string;
  barrasAntes: string | null;
  /** null = el producto no tiene código de barras aquí: el de Shopify no se toca. */
  barrasDespues: string | null;
  /** Por qué no se escribe solo; null = es seguro. */
  revisar: string | null;
}

const igualar = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

/**
 * El SKU sin «/» ni espacios, para reconocer un SKU que trae los mismos caracteres con la barra en otro lugar (22 dic 2026, pedido de Jhokser: el 7 DAYS salía «00047/DAYS/GOTAS/HONGOS» en
 * Kenku y Oferfy en vez de «0004/7DAYS/GOTAS/HONGOS»: al código, que empieza por «7», se le pegó el N.º y la barra quedó una cifra después). Es el mismo producto mal escrito, no otro.
 */
export const sinBarras = (s: string | null | undefined): string => (s ?? "").replace(/[\/\s]/g, "").toLowerCase();

/**
 * El SKU que le toca en una tienda: el N.º con 4 cifras, «/» y nuestro código. null si al producto le falta alguno.
 * Una variante lleva el N.º de su producto principal y su propio código («0295/FAJA/MOLDEADORA/PANTY/NEGRO/L», no «1491/…»): así cada producto maneja una sola línea de SKU
 * en la tienda y despacho lo arma y lo imprime igual (26 dic 2026, pedido de Jhokser: desde el 22 dic el automático había escrito el N.º de cada variante en la Faja Moldeadora de Kenku).
 */
export function skuDeTienda(p: Pick<ProductoNuestro, "codigo" | "numero">, principal?: Pick<ProductoNuestro, "numero"> | null): string | null {
  const codigo = p.codigo.trim();
  const numero = principal?.numero ?? p.numero;
  return numero === null || !codigo ? null : `${String(numero).padStart(4, "0")}/${codigo}`;
}

/** El producto cuyo SKU va en la tienda: el de un pack de un solo producto es el individual; el de un combo de varios, el propio combo. */
export function productoDeLaTienda(id: string, componentes: ReadonlyMap<string, readonly Componente[]>): string {
  const cs = componentes.get(id);
  return cs?.length === 1 ? cs[0].componenteId : id;
}

/** Los cambios que hacen falta para que las variantes unidas lleven nuestro SKU y nuestro código de barras. */
export function cambiosDeSku(variantes: readonly VarianteViva[], productos: readonly ProductoNuestro[], componentes: readonly Componente[]): CambioSku[] {
  const porId = new Map(productos.map((p) => [p.id, p]));
  const porCodigo = new Map(productos.map((p) => [igualar(p.codigo), p]));
  const porNumero = productosPorNumero(productos);
  const conVariantes = new Set(productos.flatMap((p) => (p.padreId ? [p.padreId] : [])));
  const deCombo = new Map<string, Componente[]>();
  for (const c of componentes) deCombo.set(c.comboId, [...(deCombo.get(c.comboId) ?? []), c]);

  const unidas = variantes.flatMap((v) => {
    if (!v.skuMaestroId || v.noFisico) return [];
    const destino = porId.get(productoDeLaTienda(v.skuMaestroId, deCombo));
    const esperado = destino ? skuDeTienda(destino, destino.padreId ? porId.get(destino.padreId) : null) : null;
    return destino && esperado ? [{ v, destino, esperado }] : [];
  });

  // Cuántas variantes tiene cada producto de Shopify y qué SKU distintos llevan las que van a un mismo producto nuestro.
  const cuantas = new Map<number, number>();
  for (const v of variantes) cuantas.set(v.productoId, (cuantas.get(v.productoId) ?? 0) + 1);
  const skus = new Map<string, Set<string>>();
  for (const { v, destino } of unidas) {
    const k = `${v.productoId}|${destino.id}`;
    if (igualar(v.sku)) skus.set(k, (skus.get(k) ?? new Set()).add(igualar(v.sku)));
  }

  const motivo = (v: VarianteViva, destino: ProductoNuestro, esperado: string): string | null => {
    if (conVariantes.has(destino.id) && (cuantas.get(v.productoId) ?? 0) > 1) return "Este producto tiene variantes aquí: une cada una con la suya.";
    const distintos = skus.get(`${v.productoId}|${destino.id}`);
    if (distintos && distintos.size > 1 && !distintos.has(igualar(esperado))) return "Varias variantes con SKU distinto están unidas al mismo producto.";
    const actual = (v.sku ?? "").trim();
    if (!actual) return null;
    // Los mismos caracteres con la barra mal puesta: es nuestro SKU mal escrito, se corrige sin dudar (aunque el N.º mal leído parezca de otro producto).
    if (sinBarras(actual) === sinBarras(esperado)) return null;
    // Un «+» entre dos nombres («CREMA+GEL») es un combo; delante de una medida («LENTES/SMART/+3.50») no.
    if (/[^/\s]\+/.test(actual) && (deCombo.get(destino.id)?.length ?? 0) < 2) return "Parece un combo de productos distintos.";
    const textos = textosDeSku(actual);
    const esOtro = (p: ProductoNuestro | undefined) => !!p && productoDeLaTienda(p.id, deCombo) !== destino.id && p.id !== destino.padreId;
    const delCodigo = porCodigo.get(igualar(textos[textos.length - 1]));
    if (delCodigo) return esOtro(delCodigo) ? `El SKU actual es de otro producto (#${delCodigo.numero ?? "?"}).` : null;
    // El código ya no existe (se renombró): solo frena si el N.º es de otro producto.
    const n = /^(\d{4,5})\//.exec(actual);
    return n && esOtro(porNumero.get(Number(n[1]))) ? `El N.º del SKU actual es de otro producto (#${Number(n[1])}).` : null;
  };

  return unidas.flatMap(({ v, destino, esperado }) => {
    const barras = destino.barras?.trim() || null;
    const cambiaSku = (v.sku ?? "").trim() !== esperado;
    const cambiaBarras = !!barras && (v.barras ?? "").trim() !== barras;
    if (!cambiaSku && !cambiaBarras) return [];
    return [{ varianteId: v.varianteId, productoId: v.productoId, nombre: v.nombre, skuAntes: v.sku?.trim() || null, skuDespues: esperado, barrasAntes: v.barras?.trim() || null, barrasDespues: barras, revisar: motivo(v, destino, esperado) }];
  });
}

/**
 * A qué producto va una línea de pedido por su SKU cuando ese SKU está en variantes unidas a productos distintos (un pack y el individual comparten SKU):
 * el del nombre de la publicación si es uno solo y, si no, el individual. undefined = no se sabe.
 */
export function destinoDeSku(ids: ReadonlySet<string>, delNombre: ReadonlySet<string> | undefined, packs: PacksDeDos): string | undefined {
  if (ids.size === 1) return [...ids][0];
  if (delNombre?.size === 1 && ids.has([...delNombre][0])) return [...delNombre][0];
  const bases = new Set([...ids].map((id) => packs.baseDe.get(id) ?? id));
  return bases.size === 1 ? [...bases][0] : undefined;
}
