// Banco de videos › revisión antes del test (15 dic 2026, pedido de Hernán). Los videos del banco son de otras tiendas y de otros
// países: un video que dice «envío a todo México», muestra «$499» o «2x1», o da el WhatsApp de otra tienda no sirve para un test
// en Panamá. La IA mira el video entero (texto en pantalla, subtítulos, voz y empaque) y dice qué encontró; sin hallazgos es apto.
// Lógica pura, con prueba: el pedido a Gemini y la lectura de su respuesta.

import { EXPLICACION_GANCHO, TIPOS_GANCHO, ganchoTipoValido, type TipoGancho } from "@/lib/meta-ads/ganchos";

export const TIPOS_HALLAZGO = ["pais", "precio", "oferta", "contacto", "marca"] as const;
export type TipoHallazgo = (typeof TIPOS_HALLAZGO)[number];

export const ETIQUETA_HALLAZGO: Record<TipoHallazgo, string> = {
  pais: "País o ciudad",
  precio: "Precio o moneda",
  oferta: "Oferta",
  contacto: "Contacto",
  marca: "Otra tienda",
};

export type RevisionVideo = "apto" | "no_apto" | "apto_a_mano";

export interface Hallazgo {
  tipo: TipoHallazgo;
  /** Lo que se ve o se oye, tal cual: «envío gratis a todo México». */
  texto: string;
  /** Dónde: «texto en pantalla», «voz», «empaque»… */
  donde: string | null;
  /** El segundo del video en que aparece. */
  segundo: number | null;
}

/** Se puede elegir para el test: lo revisó la IA sin hallazgos, o alguien lo dio por bueno. */
export const esApto = (r: string | null | undefined): boolean => r === "apto" || r === "apto_a_mano";

/** El pedido a Gemini: qué buscar y cómo contestar (JSON). */
/** Una línea por tipo de gancho, para que la IA clasifique siempre con la misma lista. */
const LISTA_GANCHOS = TIPOS_GANCHO.map((t) => `${t} (${EXPLICACION_GANCHO[t]})`).join("; ");

/** El gancho de un video: lo que pasa en sus primeros segundos, clasificado en la lista de Anuncios Meta. */
export interface GanchoVideo {
  tipo: TipoGancho;
  texto: string | null;
}

/** Lee el gancho de lo que contestó la IA ({ tipo, texto }); null si no hay o el tipo no es de la lista. */
export function leerGancho(x: unknown): GanchoVideo | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const tipo = ganchoTipoValido(o.tipo);
  return tipo ? { tipo, texto: limpiar(o.texto, 160) } : null;
}

/** El pedido solo del gancho (sin revisar país, precio ni oferta): para los videos que ya estaban revisados y todavía no tienen su gancho. */
export function pedidoGanchoVideo(producto: string | null): string {
  return [
    `Este video es un anuncio${producto ? ` del producto «${producto.slice(0, 120)}»` : ""}. Clasifica su GANCHO: lo que pasa en sus primeros 3 segundos.`,
    `Elige UNO de estos tipos: ${LISTA_GANCHOS}. Usa EXACTAMENTE el nombre del tipo; «otro» solo si de verdad no encaja.`,
    'Contesta SOLO con JSON, sin texto fuera de él: {"gancho":{"tipo":"el tipo de gancho","texto":"lo que se ve o se dice en los primeros 3 segundos, literal y corto"}}.',
  ].join("\n");
}

/** Lee la respuesta del pedido solo del gancho. null si no se entiende o el tipo no es de la lista. */
export function leerSoloGancho(texto: string): GanchoVideo | null {
  try {
    const json = JSON.parse(texto.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "")) as { gancho?: unknown } | null;
    return json && typeof json === "object" ? leerGancho(json.gancho) : null;
  } catch {
    return null;
  }
}

