// Productos de Shopify sin SKU: buscar el nuestro por las palabras que casi nadie más tiene y por la medida (31 dic 2026, pedido de Jhokser). Dos productos reales de Kenku no se reconocían:
// «LIVER – Soporte y Limpieza Hepática Natural (70 Cápsulas)» contra «Liver Cleanse & Detox Apoyo Para Desintoxicacion 70Cap» (solo «liver» en común: 1 de 5 palabras) y «Berberina en Gotas GLUCO GONE …
// (60 ml)» contra «Gotas Gluco Gone Clean Nutra Natural 60ml». Además la primera foto de esos productos en Kenku es un banner («banner-CTA_Final», «…problem-solution»), no el envase: la foto
// no sirve. Lo que sí identifica es una palabra RARA en nuestro catálogo («liver», «gluco», «gone») y la medida («70 cápsulas» = «70Cap»). Sin red ni base, con prueba.

import { palabrasClave } from "@/lib/wms/duplicados";

/** Una palabra es rara si aparece en tan pocos productos nuestros como esto (y tiene al menos 4 letras). */
export const PRODUCTOS_CON_PALABRA_RARA = 2;
/** Cuántos candidatos se dan como máximo. */
export const MAX_POR_PALABRAS = 5;

export interface ProductoParaPalabras {
  id: string;
  nombre: string;
  /** Un pack o combo: su SKU lleva sus componentes, no se une por parecido. */
  combo: boolean;
}

export interface Medida {
  familia: string;
  n: number;
}

const FAMILIAS: [RegExp, string][] = [
  [/^(capsulas?|caps?)$/, "cap"],
  [/^(tabletas?|tabs?|comprimidos?)$/, "tab"],
  [/^(gomitas?|gummies)$/, "gom"],
  [/^softgels?$/, "sg"],
  [/^sobres?$/, "sobre"],
  [/^(mililitros?|ml)$/, "ml"],
  [/^(litros?|l)$/, "l"],
  [/^(gramos?|gr|g)$/, "g"],
  [/^kg$/, "kg"],
  [/^oz$/, "oz"],
];

/** Las medidas que dice un nombre: «70 Cápsulas», «70Cap» y «70 caps» son lo mismo; «60 ml» y «60ml» también. «60 gotas» no es una medida. */
export function medidasDe(texto: string): Medida[] {
  const t = texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const salida: Medida[] = [];
  for (const m of t.matchAll(/(\d+(?:[.,]\d+)?)\s*(capsulas?|caps?|tabletas?|tabs?|comprimidos?|gomitas?|gummies|softgels?|sobres?|mililitros?|ml|litros?|gramos?|gr|kg|g|l|oz)(?![a-z])/g)) {
    const familia = FAMILIAS.find(([re]) => re.test(m[2]))?.[1];
    const n = Number(m[1].replace(",", "."));
    if (familia && Number.isFinite(n)) salida.push({ familia, n });
  }
  return salida;
}

export type Compatibilidad = "igual" | "distinta" | "sin_dato";

/** ¿Las medidas de los dos nombres coinciden? «distinta» si dicen la misma cosa con otro número (70 cápsulas contra 30 cápsulas): ese producto no es. */
export function compararMedidas(a: readonly Medida[], b: readonly Medida[]): Compatibilidad {
  const familias = [...new Set(a.map((x) => x.familia))].filter((f) => b.some((y) => y.familia === f));
  if (!familias.length) return "sin_dato";
  if (familias.some((f) => a.some((x) => x.familia === f && b.some((y) => y.familia === f && y.n === x.n)))) return "igual";
  return "distinta";
}

export interface CoincidenciaPorPalabras {
  id: string;
  /** Las palabras raras que el título comparte con ese producto. */
  compartidas: string[];
  medida: Compatibilidad;
  puntos: number;
}

export interface ResultadoPorPalabras {
  /** Los productos que comparten alguna palabra rara y no se contradicen en la medida, los más probables primero. */
  candidatos: CoincidenciaPorPalabras[];
  /** Uno solo, con mucha más evidencia que los demás: se une sin preguntar y queda a la vista para revisarlo. */
  probable: string | null;
}

/**
 * Los candidatos de un título de Shopify. Puntos = 2 por cada palabra rara en común y 2 más si dicen la misma medida. «Probable» = al menos 3 puntos (dos palabras raras, o una y la medida) y 2
 * puntos más que el segundo: si dos productos se parecen igual, no se elige.
 */
export function buscarPorPalabras(titulo: string, catalogo: readonly ProductoParaPalabras[]): ResultadoPorPalabras {
  const simples = catalogo.filter((c) => !c.combo);
  const palabras = simples.map((c) => ({ c, set: new Set(palabrasClave(c.nombre)), medidas: medidasDe(c.nombre) }));
  const frecuencia = new Map<string, number>();
  for (const p of palabras) for (const w of p.set) frecuencia.set(w, (frecuencia.get(w) ?? 0) + 1);
  const raras = palabrasClave(titulo).filter((w) => w.length >= 4 && (frecuencia.get(w) ?? 0) >= 1 && (frecuencia.get(w) ?? 0) <= PRODUCTOS_CON_PALABRA_RARA);
  if (!raras.length) return { candidatos: [], probable: null };
  const medidasTitulo = medidasDe(titulo);
  const candidatos = palabras
    .map(({ c, set, medidas }) => {
      const compartidas = raras.filter((w) => set.has(w));
      const medida = compararMedidas(medidasTitulo, medidas);
      return { id: c.id, compartidas, medida, puntos: compartidas.length * 2 + (medida === "igual" ? 2 : 0) };
    })
    .filter((x) => x.compartidas.length > 0 && x.medida !== "distinta")
    .sort((a, b) => b.puntos - a.puntos)
    .slice(0, MAX_POR_PALABRAS);
  const [primero, segundo] = candidatos;
  const probable = primero && primero.puntos >= 3 && primero.puntos >= (segundo?.puntos ?? 0) + 2 ? primero.id : null;
  return { candidatos, probable };
}
