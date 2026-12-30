/**
 * Regla de nombres de producto (18 dic 2026, pedido de Hernán), para el producto que llega a Producto desde Test productos:
 *
 * - Estructura: **Nombre del producto + Marca (preferiblemente) + Contenido o presentación**.
 * - Tipo Título (primera letra de cada palabra en mayúscula), nunca en MAYÚSCULAS sostenidas.
 * - Sin tildes (la «ñ» se deja: es una letra, no un acento).
 * - Abreviaturas: Cápsulas → «Cap», Softgels → «sg», Gramos → «gr», Mililitros → «ml».
 *
 * Ejemplo correcto: «Magnesium Complex Toplux 60 Cap».
 */

/** Las unidades y presentaciones con su abreviatura obligatoria (las palabras ya sin tildes y en minúscula). */
const UNIDADES: Record<string, string> = {
  capsulas: "Cap",
  capsula: "Cap",
  capsules: "Cap",
  capsule: "Cap",
  caps: "Cap",
  cap: "Cap",
  softgels: "sg",
  softgel: "sg",
  sg: "sg",
  gramos: "gr",
  gramo: "gr",
  grams: "gr",
  gram: "gr",
  grs: "gr",
  gr: "gr",
  mililitros: "ml",
  mililitro: "ml",
  milliliters: "ml",
  milliliter: "ml",
  ml: "ml",
  // No están en la regla, pero van como las demás unidades (en minúscula), no en Tipo Título («100 mg», no «100 Mg»).
  mg: "mg",
  mcg: "mcg",
  kg: "kg",
  oz: "oz",
};
/** «g» sola es gramos solo detrás de un número («30 g» o «30g»). */
const GRAMOS_CORTO = "g";

/** Una unidad pegada al número («60caps», «500ML», «30g»): se separa para abreviarla. */
const PEGADA = /(\d)(capsulas?|capsules?|caps?|softgels?|sg|gramos?|grams?|grs?|g|mililitros?|milliliters?|ml|mg|mcg|kg|oz)(?![a-z])/gi;

/** Los signos pegados a una palabra: «(567 gr)», «300 sg/», «12 mg,». Sin separarlos, la unidad no se reconoce. */
const CON_SIGNOS = /^([(["«]*)(.*?)([)\]"».,;:/]*)$/;

/** Quita tildes y diéresis; la «ñ» se queda. */
export function sinTildes(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/(?<![nN])̃|[̀-̂̄-ͯ]/g, "")
    .normalize("NFC");
}

const tieneMinuscula = (t: string) => /\p{Ll}/u.test(t);
const tieneMayuscula = (t: string) => /\p{Lu}/u.test(t);
const esNumero = (t: string) => /^\d+(?:[.,]\d+)?$/.test(t);

/** Una parte de palabra (sin guiones ni barras) en Tipo Título. `gritado`: el nombre entero venía en mayúsculas. */
function parteEnTitulo(parte: string, gritado: boolean): string {
  if (!parte) return parte;
  // Con números (B12, D3, K2, TR90, CoQ10): las letras se dejan como vienen; solo la primera, en mayúscula.
  if (/\d/.test(parte)) return parte.charAt(0).toUpperCase() + parte.slice(1);
  const enMayusculas = tieneMayuscula(parte) && !tieneMinuscula(parte);
  if (enMayusculas) {
    // Una sigla corta (MCT, USB, LED) dentro de un nombre bien escrito se respeta; en un nombre todo en mayúsculas no se distingue.
    if (!gritado && parte.length > 1 && parte.length <= 4) return parte;
    return parte.charAt(0) + parte.slice(1).toLowerCase();
  }
  // En minúscula o mezclada (OreganoOil): solo la primera letra en mayúscula.
  return parte.charAt(0).toUpperCase() + parte.slice(1);
}

/** Una palabra en Tipo Título, también después de un guion, una barra o un paréntesis («Anti-Edad», «(Pack)»). */
function palabraEnTitulo(palabra: string, gritado: boolean): string {
  return palabra
    .split(/([-/(+&])/)
    .map((p) => (/^[-/(+&]$/.test(p) ? p : parteEnTitulo(p, gritado)))
    .join("");
}

/** El nombre con la regla aplicada: sin tildes, Tipo Título y las unidades abreviadas. No inventa la marca ni el contenido. */
export function formatearNombreProducto(nombre: string): string {
  const limpio = sinTildes(nombre).replace(/\s+/g, " ").trim();
  if (!limpio) return "";
  const gritado = tieneMayuscula(limpio) && !tieneMinuscula(limpio);
  const palabras = limpio.replace(PEGADA, "$1 $2").split(" ");
  return palabras
    .map((palabra, i) => {
      const [, antes = "", centro = palabra, despues = ""] = palabra.match(CON_SIGNOS) ?? [];
      const clave = centro.toLowerCase();
      const anterior = (palabras[i - 1] ?? "").replace(/^[(["«]+/, "");
      if (clave === GRAMOS_CORTO && esNumero(anterior)) return `${antes}gr${despues}`;
      // «Cap» suelta solo es cápsulas detrás de un número; «caps», «capsulas», etc. siempre.
      if (clave === "cap" && !esNumero(anterior)) return palabraEnTitulo(palabra, gritado);
      const unidad = UNIDADES[clave];
      if (unidad) return `${antes}${unidad}${despues}`;
      return palabraEnTitulo(palabra, gritado);
    })
    .join(" ");
}

/** Lo que el sistema no puede completar solo: avisos para quien escribe el nombre (no impiden guardar). */
export function avisosNombreProducto(nombre: string): string[] {
  const n = nombre.trim();
  if (!n) return [];
  const avisos: string[] = [];
  if (n.split(/\s+/).length < 3) avisos.push("Parece incompleto: va Nombre + Marca + Contenido.");
  if (!/\d/.test(n)) avisos.push("Falta el contenido o la presentación (ej. 60 Cap, 30 ml, 100 gr).");
  return avisos;
}
