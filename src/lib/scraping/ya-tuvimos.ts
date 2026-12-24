// «¿Ya lo tuvimos?» (24 dic 2026, Hernán: «si el producto ya se trajo y se vendió y no tiene stock, aun así debes marcarlo como comprado»).
// Los candidatos de Tu Winner y de la competencia salían como «No lo tenemos» aunque ya los vendimos, porque el nombre no era casi igual:
// «BERBERINE» y nuestra «Berberina 27 en 1», «CANDIDA CLEASE 160 CAPSULAS» y «Candida Cleanse», «True Fem Balance Mujer 60 cap» y «True fem
// balance Super Human 60c». Aquí se compara lo que identifica al producto (marca e ingrediente), con el mismo ingrediente en español e inglés
// y sin contar la presentación ni para qué sirve.
//
// Es más suelto que `yaVisto` a propósito y SOLO decide si algo es candidato nuevo. No usarlo para vincular una publicación, ponerle la foto a
// una compra ni comparar precios: ahí tiene que ser el mismo producto (`yaVisto`, `todasLasCoincidencias`).

import { palabrasClave } from "@/lib/wms/duplicados";
import { esSuplemento } from "@/lib/testing/suplementos";
import { parecidos, yaVisto, type Coincidencia, type IndiceReferencias, type TipoReferencia } from "./cruces";

/** El mismo ingrediente o la misma palabra escrita de otra forma (español, inglés y errores vistos en los catálogos). */
const IGUALES: [RegExp, string][] = [
  [/^berberin/, "berberina"],
  [/^creatin/, "creatina"],
  [/^(col+agen|collag)/, "colageno"],
  [/^(bio)?peptid/, "peptido"],
  [/^magnes/, "magnesio"],
  [/^(clorofil|chloroph)/, "clorofila"],
  [/^(uric)/, "urico"],
  [/^acid/, "acido"],
  [/^(linfatic|lymphatic)/, "linfatico"],
  [/^(drenaj|drenal|drain)/, "drenaje"],
  [/^probiotic/, "probiotico"],
  [/^vitamin/, "vitamina"],
  [/^(curcum|turmeric)/, "curcuma"],
  [/^(testoster)/, "testosterona"],
  [/^(ashwagand)/, "ashwagandha"],
  [/^(nat+okin)/, "nattokinasa"],
  [/^(ast[an]*xant)/, "astaxantina"],
  [/^(luteina?)$/, "luteina"],
  [/^(resveratrol)/, "resveratrol"],
  [/^(melatonin)/, "melatonina"],
  [/^(biotin)/, "biotina"],
  [/^(moring)/, "moringa"],
  [/^(shilaj)/, "shilajit"],
  [/^(cleans|cleas|clens)/, "cleanse"],
  [/^(ethiop|etiop)/, "etiope"],
  [/^(parche|patch)/, "parche"],
  [/^(hongo|fung|antifung)/, "hongo"],
  [/^(una|unas|nail|nails)$/, "una"],
  [/^(black|negr[oa]s?)$/, "negro"],
  [/^(seeds?|semillas?)$/, "semilla"],
  [/^(milk|cardo)$/, "cardo"],
  [/^(thistle|mariano)$/, "mariano"],
  [/^(gafas?|lentes?)$/, "lente"],
  [/^(oil|aceites?)$/, "aceite"],
  [/^(oidos?|ear)$/, "oido"],
];

/** Lo que no dice qué producto es: la presentación, para quién y para qué sirve. */
const NO_IDENTIFICA = new Set(
  (
    "suplemento suplementos supplement capsulas capsula capsules caps cap cp softgel softgels sg gomitas gomita gummies gomas pastillas tabletas tabs sobres polvo powder gotas gotero liquida liquido liquid " +
    "natural naturales original viral premium advanced avanzada avanzado formula pro plus max super ultra nuevo nueva oferta combo pack paq kit obsequio gratis regalo privado priv " +
    "mujer mujeres women womens dama hombre hombres men mens human adultos " +
    "estuche caja elimina eliminador eliminar mal olor tratamiento acne alivio dolor salud apoyo soporte support cuidado bajar peso puro pura pure benevolente"
  ).split(" "),
);

