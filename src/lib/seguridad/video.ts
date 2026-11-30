/**
 * Validación de videos subidos (30 nov 2026, videos reales en «Cuánto hay»): como con las imágenes (`imagen.ts`), no basta con el tipo que declara el
 * navegador ni con la extensión: se mira la firma de los primeros bytes. Se aceptan MP4 (Android y la mayoría), MOV (iPhone) y WebM. Los HEIC/AVIF
 * también empiezan con «ftyp» pero son imágenes, y M4A es audio: por eso las marcas se comparan con una lista cerrada.
 */

export interface VideoValido {
  tipo: "video/mp4" | "video/quicktime" | "video/webm";
  extension: "mp4" | "mov" | "webm";
}

const ascii = (bytes: Uint8Array, desde: number, largo: number) => String.fromCharCode(...bytes.slice(desde, desde + largo));

/** Las marcas de «ftyp» de un video MP4 (ISO/MPEG-4, 3GPP y M4V). */
const MARCAS_MP4 = new Set(["isom", "iso2", "iso3", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1", "M4V ", "M4VH", "M4VP", "3gp4", "3gp5", "3gp6", "3g2a", "dash", "MSNV"]);

/** El tipo real del video según su firma, o null si no es MP4, MOV ni WebM. */
export function detectarVideo(bytes: Uint8Array): VideoValido | null {
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return { tipo: "video/webm", extension: "webm" };
  if (bytes.length < 12 || ascii(bytes, 4, 4) !== "ftyp") return null;
  const marca = ascii(bytes, 8, 4);
  if (marca === "qt  ") return { tipo: "video/quicktime", extension: "mov" };
  if (MARCAS_MP4.has(marca)) return { tipo: "video/mp4", extension: "mp4" };
  return null;
}
