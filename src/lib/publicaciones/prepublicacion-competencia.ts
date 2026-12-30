// Prepublicación › la competencia de cada producto en la plataforma: quién vende el mismo, a qué precio y con cuánto stock. Compara muchos productos nuestros con todo el catálogo leído
// de una vez (hasta 5 000 filas en México), así que primero busca candidatos por palabras y solo a esos les aplica la comparación fina de Análisis de competencia. Sin base ni React.

import { certezaIgual } from "@/lib/competencia/certeza";
import { precioEquivalente } from "@/lib/competencia/analisis";
import { claveDesdeNombre } from "@/lib/competencia/clave-automatica";
import { coincideFichas, fichas, leerClaves } from "@/lib/competencia/donde-se-vende";

export interface ProductoCatalogo {
  id: string;
  proveedor: string;
  nombre: string;
  foto: string | null;
  huella: string | null;
  precio: number | null;
  stock: number | null;
  url: string | null;
}

export interface Competidor extends Omit<ProductoCatalogo, "huella"> {
  /** Es el mismo producto (por nombre, por foto o porque alguien lo confirmó); si no, solo se parece. */
  mismo: boolean;
  /** Su precio llevado a nuestro tamaño (60 cápsulas frente a 120), y la nota que lo explica. */
  equivalente: number | null;
  nota: string | null;
}

export interface CatalogoIndexado {
  productos: { p: ProductoCatalogo; palabras: Set<string> }[];
  porPalabra: Map<string, number[]>;
  porHuella: Map<string, number[]>;
}

export function indexarCatalogo(productos: readonly ProductoCatalogo[]): CatalogoIndexado {
  const porPalabra = new Map<string, number[]>();
  const porHuella = new Map<string, number[]>();
  const sumar = (m: Map<string, number[]>, k: string, i: number) => {
    const l = m.get(k);
    if (l) l.push(i);
    else m.set(k, [i]);
  };
  const lista = productos.map((p, i) => {
    const palabras = new Set(fichas(p.nombre));
    for (const w of palabras) sumar(porPalabra, w, i);
    if (p.huella) sumar(porHuella, p.huella, i);
    return { p, palabras };
  });
  return { productos: lista, porPalabra, porHuella };
}

export const MAX_COMPETIDORES = 12;

/**
 * Los competidores de un producto nuestro: primero los que son el mismo, del más barato al más caro, y después los parecidos. `veredictos` es lo que alguien ya decidió en Análisis de
 * competencia («Es el mismo» / «No es el mismo») y manda sobre lo que calcula el sistema.
 */
export function competidoresDe(
  nuestro: { nombres: readonly string[]; huella: string | null; palabrasClave: string | null },
  catalogo: CatalogoIndexado,
  veredictos: ReadonlyMap<string, string>,
  moneda: string,
): Competidor[] {
  const nombre = nuestro.nombres[0] ?? "";
  const claves = leerClaves(nuestro.palabrasClave?.trim() || claveDesdeNombre(nombre));
  const indices = new Set<number>(nuestro.huella ? (catalogo.porHuella.get(nuestro.huella) ?? []) : []);
  // Un producto igual lleva todas las palabras del nuestro: basta mirar los que llevan la menos común.
  const menosComun = (palabras: readonly string[]) => palabras.map((w) => catalogo.porPalabra.get(w) ?? []).sort((a, b) => a.length - b.length)[0] ?? [];
  for (const c of claves.claves) for (const i of menosComun(c)) indices.add(i);
  for (const n of nuestro.nombres) for (const i of menosComun(fichas(n).filter((w) => w.length >= 4 && catalogo.porPalabra.has(w)))) indices.add(i);

  const salida: Competidor[] = [];
  for (const i of indices) {
    const { p, palabras } = catalogo.productos[i];
    const veredicto = veredictos.get(p.id);
    const exacto = nuestro.nombres.some((n) => certezaIgual({ nombre: n, huella: nuestro.huella }, { nombre: p.nombre, huella: p.huella }, "nombre") === "exacto");
    const mismo = veredicto === "mismo" || (exacto && veredicto !== "distinto" && veredicto !== "parecido");
    if (veredicto === "distinto" || (!mismo && !coincideFichas(palabras, claves))) continue;
    const eq = precioEquivalente(nombre, p, moneda);
    const { huella: _h, ...resto } = p;
    void _h;
    salida.push({ ...resto, mismo, equivalente: eq.precio, nota: eq.nota });
  }
  const orden = (c: Competidor) => (c.equivalente === null ? Number.POSITIVE_INFINITY : c.equivalente);
  return salida.sort((a, b) => Number(b.mismo) - Number(a.mismo) || Number(sinStock(a)) - Number(sinStock(b)) || orden(a) - orden(b)).slice(0, MAX_COMPETIDORES);
}

const sinStock = (c: Competidor) => c.stock !== null && c.stock <= 0;

/** El competidor contra el que se fija el precio: el más barato que vende el mismo producto y tiene stock. */
export function competidorMasBarato(lista: readonly Competidor[]): Competidor | null {
  return lista.filter((c) => c.mismo && !sinStock(c) && c.equivalente !== null && c.equivalente > 0).reduce<Competidor | null>((m, c) => (m === null || c.equivalente! < m.equivalente! ? c : m), null);
}
