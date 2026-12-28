// Generador de videos (Marketing, 27 dic 2026): qué es un pedido, qué estados tiene un video, qué animaciones y reglas vienen de
// base y cuánto se puede gastar. Sin base ni React, con prueba. Las tablas son las `gv_*` (migración 1235).

export const MAX_IDEAS = 10;
export const BUCKET_VIDEOS = "generador-videos";

/** Las carpetas del motor (`agentes/videos/motor/estilos`). Una animación aprendida siempre parte de una de ellas. */
export const BASES = ["realista", "color", "taller", "pixel"] as const;
export type Base = (typeof BASES)[number];
export const ES_BASE = (v: unknown): v is Base => BASES.includes(v as Base);

/** Las cuatro animaciones que ya gustaron: se ponen solas la primera vez que se abre la página. `muestra` es una imagen de `public/`. */
export const ESTILOS_BASE: readonly { clave: Base; nombre: string; descripcion: string }[] = [
  { clave: "realista", nombre: "3D realista", descripcion: "Como filmado: hueso, piel y producto con luz de estudio." },
  { clave: "color", nombre: "3D de color", descripcion: "Fondos rojos, azules y morados. Llama la atención rápido." },
  { clave: "taller", nombre: "Dibujo de taller", descripcion: "Trazo de tinta y piezas sobre un banco de trabajo." },
  { clave: "pixel", nombre: "Píxel", descripcion: "Videojuego antiguo: un gesto diario y lo que pasa por dentro." },
];

export const REGLAS_BASE: readonly string[] = [
  "El video no muestra el precio.",
  "Cierra con envío gratis y pago al recibir.",
  "Voz de mujer latinoamericana.",
  "Nunca aparece otra marca.",
  "No promete curar ni quitar el dolor.",
  "No usar personas animadas: no gustaron.",
];

export type EstadoVideo = "idea" | "en_cola" | "haciendose" | "listo" | "aprobado" | "descartado" | "detenido" | "error";
export const ETIQUETA_VIDEO: Record<EstadoVideo, string> = {
  idea: "Idea",
  en_cola: "En cola",
  haciendose: "Haciéndose",
  listo: "Listo",
  aprobado: "Aprobado",
  descartado: "Descartado",
  detenido: "Detenido",
  error: "No salió",
};

/** Lo que se le puede pedir a un video y a qué estado pasa. `null` = no se puede ahora. */
export type Orden = "hacer" | "aprobar" | "quitar_aprobacion" | "descartar" | "recuperar" | "corregir" | "reintentar" | "sacar_de_cola";
export function siguienteEstado(estado: EstadoVideo, orden: Orden, tieneVideo: boolean): EstadoVideo | null {
  switch (orden) {
    case "hacer":
      return estado === "idea" ? "en_cola" : null;
    case "aprobar":
      return estado === "listo" && tieneVideo ? "aprobado" : null;
    case "quitar_aprobacion":
      return estado === "aprobado" ? "listo" : null;
    case "descartar":
      return ["listo", "aprobado", "detenido", "error"].includes(estado) ? "descartado" : null;
    case "recuperar":
      return estado === "descartado" ? (tieneVideo ? "listo" : "error") : null;
    case "corregir":
      return (estado === "listo" || estado === "aprobado") && tieneVideo ? "en_cola" : null;
    case "reintentar":
      return estado === "detenido" || estado === "error" ? "en_cola" : null;
    case "sacar_de_cola":
      return estado === "en_cola" ? (tieneVideo ? "listo" : "idea") : null;
  }
}

// --- Dinero --------------------------------------------------------------------------------------------------------------

/** Lo que suele costar un video (estimado con los precios de Claude; se corrige con lo real cuando haya varios hechos). */
export const COSTO_MIN = 2;
/** Una corrección parte del proyecto ya hecho: como mucho la mitad del tope de un video. */
export const topeDeCorreccion = (topeVideo: number) => Math.max(1, r2(topeVideo / 2));
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface Trabajo {
  estado: "activo" | "terminado" | "fallo";
  tope_usd: number;
  costo_usd: number;
}
/** Lo gastado este mes y lo que todavía podrían gastar los trabajos en marcha (se cuenta su tope: nunca se promete de más). */
export function gastoDelMes(trabajos: Trabajo[]): { gastado: number; comprometido: number } {
  let gastado = 0;
  let comprometido = 0;
  for (const t of trabajos) {
    gastado += Number(t.costo_usd) || 0;
    if (t.estado === "activo") comprometido += Math.max(0, (Number(t.tope_usd) || 0) - (Number(t.costo_usd) || 0));
  }
  return { gastado: r2(gastado), comprometido: r2(comprometido) };
}
/** ¿Cabe uno más sin pasar el tope del mes, contando lo que ya está en marcha? */
export const cabeEnElMes = (g: { gastado: number; comprometido: number }, tope: number, topeMes: number) => g.gastado + g.comprometido + tope <= topeMes + 1e-9;

