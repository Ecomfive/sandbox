// Plan B de «Editar dirección» (2 dic 2026, pedido de Jhokser): Shopify de Kenku rechaza cualquier cambio de la dirección de envío («Country/region not
// supported»), así que, igual que hacían las asesoras a mano, la dirección nueva se escribe en la NOTA del pedido con la frase «Cambio direccion, …».
// La nota sale impresa en el ticket de despacho: si es larga, daña el formato. Por eso la dirección se resume SIN perder información (nada se corta):
// se quitan repeticiones y rótulos que sobran y, solo si aún no cabe, se abrevia. Lo más largo que escribieron las asesoras en Kenku fueron ~85
// caracteres (#1840), así que el tope es 90. Puro y con prueba.

/** Sin prefijo adelante (4 dic 2026, pedido de despacho): la dirección va limpia tal cual en la nota. */
export const PREFIJO_CAMBIO_DIRECCION = "";
/** Lo más largo que debe medir la dirección dentro de la nota para que el ticket no se descuadre. */
export const MAX_DIRECCION_EN_NOTA = 90;

/** ¿Esta línea de la nota es una de «Cambio direccion, …» (la que escribía antes el sistema o una asesora a mano)? */
export const esLineaDeCambioDireccion = (linea: string) => /^\s*(cambio|cambi[oó]|modifico|modific[oó])\s+(de\s+)?direcci[oó]?n?\b/i.test(linea);

const sinAcentos = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const limpiarTexto = (t: string) =>
  t
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, " ")
    .replace(/[\r\n\t]+/g, ", ")
    .replace(/[/\\|•▪▸►◆★☆→←]+/g, ", ")
    .replace(/[#*_~`^]+/g, " ")
    .replace(/\.{2,}/g, ".")
    .replace(/\s+/g, " ")
    .replace(/\s*,\s*/g, ", ")
    .replace(/,(\s*,)+/g, ",")
    .replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, "")
    .trim();

/** Parte la dirección en pedazos por comas, puntos y punto y coma, sin repetir ni dejar uno que ya está dicho dentro de otro. */
function sinRepetidos(texto: string): string {
  const partes = texto
    .split(/[,;]/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  // Para comparar: sin acentos, sin signos y con espacios a los lados, así «casa 1» no cuenta como parte de «casa 12».
  const clave = (p: string) => ` ${sinAcentos(p).replace(/[^a-z0-9]+/g, " ").trim()} `;
  const vistas: string[] = [];
  for (const p of partes) {
    if (vistas.some((v) => clave(v) === clave(p))) continue;
    vistas.push(p);
  }
  // Un pedazo que ya está completo dentro de otro más largo (el corregimiento que la dirección vuelve a decir) sobra.
  return vistas.filter((p, i) => !vistas.some((o, j) => j !== i && clave(o).length > clave(p).length && clave(o).includes(clave(p)))).join(", ");
}

/** Rótulos que no dicen nada: «Corregimiento de Tortí» → «Tortí». */
function sinRotulos(texto: string): string {
  return texto.replace(/\b(provincia|distrito|corregimiento|municipio)\s+(de\s+(la\s+|los\s+|las\s+)?)?/gi, "").replace(/\s+/g, " ").replace(/,\s*,/g, ",").trim();
}

const ABREVIATURAS: [RegExp, string][] = [
  [/\bavenida\b/gi, "Av."],
  [/\bapartamento\b/gi, "Apto."],
  [/\bedificio\b/gi, "Edif."],
  [/\burbanizaci[oó]n\b/gi, "Urb."],
  [/\bresidencial\b/gi, "Res."],
  [/\bbarriada\b/gi, "Bda."],
  [/\bdiagonal\b/gi, "Diag."],
  [/\bcarretera\b/gi, "Carr."],
  [/\btransversal\b/gi, "Transv."],
  [/\bcalle\b/gi, "C."],
  [/\bnumero\b|\bnúmero\b/gi, "N."],
];

function abreviado(texto: string): string {
  let t = texto;
  for (const [re, ab] of ABREVIATURAS) t = t.replace(re, ab);
  return t.replace(/\s+/g, " ").trim();
}

/** El país al final sobra: la tienda ya es de ese país («…, Costa del Este, Panamá»). */
const sinPais = (texto: string) => texto.replace(/[,\s]+(rep[uú]blica de\s+)?(panam[aá]|costa rica)\.?$/i, "").trim() || texto;

export interface DireccionParaNota {
  /** La dirección ya resumida, sin cortar nada. */
  texto: string;
  /** Se resumió para que cupiera (se quitaron repeticiones, rótulos, abreviaturas o el país). */
  resumida: boolean;
  /** Aun resumida pasa de `MAX_DIRECCION_EN_NOTA`: se deja completa (no se corta) y la persona debe saberlo. */
  larga: boolean;
}

/**
 * La dirección para la nota: «corregimiento, dirección exacta» (de lo general a lo particular, como la escriben las asesoras). Siempre quita repeticiones;
 * si todavía no cabe en `max`, va quitando rótulos («Corregimiento de»), abreviando («Avenida» → «Av.») y, al final, el país. Nunca corta la dirección.
 */
export function direccionParaNota(direccion: string, corregimiento: string, max: number = MAX_DIRECCION_EN_NOTA): DireccionParaNota {
  const original = limpiarTexto([corregimiento, direccion].map((x) => (x ?? "").trim()).filter(Boolean).join(", "));
  let t = sinRepetidos(original);
  const pasos: ((x: string) => string)[] = [sinRotulos, abreviado, sinPais];
  for (const paso of pasos) {
    if (t.length <= max) break;
    t = sinRepetidos(paso(t));
  }
  return { texto: t, resumida: t !== original, larga: t.length > max };
}

/** La línea completa de la nota. */
export const lineaCambioDireccion = (dir: DireccionParaNota | string) => `${PREFIJO_CAMBIO_DIRECCION}${typeof dir === "string" ? dir : dir.texto}`;

/**
 * La nota del pedido con la línea de cambio de dirección: se conserva todo lo que ya tenía (día de entrega, referencias) y solo se reemplaza la línea de un
 * cambio anterior, para que dos cambios no queden apilados en el ticket.
 */
export function notaConCambioDeDireccion(notaActual: string | null | undefined, linea: string): string {
  const resto = (notaActual ?? "")
    .split(/\r?\n/)
    .filter((l) => !esLineaDeCambioDireccion(l))
    .join("\n")
    .trim();
  return resto ? `${resto}\n${linea}` : linea;
}
