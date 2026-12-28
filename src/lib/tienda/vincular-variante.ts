// Gestión de tienda › Productos de Shopify (3 nov 2026): el producto nuestro de cada variante de Shopify. Con nuestro SKU («N.º/CÓDIGO», el código o el N.º) se une solo
// (30 nov 2026); lo demás se sugiere con las mismas reglas que Gestión de IDs Dropi (`sugerirSku` de publicaciones/vincular.ts: nombre igual, parecido por nombre
// o foto, y un pack va a su compuesto) y lo confirma una persona. Sin base ni React.

import { sugerirSku, type ContextoVincular, type Sugerencia } from "@/lib/publicaciones/vincular";

const sinBarras = (s: string) => s.replace(/[\/\s]/g, "").toLowerCase();

export interface VarianteShopify {
  productoTitulo: string;
  /** El nombre de la variante en Shopify («M / Negro»); «Default Title» cuando el producto no tiene variantes. */
  varianteTitulo: string | null;
  sku: string | null;
  huella: string | null;
}

/** Shopify llama «Default Title» a la única variante de un producto sin opciones: no es parte del nombre. */
export function tituloVariante(t: string | null | undefined): string | null {
  const v = (t ?? "").trim();
  return v && v.toLowerCase() !== "default title" ? v : null;
}

/** El nombre completo de la variante, como se ve en la lista («Faja reductora · M / Negro»). */
export function nombreVariante(v: Pick<VarianteShopify, "productoTitulo" | "varianteTitulo">): string {
  const t = tituloVariante(v.varianteTitulo);
  return t ? `${v.productoTitulo} · ${t}` : v.productoTitulo;
}

/**
 * Los textos del SKU de Shopify que cuentan para la coincidencia exacta: el SKU tal cual y, si viene como «N.º/CÓDIGO» (12 nov 2026: así está en Kenku,
 * «0007/ACEITE/BATANA/ROMERO»), también el código solo, que es el nuestro.
 */
export function textosDeSku(sku: string | null | undefined): string[] {
  const s = (sku ?? "").trim();
  if (!s) return [];
  const m = /^\d{1,5}\/(.+)$/.exec(s);
  return m ? [s, m[1].trim()] : [s];
}

export interface ProductoConSku {
  id: string;
  codigo: string;
  /** El N.º correlativo del producto. */
  numero: number | null;
  /** El producto principal, si es una variante. */
  padreId: string | null;
  /** El N.º que tuvo la variante antes de llevar el de su principal (migración 1247): los SKU viejos («1491/…») todavía lo traen. */
  numeroPropio?: number | null;
}

const igualar = (s: string) => s.trim().toLowerCase();

/**
 * De quién es cada N.º: del producto principal, que lo comparte con sus variantes (28 dic 2026); el que tuvo antes una variante sigue llevando a ella.
 */
export function productosPorNumero<T extends { numero: number | null; padreId: string | null; numeroPropio?: number | null }>(productos: readonly T[]): Map<number, T> {
  const mapa = new Map<number, T>();
  for (const p of productos) if (p.numeroPropio !== null && p.numeroPropio !== undefined) mapa.set(Number(p.numeroPropio), p);
  // Primero las variantes y después los principales, para que un N.º compartido quede en el principal.
  for (const p of [...productos].sort((a, b) => Number(!a.padreId) - Number(!b.padreId))) {
    if (p.numero === null || (p.padreId && p.numeroPropio !== null && p.numeroPropio !== undefined)) continue;
    mapa.set(Number(p.numero), p);
  }
  return mapa;
}

/**
 * El producto nuestro de un SKU de Shopify (30 nov 2026, pedido de Jhokser: en las tiendas es «N.º correlativo/SKU», como «0636/CORTADORA/PASTO»). En orden:
 *   · el texto entero o lo que va tras el N.º es exactamente nuestro SKU. Si el N.º es de otro producto no se adivina, salvo que sea el principal de esa variante;
 *   · el SKU no existe (se renombró en el sistema) pero el N.º, escrito con sus 4 cifras, es de un producto sin variantes: vale el N.º.
 * null = no se sabe.
 */
