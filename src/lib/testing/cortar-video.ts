import { ALL_FORMATS, BufferSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output } from "mediabunny";
import type { Hallazgo } from "./revision-video";

/**
 * Cortar el final de un video del banco (Hernán, 15 dic 2026): muchos videos buenos del producto terminan con la oferta de otra
 * tienda («envío gratis, pago contra entrega, 50 % de descuento»). No se descartan: se corta desde un poco antes del primer
 * hallazgo y el video vuelve a revisarse. El corte copia el video tal cual (sin recodificar, sin perder calidad).
 */

/** Lo mínimo que tiene que durar el video cortado para que sirva como anuncio. */
export const DURACION_MIN_CORTE = 10;
/** Margen antes del primer hallazgo: la IA da el segundo aproximado. */
export const MARGEN_CORTE = 1.5;

/** La IA a veces escribe «1:06» como 106: si el segundo no cabe en el video y leído así sí, es eso (24 dic 2026: 106 en un video de 71 s). */
function segundoReal(s: number, duracionSeg: number | null): number {
  if (duracionSeg === null || s <= duracionSeg + 1 || s % 100 >= 60) return s;
  const enMinutos = Math.floor(s / 100) * 60 + (s % 100);
  return enMinutos <= duracionSeg + 1 ? enMinutos : s;
}

/**
 * Hasta qué segundo se deja el video para sacar todo lo que encontró la revisión; null si no se puede (algún hallazgo sin
 * segundo, o lo que quedaría dura menos de `DURACION_MIN_CORTE`).
 */
export function segundoDeCorte(hallazgos: Hallazgo[], duracionSeg: number | null): number | null {
  if (!hallazgos.length || hallazgos.some((h) => h.segundo === null)) return null;
  const primero = Math.min(...hallazgos.map((h) => segundoReal(h.segundo as number, duracionSeg)));
  const corte = Math.round((primero - MARGEN_CORTE) * 10) / 10;
  if (corte < DURACION_MIN_CORTE) return null;
  if (duracionSeg !== null && corte >= duracionSeg) return null;
  return corte;
}

/** Deja el video hasta el segundo `hasta` (MP4, sin recodificar). Devuelve los bytes nuevos y la duración que quedó. */
export async function cortarFinal(bytes: Uint8Array, hasta: number): Promise<{ bytes: Uint8Array; duracionSeg: number }> {
  const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS });
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
  // «shrink»: nada que pase del corte entra al video, aunque haya que dejar un cuadro menos.
  const conversion = await Conversion.init({ input, output, trim: { start: 0, end: hasta }, copy: { mode: "forced", boundaryPolicy: "shrink" } });
  if (!conversion.isValid) throw new Error("Este video no se puede cortar sin recodificarlo.");
  if (conversion.discardedTracks.length) throw new Error("Al cortar se perdería el audio o la imagen del video.");
  await conversion.execute();
  const buffer = output.target.buffer;
  if (!buffer) throw new Error("El corte no produjo un video.");
  const salida = new Uint8Array(buffer);
  const duracion = await new Input({ source: new BufferSource(salida), formats: ALL_FORMATS }).computeDuration();
  return { bytes: salida, duracionSeg: Math.round(duracion) };
}
