// Suplementos en el Testing Lab (15 dic 2026, Hernán): además de todos los winners (gadgets, jardinería), el foco va en suplementos,
// para no dejarle ese mercado a la competencia y por el volumen de las cajas. Tu Winner casi nunca trae la categoría (683 de 810
// ganadores sin ella), así que se reconocen por el nombre. Lógica pura, con prueba.

const SI =
  /\bc[aá]psul|\bcaps?\b|\bcp\b|softgel|gomitas?\b|gummies|\bgomas\b|tabletas?\b|suplement|vitamin|col[aá]geno|collagen|magnes|omega\s*3|biotin|probi[oó]tic|creatin|ashwagandha|berberin|moringa|melatonin|glucosamin|inositol|resveratrol|coq10|coenzima|ginseng|\bmaca\b|espirulina|spirulina|\bnad\+?|carnitin|multivit|cleanse|\bzinc\b|psyllium|c[uú]rcuma|turmeric|cardo mariano|milk thistle|shilajit|tongkat|arginin|lute[ií]na|saw palmetto|testoster|[oó]xido n[ií]trico|\bmg\b/i;

/** Lo que no es suplemento aunque nombre un ingrediente: cremas, sérums, aceites, parches, cosméticos y cosas de cocina. */
const NO =
  /\bcrema|\bcream\b|serum|s[eé]rum|gloss|labial|parrilla|quemadores|parches?\b|patch|\boil\b|aceite|spray|mascarilla|firming|\bbalm\b|shampoo|champ[uú]|plantilla|jab[oó]n|\bgel\b|loci[oó]n|t[oó]nico|maquillaje|gotero deluxe|limpiador|desodorante|perfume/i;

/** Si un producto es un suplemento, por su nombre (y su categoría si la trae). */
export function esSuplemento(nombre: string, categoria?: string | null): boolean {
  if (NO.test(nombre)) return false;
  if (categoria && /suplement|vitamin|nutrici/i.test(categoria)) return true;
  return SI.test(nombre);
}