export function pedidoRevisionVideo(producto: string | null): string {
  return [
    `Este video se va a usar como anuncio de prueba en Panamá${producto ? ` para el producto «${producto.slice(0, 120)}»` : ""}. Es de otra tienda, así que puede traer cosas que no sirven aquí.`,
    "Mira el video COMPLETO, de principio a fin: el texto en pantalla, los subtítulos, lo que dice la voz y lo que se lee en empaques, carteles o en la pantalla de un celular.",
    "Anota cada vez que aparezca algo de esto:",
    "- pais: el nombre de un país, ciudad, estado, provincia o región, o una nacionalidad, que diga dónde se vende o a dónde se envía (México, CDMX, Bogotá, «todo Colombia», «mexicanos», «aquí en Perú»). NO cuenta el país de origen del producto: «USA» o «Made in USA» impreso en el empaque, ni «importado de Estados Unidos» o «fórmula americana» dichos en la voz o en pantalla. Tampoco cuenta una nacionalidad que no habla de quién compra ni de dónde se vende («los japoneses lo usan», «un dentista americano»).",
    "- precio: cualquier precio, monto de dinero o moneda ($, pesos, soles, USD, «solo 499», «a mitad de precio»).",
    "- oferta: una promoción o condición de venta (2x1, 3x2, descuento, %, envío gratis, paga al recibir, contra entrega, solo hoy, últimas unidades, regalo, cupón).",
    "- contacto: un teléfono, WhatsApp, página web, @usuario, código QR o «escríbenos al…».",
    "- marca: el nombre, logo o marca de agua de otra tienda, vendedor o creador (incluye la marca de agua de TikTok o CapCut con un @usuario). La marca del propio producto NO cuenta, ni impresa en él ni dicha o escrita en el video. Un rótulo de afiliado o de patrocinio («TikTok Affiliate Testimonial», «socio de…») sí cuenta.",
    "No anotes nada más. Si dudas si algo es un país o una oferta, anótalo.",
    `Además, clasifica el GANCHO del video (lo que pasa en sus primeros 3 segundos) en UNO de estos tipos: ${LISTA_GANCHOS}. Usa EXACTAMENTE el nombre del tipo; «otro» solo si de verdad no encaja. En «texto» pon lo que se ve o se dice en esos segundos, literal y corto.`,
    'Contesta SOLO con JSON, sin texto fuera de él: {"hallazgos":[{"tipo":"pais|precio|oferta|contacto|marca","texto":"lo que se ve o se oye, literal y corto","donde":"texto en pantalla|subtítulos|voz|empaque","segundo":"0:04"}],"gancho":{"tipo":"el tipo de gancho","texto":"lo de los primeros 3 segundos"}}. «segundo» es el momento del video en que empieza, en minutos y segundos («0:04», «1:06»). Si no hay hallazgos, "hallazgos":[].',
  ].join("\n");
}

const limpiar = (x: unknown, max: number): string | null => {
  if (typeof x !== "string") return null;
  const t = x.replace(/\s+/g, " ").trim();
  return t ? t.slice(0, max) : null;
};

/** El momento de un hallazgo, en segundos: «1:06» es 66; un número suelto ya viene en segundos. */
function leerSegundo(x: unknown): number | null {
  const partes = typeof x === "string" ? x.trim().match(/^(\d{1,3}):([0-5]?\d)(?:\.\d+)?$/) : null;
  const s = partes ? Number(partes[1]) * 60 + Number(partes[2]) : typeof x === "number" ? x : typeof x === "string" && x.trim() ? Number(x) : NaN;
  return Number.isFinite(s) && s >= 0 && s < 36000 ? Math.round(s) : null;
}

/** Lee la respuesta de Gemini. null si no se entiende (se reintenta o queda el error). */
export function leerRevision(texto: string): { revision: "apto" | "no_apto"; hallazgos: Hallazgo[]; gancho: GanchoVideo | null } | null {
  let json: unknown;
  try {
    const limpio = texto.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    json = JSON.parse(limpio);
  } catch {
    return null;
  }
  const lista = Array.isArray(json) ? json : json && typeof json === "object" ? (json as { hallazgos?: unknown }).hallazgos : undefined;
  if (!Array.isArray(lista)) return null;
  const hallazgos: Hallazgo[] = [];
  const vistos = new Set<string>();
  for (const h of lista) {
    if (!h || typeof h !== "object") continue;
    const o = h as Record<string, unknown>;
    const tipo = typeof o.tipo === "string" ? o.tipo.trim().toLowerCase() : "";
    if (!(TIPOS_HALLAZGO as readonly string[]).includes(tipo)) continue;
    const t = limpiar(o.texto, 120);
    if (!t) continue;
    const clave = `${tipo}:${t.toLowerCase()}`;
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    hallazgos.push({ tipo: tipo as TipoHallazgo, texto: t, donde: limpiar(o.donde, 40), segundo: leerSegundo(o.segundo) });
    if (hallazgos.length >= 20) break;
  }
  const gancho = !Array.isArray(json) && json && typeof json === "object" ? leerGancho((json as { gancho?: unknown }).gancho) : null;
  return { revision: hallazgos.length ? "no_apto" : "apto", hallazgos, gancho };
}

/** Los hallazgos guardados (jsonb), revisados otra vez al leerlos. */
export function hallazgosGuardados(x: unknown): Hallazgo[] {
  if (!Array.isArray(x)) return [];
  return leerRevision(JSON.stringify({ hallazgos: x }))?.hallazgos ?? [];
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** «País o ciudad: «México» (0:04)». */
export const textoHallazgo = (h: Hallazgo): string => `${ETIQUETA_HALLAZGO[h.tipo]}: «${h.texto}»${h.segundo !== null ? ` (${mmss(h.segundo)})` : ""}`;