function canon(p: string): string {
  for (const [re, a] of IGUALES) if (re.test(p)) return a;
  return p.length > 5 && p.endsWith("s") ? p.slice(0, -1) : p;
}

/** Una sola de estas en común no dice nada: necesitan otra palabra al lado. */
const SOLA_NO_BASTA = new Set("acido vitamina parche cleanse drenaje linfatico aceite negro semilla cardo hongo una lente oido esencial peptido".split(" "));
const CANTIDAD = /^(x\d+\w*|mg|gr|ml|und?|pzs?|piezas)$/;
/** Se vende en cápsulas o parecido, aunque el nombre diga «oil» («Ethiopian Black Seed Oil 60 Softgels»). */
const SE_TOMA = /softgel|c[aá]psul|\bcaps?\b|\d(sg|c|cap)\b|gummies|gomitas/i;

/** Las palabras que identifican al producto (marca e ingrediente), ya igualadas. */
export function nucleo(nombre: string): string[] {
  return [...new Set(palabrasClave(nombre).filter((p) => !NO_IDENTIFICA.has(p) && !CANTIDAD.test(p)).map(canon))];
}

/** Una letra de más, de menos o cambiada, en palabras de 6 letras o más que empiezan igual. */
function casiIgual(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const [ra, rb] = [a.slice(i), b.slice(i)];
  return ra.slice(1) === rb.slice(1) || ra.slice(1) === rb || ra === rb.slice(1);
}

/** Un ingrediente solo ya dice qué es («CLOROFILA BENEVOLENTE»), aunque el nombre no diga que es un suplemento. */
const INGREDIENTES = new Set(
  "berberina creatina colageno magnesio clorofila probiotico curcuma testosterona ashwagandha nattokinasa astaxantina luteina resveratrol melatonina biotina moringa shilajit etiope inositol glucosamina maca turkesterone mariano".split(" "),
);

/** Lo comprado se nombra antes que lo demás; un test, al final. */
const PREFERENCIA: Record<TipoReferencia, number> = { compra: 0.15, publicacion: 0.12, producto: 0.08, test: 0 };

export interface IndiceNucleos {
  nucleos: string[][];
  porPalabra: Map<string, number[]>;
  /** Las palabras nuestras que valen por una del candidato (con la tolerancia de una letra), ya buscadas. */
  iguales: Map<string, string[]>;
}
/** Se arma una vez por índice y va dentro de él (no en la memoria del servidor): cada índice es de quien lo cargó. */
function indiceDe(indice: IndiceReferencias): IndiceNucleos {
  if (indice.nucleos) return indice.nucleos;
  const nucleos = indice.refs.map((r) => nucleo(r.nombre));
  const porPalabra = new Map<string, number[]>();
  nucleos.forEach((b, i) => b.forEach((p) => (porPalabra.get(p) ?? porPalabra.set(p, []).get(p)!).push(i)));
  const nuevo = { nucleos, porPalabra, iguales: new Map<string, string[]>() };
  indice.nucleos = nuevo;
  return nuevo;
}

