// «Dónde se vende» de un producto (17 dic 2026, pedido de Hernán): antes de pedir un ganador se mira, país por país y plataforma por
// plataforma, si la competencia ya lo tiene. Aquí va lo que no necesita base ni React: los países, la palabra clave y la propuesta.

export type Plataforma = "dropi" | "effi" | "drop" | "dunamixfy" | "droplatam" | "dropanas";

export const NOMBRE_PLATAFORMA: Record<Plataforma, string> = { dropi: "Dropi", effi: "Effi", drop: "Drop", dunamixfy: "Dunamixfy", droplatam: "Droplatam", dropanas: "Dropanas" };

export const PAISES_VENTA: { codigo: string; nombre: string; moneda: string; plataformas: Plataforma[] }[] = [
  { codigo: "PA", nombre: "Panamá", moneda: "USD", plataformas: ["dropi"] },
  { codigo: "CR", nombre: "Costa Rica", moneda: "CRC", plataformas: ["dropi", "effi", "drop", "dunamixfy"] },
  // Droplatam es Dropi México con otra marca: su catálogo es el mismo que ya se lee.
  { codigo: "MX", nombre: "México", moneda: "MXN", plataformas: ["dropi", "droplatam"] },
  { codigo: "VE", nombre: "Venezuela", moneda: "USD", plataformas: ["dropi", "dropanas"] },
  { codigo: "HN", nombre: "Honduras", moneda: "HNL", plataformas: ["drop"] },
  { codigo: "NI", nombre: "Nicaragua", moneda: "NIO", plataformas: ["drop"] },
];

const singular = (p: string) => (p.length > 5 && /[lrnd]es$/.test(p) ? p.slice(0, -2) : p.length > 3 && p.endsWith("s") ? p.slice(0, -1) : p);

/** Las palabras de un nombre, sin acentos ni plurales. «D3K2» cuenta como «d3» y «k2». */
export function fichas(texto: string): string[] {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .flatMap((f) => (/^([a-z]\d){2}$/.test(f) ? [f.slice(0, 2), f.slice(2)] : [f]))
    .map(singular);
}

const DE_RELLENO = new Set(["de", "del", "la", "el", "y", "con", "para", "en"]);

export interface Claves {
  /** Cada una es un grupo de palabras que tienen que estar todas. */
  claves: string[][];
  /** Palabras que sacan un resultado (se escriben con «-» delante). */
  excluir: string[];
}

/** «maca, maca negra -shampoo»: las claves van separadas por comas y lo que empieza con «-» excluye. */
export function leerClaves(texto: string | null | undefined): Claves {
  const claves: string[][] = [];
  const excluir: string[] = [];
  for (const parte of (texto ?? "").split(/[,\n]+/)) {
    const palabras: string[] = [];
    for (const trozo of parte.split(/\s+/)) {
      if (trozo.startsWith("-")) excluir.push(...fichas(trozo));
      else palabras.push(...fichas(trozo).filter((f) => f.length >= 2 && !DE_RELLENO.has(f)));
    }
    if (palabras.length) claves.push(palabras);
  }
  return { claves: claves.slice(0, 8), excluir: excluir.slice(0, 20) };
}

/** Lo mismo que `coincideClave` con las palabras del nombre ya separadas (para revisar miles de nombres con la misma clave sin separarlas cada vez). */
export function coincideFichas(tiene: ReadonlySet<string>, { claves, excluir }: Claves): boolean {
  if (excluir.some((x) => tiene.has(x))) return false;
  return claves.some((c) => c.every((p) => tiene.has(p)));
}

export function coincideClave(nombre: string, claves: Claves): boolean {
  return coincideFichas(new Set(fichas(nombre)), claves);
}

/**
 * El patrón para pedirle a la base solo los candidatos de una clave: su palabra más larga, con un comodín donde puede haber acento
 * («ceylan» también trae «ceylán»). Solo letras y números, así que no hay nada que escapar. Quien decide es `coincideClave`.
 */
export const patronBusqueda = (clave: string[]): string => `%${[...clave].sort((a, b) => b.length - a.length)[0].replace(/[aeioun]/g, "_")}%`;

export type Propuesta = "pedir_prueba" | "revisar" | "falta_leer";

export const TEXTO_PROPUESTA: Record<Propuesta | "no_pedir", string> = { pedir_prueba: "Pedir prueba", revisar: "Revisar", falta_leer: "Falta leer", no_pedir: "No pedir" };

/** Lo que propone el sistema: sin catálogo leído no opina; si alguien ya vende el mismo, hay que mirarlo; si nadie, se pide una prueba. */
export const proponer = (leido: boolean, mismos: number): Propuesta => (!leido ? "falta_leer" : mismos > 0 ? "revisar" : "pedir_prueba");