export function buscadorPorSku(productos: readonly ProductoConSku[]): (sku: string | null | undefined) => string | null {
  const porCodigo = new Map(productos.map((p) => [igualar(p.codigo), p]));
  const porNumero = productosPorNumero(productos);
  const conVariantes = new Set(productos.flatMap((p) => (p.padreId ? [p.padreId] : [])));
  // «N.º/CÓDIGO» sin barras: un SKU con la barra mal puesta («00047/DAYS/GOTAS/HONGOS» por «0004/7DAYS/GOTAS/HONGOS») sigue siendo de ese producto, no del N.º 47. Si dos productos dan lo mismo, no se adivina.
  const porPlano = new Map<string, ProductoConSku | null>();
  for (const p of productos) {
    if (!p.codigo.trim()) continue;
    for (const n of new Set([p.numero, p.numeroPropio ?? null])) {
      if (n === null) continue;
      const k = sinBarras(`${String(n).padStart(4, "0")}${p.codigo}`);
      porPlano.set(k, porPlano.has(k) ? null : p);
    }
  }
  return (sku) => {
    const s = (sku ?? "").trim();
    if (!s) return null;
    const entero = porCodigo.get(igualar(s));
    if (entero) return entero.id;
    const plano = porPlano.get(sinBarras(s));
    if (plano) return plano.id;
    const m = /^(\d{1,5})\/(.+)$/.exec(s);
    if (!m) return null;
    const delCodigo = porCodigo.get(igualar(m[2]));
    const delNumero = porNumero.get(Number(m[1]));
    if (delCodigo) return !delNumero || delNumero.id === delCodigo.id || delNumero.id === delCodigo.padreId ? delCodigo.id : null;
    // Solo con las 4 cifras de nuestro correlativo: un «2/…» de otro origen no es nuestro producto 2.
    return delNumero && m[1].length >= 4 && !conVariantes.has(delNumero.id) ? delNumero.id : null;
  };
}

export interface VarianteParaUnir {
  id: string;
  sku: string | null;
  skuMaestroId: string | null;
  /** Alguien ya decidió sobre ella (la desunió o la marcó «no sale de bodega»): no se toca. */
  decidida: boolean;
}

/**
 * Las variantes que se pueden unir solas: sin unir, sin una decisión de una persona y con un SKU que dice cuál es el producto. Si otra variante de la tienda con el mismo
 * SKU está unida a un producto distinto (un 2x1 unido a su pack), tampoco: lo decide una persona.
 */
export function unionesPorSku(variantes: readonly VarianteParaUnir[], buscar: (sku: string | null) => string | null): { id: string; skuId: string }[] {
  const unidas = new Map<string, Set<string>>();
  for (const v of variantes) if (v.sku && v.skuMaestroId) unidas.set(igualar(v.sku), (unidas.get(igualar(v.sku)) ?? new Set()).add(v.skuMaestroId));
  return variantes.flatMap((v) => {
    if (v.skuMaestroId || v.decidida || !v.sku) return [];
    const skuId = buscar(v.sku);
    if (!skuId) return [];
    const otras = unidas.get(igualar(v.sku));
    return otras && [...otras].some((x) => x !== skuId) ? [] : [{ id: v.id, skuId }];
  });
}

/**
 * ¿Es un servicio y no un producto de bodega (envío prioritario, garantía extendida)? (16 dic 2026: «CR000-ENVIO-PRIORITARIO» de Nuvo Costa Rica quedaba «sin vincular» para siempre.) Solo se
 * reconoce por palabras muy claras en el SKU o al comienzo del título; todo lo demás lo decide una persona.
 */
export function esVarianteDeServicio(sku: string | null | undefined, titulo: string | null | undefined): boolean {
  const limpio = (t: string | null | undefined) => (t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  const s = limpio(sku);
  if (s && /(^|[^A-Z])(ENVIO|GARANTIA)([^A-Z]|$)/.test(s)) return true;
  return /^\s*(ENVIO|GARANTIA)\b/.test(limpio(titulo));
}

/** La sugerencia para una variante: primero con el nombre completo (producto y variante) y, si no da nada, con el del producto solo. */
export function sugerirParaVariante(v: VarianteShopify, ctx: ContextoVincular): Sugerencia {
  const textos = textosDeSku(v.sku);
  const completa = sugerirSku({ nombre: nombreVariante(v).replace(" · ", " "), huella: v.huella, textosDropi: textos }, ctx);
  if (completa.tipo !== "ninguno" || !tituloVariante(v.varianteTitulo)) return completa;
  return sugerirSku({ nombre: v.productoTitulo, huella: v.huella, textosDropi: textos }, ctx);
}