/** Lo nuestro que comparte algo con el candidato: qué palabras y si es seguro o solo se parece. La mejor de cada nivel. */
function buscar(nombre: string, indice: IndiceReferencias): { seguro: Coincidencia | null; parecido: Coincidencia | null } {
  const a = nucleo(nombre);
  const { nucleos, porPalabra, iguales } = indiceDe(indice);
  const enComun = new Map<number, string[]>();
  for (const x of a) {
    let ys = iguales.get(x);
    if (!ys) iguales.set(x, (ys = [...porPalabra.keys()].filter((y) => casiIgual(x, y))));
    for (const i of new Set(ys.flatMap((y) => porPalabra.get(y)!))) enComun.set(i, [...(enComun.get(i) ?? []), x]);
  }
  const seToma = esSuplemento(nombre) || SE_TOMA.test(nombre);
  type Mejor = { i: number; puntos: number; parecido: number } | null;
  let seguro: Mejor = null;
  let parecido: Mejor = null;
  for (const [i, comunes] of enComun) {
    const b = nucleos[i];
    const r = indice.refs[i];
    const refSeToma = esSuplemento(r.nombre) || SE_TOMA.test(r.nombre);
    const parte = comunes.length / Math.min(a.length, b.length);
    const parteLargo = comunes.length / Math.max(a.length, b.length);
    const sola = a.length === 1 && a[0].length >= 4 && !SOLA_NO_BASTA.has(a[0]) && b.includes(a[0]);
    const ingrediente = comunes.some((x) => INGREDIENTES.has(x) && b.includes(x));
    // En lo que se toma basta con las palabras del más corto; en lo demás («Organizador carro», «Gancho organizador») se piden casi todas.
    const varias = comunes.length >= 2 && parte >= 0.75 && (comunes.length >= 3 || parteLargo >= 0.75 || (seToma && refSeToma));
    const esSeguro = varias || (sola && (seToma || refSeToma || INGREDIENTES.has(a[0])));
    const esParecido = esSeguro || sola || (comunes.length >= 2 && parte >= 0.6) || (ingrediente && refSeToma);
    if (!esParecido) continue;
    // A igual parecido, el nombre nuestro con menos palabras de más.
    const puntos = parte + comunes.length * 0.1 + (seToma === refSeToma ? 0.1 : 0) - Math.abs(b.length - a.length) * 0.02 + PREFERENCIA[r.tipo];
    if (esSeguro && (!seguro || puntos > seguro.puntos)) seguro = { i, puntos, parecido: parte };
    if (!parecido || puntos > parecido.puntos) parecido = { i, puntos, parecido: parte };
  }
  const aCoincidencia = (m: Mejor): Coincidencia | null => {
    if (!m) return null;
    const r = indice.refs[m.i];
    return { tipo: r.tipo, id: r.id, nombre: r.nombre, detalle: r.detalle, porFoto: false, parecido: m.parecido };
  };
  return { seguro: aCoincidencia(seguro), parecido: aCoincidencia(parecido) };
}

/**
 * Lo nuestro que hace que un candidato no sea nuevo (comprado, publicado, en Producto o testeado, tenga o no stock), o `null`. Primero
 * `yaVisto`; si no, por lo que identifica al producto: casi todas sus palabras, o, si el nombre se reduce a una sola («BERBERINE», «Deos»,
 * «ClearStem»), que un suplemento nuestro la tenga. Si lo que se reconoce es un test, se prefiere la compra o la publicación.
 */
export function yaTuvimos(nombre: string, huella: string | null, indice: IndiceReferencias): Coincidencia | null {
  const visto = yaVisto(nombre, huella, indice);
  if (visto && visto.tipo !== "test") return visto;
  const { seguro } = buscar(nombre, indice);
  return visto ? (seguro && seguro.tipo !== "test" ? seguro : visto) : seguro;
}

/**
 * Lo nuestro a lo que se parece un candidato que `yaTuvimos` no reconoce: otra marca del mismo ingrediente («GLUCORA BERBERINE»), una sola
 * palabra en común en algo que no se toma, o lo que ya encontraba `parecidos`. No es seguro: se muestra para revisarlo a mano.
 */
export function seParece(nombre: string, huella: string | null, indice: IndiceReferencias): Coincidencia | null {
  return buscar(nombre, indice).parecido ?? parecidos(nombre, huella, indice, 1)[0] ?? null;
}
