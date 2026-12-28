// Anuncios Meta › qué producto de la tienda es el de cada campaña (3 dic 2026, pedido de Jhokser: «SHILAJIT ULTRA» salía sin pedidos teniendo cientos). Las líneas de pedido se juntan por el producto del sistema (aunque la
// tienda lo venda con varios nombres o SKU) y cada campaña busca su grupo por su nombre y por la página a la que manda (`/products/<handle>`). Varias campañas pueden ser del mismo producto. Lógica pura, con prueba.

/** Palabras que no dicen de qué producto es. */
import { productosPorNumero } from "@/lib/tienda/vincular-variante";

const RELLENO = new Set(["de", "del", "la", "el", "los", "las", "para", "con", "y", "en", "e", "a", "por", "x", "pack", "combo", "oferta", "2x1", "meta", "eo", "ra", "prueba", "test", "testing", "retest", "rt", "nuevo", "copia", "copy"]);

const plano = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Las palabras de un nombre. A diferencia de las de la etapa, una letra o un número suelto cuenta («Complejo B» no es cualquier complejo). El correlativo del SKU («0165») no es una palabra. */
export function palabrasDeVenta(texto: string): string[] {
  return [...new Set(plano(texto).split(/[^a-z0-9]+/).filter((p) => p && !RELLENO.has(p) && !/^0\d{3}$/.test(p)))];
}

const igual = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));

export interface SkuSistema {
  id: string;
  nombre: string;
  codigo: string | null;
  numero: number | null;
  /** El producto principal, si es una variante, y el N.º que tuvo antes de llevar el de él (migración 1247). */
  padreId?: string | null;
  numeroPropio?: number | null;
}

/** De quién es cada N.º (el principal, no sus variantes), para `skuDeShopify`. */
export const idPorNumero = (skus: Iterable<SkuSistema>): Map<number, string> => new Map([...productosPorNumero([...skus].map((s) => ({ ...s, padreId: s.padreId ?? null })))].map(([n, s]) => [n, s.id]));

/** El producto del sistema de un SKU de Shopify sin unir: «0165/SHILAJIT/ULTRA/VERDE» es el correlativo 165; si no trae correlativo, el código exacto. */
export function skuDeShopify(sku: string | null | undefined, porNumero: ReadonlyMap<number, string>, porCodigo: ReadonlyMap<string, string>): string | null {
  const t = String(sku ?? "").trim();
  if (!t) return null;
  const m = /^(\d{1,5})\s*\//.exec(t);
  if (m) {
    const id = porNumero.get(Number(m[1]));
    if (id) return id;
  }
  return porCodigo.get(plano(m ? t.slice(m[0].length) : t)) ?? null;
}

export interface LineaDeGrupo {
  producto: string;
  /** El SKU que trae la línea desde Shopify. */
  skuTienda: string | null;
  /** El producto del sistema (ya sin packs: el suelto); null si no se sabe. */
  base: string | null;
}

export interface GrupoDeVenta {
  clave: string;
  /** El nombre de la tienda que más se repite. */
  nombre: string;
  /** Cada nombre (de la tienda y del sistema) con sus palabras. */
  titulos: string[][];
  palabras: string[];
  /** Los nombres pegados («shilajitultra»), para los que la tienda escribe sin espacios. */
  pegado: string;
  lineas: number;
}