/** El primer instante del mes en Panamá (UTC−5): los créditos y el tope se cuentan por mes. */
export function inicioDeMes(ahora: Date): string {
  const local = new Date(ahora.getTime() - 5 * 3600_000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1, 5)).toISOString();
}
export const dolares = (n: number) => `$${Number.isInteger(r2(n)) ? r2(n) : r2(n).toFixed(2)}`;

// --- Textos que escribe una persona ------------------------------------------------------------------------------------------

/** Una sola línea, sin caracteres de control y con largo máximo. */
export const limpio = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim() : "");

/** El link del producto, con o sin https. `null` si lo pegado no es un link. */
export function leerLink(v: unknown): string | null {
  const t = limpio(v, 600);
  const link = /^https?:\/\//i.test(t) ? t : /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t) ? `https://${t}` : null;
  return link && !/\s/.test(link) && URL.canParse(link) ? link : null;
}

/** Partes de una dirección que no dicen qué producto es. */
const SIN_NOMBRE = /^(products?|productos?|product details?|details?|items?|collections?|colecciones|pages?|dashboard|catalogo?|shop|tienda|index|inicio|home|landing|es|en)$/;
/** Cómo se llama el producto según su link («/products/crema-adeus» → «Crema adeus»), para cuando la página no lo dice. `null` si el link no lo trae. */
export function nombreDeLink(link: string): string | null {
  if (!URL.canParse(link)) return null;
  for (const parte of new URL(link).pathname.split("/").reverse()) {
    let t = parte;
    try {
      t = decodeURIComponent(parte);
    } catch {
      // Una dirección mal escrita se usa como viene.
    }
    // Sin la extensión ni los números sueltos: son el código del producto en su sitio.
    const n = limpio(t.replace(/\.(html?|php|aspx)$/i, "").replace(/[-_+.]+/g, " ").replace(/(^|\s)\d{4,}(?=\s|$)/g, " "), 120);
    if ((n.match(/\p{L}/gu) ?? []).length >= 4 && !SIN_NOMBRE.test(n.toLowerCase()) && !/^\S*\d\S*$/.test(n)) return n[0].toUpperCase() + n.slice(1);
  }
  return null;
}

export type Frase = [number, number, string];
/** Lo que dice el video con sus segundos, como lo dejó la nube. Lo que no tenga forma se descarta. */
export function frasesDe(v: unknown): Frase[] {
  if (!Array.isArray(v)) return [];
  const f: Frase[] = [];
  for (const x of v.slice(0, 60)) {
    if (!Array.isArray(x)) continue;
    const [a, b] = [Number(x[0]), Number(x[1])];
    const t = limpio(x[2], 300);
    if (Number.isFinite(a) && Number.isFinite(b) && a >= 0 && b >= a && b < 600 && t) f.push([a, b, t]);
  }
  return f;
}
export const minuto = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/** El resumen de un pedido: «5 listos, 2 haciéndose, 3 en cola». */
export function resumenVideos(estados: EstadoVideo[]): string {
  const n = (e: EstadoVideo) => estados.filter((x) => x === e).length;
  const partes: string[] = [];
  const pon = (c: number, uno: string, varios: string) => c && partes.push(`${c} ${c === 1 ? uno : varios}`);
  pon(n("aprobado"), "aprobado", "aprobados");
  pon(n("listo"), "listo", "listos");
  pon(n("haciendose"), "haciéndose", "haciéndose");
  pon(n("en_cola"), "en cola", "en cola");
  pon(n("detenido"), "detenido", "detenidos");
  pon(n("error"), "no salió", "no salieron");
  if (!partes.length) {
    const ideas = n("idea");
    return ideas ? `${ideas} ${ideas === 1 ? "idea" : "ideas"} por aprobar` : "Sin videos";
  }
  return partes.join(", ");
}
