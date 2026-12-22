// Análisis de competencia con Drop (6 nov 2026): un producto del catálogo de dropshipper de Drop (`app.soydrop.com/dropshipping`) tal como lo manda la pestaña
// (scripts/scraping-proveedores-navegador.js › scrapingCompetenciaDrop). La lectura viene de una página de internet: nada se da por bueno sin revisarlo. El
// catálogo solo dice el nombre del proveedor, así que por él se le reconoce. Sin base ni React, con prueba.

import { fotoDeDrop, leerInventarioDrop, leerPrecioDrop } from "@/lib/publicaciones-drop/lectura";

/** Nuestro proveedor en Drop. */
export const NUESTRO_PROVEEDOR_DROP = /^ecomfive\b/i;

/** Drop guarda las fotos en Google Cloud Storage; lo demás (el dibujo por defecto) no es una foto del producto, y el receptor baja estas fotos para su huella. */
const FOTO_PERMITIDA = /^https:\/\/storage\.googleapis\.com\//;

export interface VistoDrop {
  dropId: string;
  /** El ID público («ID-ONWAG»). */
  codigo: string | null;
  nombre: string;
  proveedorNombre: string;
  esNuestro: boolean;
  /** En la moneda del país (colones, lempiras o córdobas): el precio al dropshipper y el sugerido. */
  precio: number | null;
  precioSugerido: number | null;
  stock: number | null;
  categoria: string | null;
  creadoEnDrop: string | null;
  foto: string | null;
}

const texto = (v: unknown, max = 300): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** Un monto en dólares («$10.75», «US$ 10», «USD 20»): el «C$» de Nicaragua no lo es. */
const enDolares = (t: string): boolean => /(^|[^cC])\$|usd/i.test(t);

/** Un precio en la moneda del país («c5721.45», «L209.00», «C$310.00»): la lectura se hace sin «Ver en USD», y un monto en dólares no se guarda como si fuera de la moneda local. */
const colones = (v: unknown): number | null => (enDolares(texto(v, 40)) ? null : leerPrecioDrop(texto(v, 40)));

/** Los países donde se lee el Catálogo de Drop (Costa Rica desde el 17 dic 2026; Honduras y Nicaragua desde el 22 dic 2026) y cómo se escribe un precio en cada uno. */
export const PAISES_DROP: Record<string, { moneda: string; precio: RegExp }> = {
  // «C$» (Nicaragua) va primero: no son colones.
  NI: { moneda: "NIO", precio: /^\s*C\$\s*\d/i },
  HN: { moneda: "HNL", precio: /^\s*L\s?\d/ },
  CR: { moneda: "CRC", precio: /^\s*[c₡]\s?\d/i },
};

/**
 * El país de una lectura del Catálogo de Drop, por la moneda de sus precios (una cuenta de dropshipper es de un solo país): el que más precios tiene. `null` si no se reconoce
 * ninguno o si dos países empatan: esa lectura no se guarda, para no mezclar países.
 */
export function paisDeLecturaDrop(filas: unknown): string | null {
  if (!Array.isArray(filas)) return null;
  const cuenta = new Map<string, number>();
  for (const o of filas) {
    const t = o && typeof o === "object" ? texto((o as Record<string, unknown>).precio, 40) : "";
    const pais = Object.keys(PAISES_DROP).find((p) => PAISES_DROP[p].precio.test(t));
    if (pais) cuenta.set(pais, (cuenta.get(pais) ?? 0) + 1);
  }
  const orden = [...cuenta].sort((a, b) => b[1] - a[1]);
  return orden.length && (orden.length === 1 || orden[0][1] > orden[1][1]) ? orden[0][0] : null;
}

/** Un número estable para un proveedor de Drop, que no tiene ID en el catálogo: las pestañas de competencia identifican a cada competidor con un número. */
export function idDeProveedorDrop(nombre: string): number {
  let h = 2166136261;
  for (const c of nombre.trim().toLowerCase()) {
    h ^= c.codePointAt(0)!;
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Un producto del catálogo, sin confiar en la forma. `null` si no trae ID, nombre o proveedor. */
export function normalizarCompetenciaDrop(o: unknown): VistoDrop | null {
  if (!o || typeof o !== "object") return null;
  const f = o as Record<string, unknown>;
  const dropId = texto(f.dropId, 24);
  const nombre = texto(f.nombre);
  const proveedorNombre = texto(f.proveedor, 120);
  if (!/^[0-9a-f]{24}$/.test(dropId) || !nombre || !proveedorNombre) return null;
  const codigo = texto(f.codigo, 12);
  const foto = fotoDeDrop(texto(f.foto, 2000));
  const creado = texto(f.creado, 40);
  return {
    dropId,
    codigo: /^ID-[A-Z0-9]{3,9}$/.test(codigo) ? codigo : null,
    nombre,
    proveedorNombre,
    esNuestro: NUESTRO_PROVEEDOR_DROP.test(proveedorNombre),
    precio: colones(f.precio),
    precioSugerido: colones(f.sugerido),
    stock: leerInventarioDrop(texto(f.stock, 40)),
    categoria: texto(f.categoria, 120) || null,
    creadoEnDrop: /^\d{4}-\d{2}-\d{2}T/.test(creado) && !Number.isNaN(Date.parse(creado)) ? creado : null,
    foto: foto && FOTO_PERMITIDA.test(foto) ? foto : null,
  };
}

/** Los productos de una lectura, revisados y sin repetir. */
export function catalogoDrop(filas: unknown): VistoDrop[] {
  if (!Array.isArray(filas)) return [];
  const m = new Map<string, VistoDrop>();
  for (const o of filas) {
    const v = normalizarCompetenciaDrop(o);
    if (v) m.set(v.dropId, v);
  }
  return [...m.values()];
}