/** A qué grupo va cada línea: su producto del sistema; si no tiene, el de otra línea con el mismo nombre; si no, su nombre. */
export function agruparVentas(lineas: readonly LineaDeGrupo[], sistema: ReadonlyMap<string, SkuSistema>): { grupos: GrupoDeVenta[]; claveDe: (l: LineaDeGrupo) => string } {
  const basesPorNombre = new Map<string, Set<string>>();
  for (const l of lineas) if (l.base) basesPorNombre.set(plano(l.producto), (basesPorNombre.get(plano(l.producto)) ?? new Set()).add(l.base));
  const claveDe = (l: LineaDeGrupo) => {
    if (l.base) return l.base;
    const unicas = basesPorNombre.get(plano(l.producto));
    return unicas?.size === 1 ? [...unicas][0] : `n:${plano(l.producto)}`;
  };
  const juntos = new Map<string, { nombres: Map<string, number>; skus: Set<string>; lineas: number }>();
  for (const l of lineas) {
    const k = claveDe(l);
    const g = juntos.get(k) ?? { nombres: new Map<string, number>(), skus: new Set<string>(), lineas: 0 };
    g.nombres.set(l.producto, (g.nombres.get(l.producto) ?? 0) + 1);
    if (l.skuTienda) g.skus.add(l.skuTienda);
    g.lineas++;
    juntos.set(k, g);
  }
  const grupos = [...juntos].map(([clave, g]): GrupoDeVenta => {
    const nombres = [...g.nombres].sort((a, b) => b[1] - a[1]).map(([n]) => n);
    const delSistema = sistema.get(clave);
    const titulos = [...nombres, ...(delSistema ? [delSistema.nombre] : [])].map(palabrasDeVenta).filter((t) => t.length);
    const textos = [...nombres, ...g.skus, ...(delSistema ? [delSistema.nombre, delSistema.codigo ?? ""] : [])];
    return {
      clave,
      nombre: nombres[0] ?? delSistema?.nombre ?? "",
      titulos,
      palabras: [...new Set(textos.flatMap(palabrasDeVenta))],
      pegado: textos.map((t) => plano(t).replace(/[^a-z0-9]+/g, "")).join(" "),
      lineas: g.lineas,
    };
  });
  return { grupos, claveDe };
}

const estaEn = (palabra: string, g: GrupoDeVenta) => g.palabras.some((q) => igual(palabra, q)) || (palabra.length >= 6 && g.pegado.includes(palabra));

/**
 * El grupo de ventas de una campaña, o null. Cuentan, en este orden: cuántas de sus palabras están, cuánto coincide con la página a la que manda (así «SHILAJIT» a `/products/shilajit-ultra` no es el de gomitas), si están en un
 * mismo nombre, el nombre más corto y las que más se vendió. Se pide al menos el 60 % de las palabras (con una de 4 letras o más, o todas si son dos), o que la página coincida casi toda.
 */
export function grupoDeCampana(nombre: string | null | undefined, pagina: string | null | undefined, grupos: readonly GrupoDeVenta[]): GrupoDeVenta | null {
  const buscadas = palabrasDeVenta(nombre ?? "");
  const dePagina = palabrasDeVenta(pagina ?? "");
  if (!buscadas.length && !dePagina.length) return null;
  let mejor: { g: GrupoDeVenta; puntos: number[] } | null = null;
  for (const g of grupos) {
    const aciertos = buscadas.filter((b) => estaEn(b, g));
    const cobertura = buscadas.length ? aciertos.length / buscadas.length : 0;
    const enPagina = dePagina.length ? dePagina.filter((p) => estaEn(p, g)).length / dePagina.length : 0;
    // «JJL BRO» no tiene palabras largas: vale si están todas y son dos o más.
    const porNombre = cobertura >= 0.6 && (aciertos.some((w) => w.length >= 4) || (cobertura === 1 && aciertos.length >= 2));
    const porPagina = dePagina.length >= 2 && enPagina >= 0.75 && dePagina.some((p) => p.length >= 4 && estaEn(p, g));
    if (!porNombre && !porPagina) continue;
    const juntas = g.titulos.filter((t) => aciertos.every((a) => t.some((q) => igual(a, q))));
    const puntos = [porNombre ? cobertura : 0, enPagina, juntas.length ? 1 : 0, -Math.min(...(juntas.length ? juntas : g.titulos).map((t) => t.length), 99), g.lineas];
    const i = mejor ? puntos.findIndex((v, n) => v !== mejor!.puntos[n]) : -1;
    if (!mejor || (i >= 0 && puntos[i] > mejor.puntos[i])) mejor = { g, puntos };
  }
  return mejor?.g ?? null;
}

/** El «handle» de la página de producto de Shopify de un enlace (`/products/shilajit-ultra` → «shilajit ultra»). */
export function paginaDeProducto(url: string | null | undefined): string | null {
  const m = /\/products\/([^/?#]+)/i.exec(String(url ?? ""));
  return m ? m[1].replace(/[-_]+/g, " ") : null;
}
