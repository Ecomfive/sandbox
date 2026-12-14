import "server-only";
import { enlaceTiktok, esArchivoMeta, esArchivoTiktok, videoDePaginaTiktok, type VideoLeido } from "./banco-videos";

/**
 * Baja el archivo de un video del banco (Selección, 14 dic 2026). Solo desde el CDN de Meta (el enlace firmado que leyó el favorito)
 * o desde TikTok (su página pública da el archivo y una cookie que el CDN pide). Cada salto de dirección se revisa: nunca se baja de
 * otro sitio. Tope de tamaño para no llenar el bucket con un video largo.
 */

export const MAX_BYTES_VIDEO = 100 * 1024 * 1024;
const NAVEGADOR = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

export interface VideoBajado {
  bytes: Uint8Array;
  tipo: string;
  /** Lo que solo se sabe al abrir la página del video (TikTok). */
  vistas: number | null;
  duracionSeg: number | null;
  autor: string | null;
}

/** Pide siguiendo hasta 3 saltos, cada uno a un sitio permitido. */
async function pedir(url: string, permitido: (u: string) => boolean, headers: Record<string, string>, ms: number): Promise<Response> {
  let actual = url;
  for (let i = 0; i < 4; i++) {
    if (!permitido(actual)) throw new Error("El video apunta a un sitio no permitido.");
    const r = await fetch(actual, { headers, redirect: "manual", signal: AbortSignal.timeout(ms), cache: "no-store" });
    if (r.status >= 300 && r.status < 400) {
      const sig = r.headers.get("location");
      if (!sig) throw new Error("El video no se encontró.");
      actual = new URL(sig, actual).toString();
      continue;
    }
    return r;
  }
  throw new Error("El video redirige demasiadas veces.");
}

async function leerArchivo(r: Response): Promise<{ bytes: Uint8Array; tipo: string }> {
  if (!r.ok) throw new Error(`El sitio respondió ${r.status}.`);
  const tipo = (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!tipo.startsWith("video/") && tipo !== "application/octet-stream") throw new Error("Lo que llegó no es un video.");
  const largo = Number(r.headers.get("content-length") ?? 0);
  if (largo > MAX_BYTES_VIDEO) throw new Error("El video pesa más de 100 MB.");
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (bytes.byteLength === 0) throw new Error("El video llegó vacío.");
  if (bytes.byteLength > MAX_BYTES_VIDEO) throw new Error("El video pesa más de 100 MB.");
  return { bytes, tipo: tipo.startsWith("video/") ? tipo : "video/mp4" };
}

export async function bajarVideo(v: VideoLeido): Promise<VideoBajado> {
  if (v.origen === "ads_library") {
    if (!esArchivoMeta(v.urlArchivo)) throw new Error("El enlace del video no es de Meta.");
    const r = await pedir(v.urlArchivo, esArchivoMeta, { "user-agent": NAVEGADOR }, 60_000);
    const a = await leerArchivo(r);
    return { ...a, vistas: null, duracionSeg: null, autor: null };
  }
  const e = enlaceTiktok(v.urlOrigen);
  if (!e) throw new Error("El enlace no es de un video de TikTok.");
  const esPaginaTiktok = (u: string) => /^https:\/\/(www|m)\.tiktok\.com\//.test(u);
  const pagina = await pedir(e.url, esPaginaTiktok, { "user-agent": NAVEGADOR, "accept-language": "es" }, 30_000);
  if (!pagina.ok) throw new Error(`TikTok respondió ${pagina.status} al abrir el video.`);
  const cookie = (pagina.headers.getSetCookie?.() ?? []).map((c) => c.split(";")[0]).join("; ");
  const datos = videoDePaginaTiktok(await pagina.text());
  if (!datos) throw new Error("TikTok no mostró el video (puede ser privado o pedir sesión).");
  let ultimo: unknown = null;
  for (const archivo of datos.archivos) {
    try {
      const r = await pedir(archivo, esArchivoTiktok, { "user-agent": NAVEGADOR, referer: "https://www.tiktok.com/", cookie }, 60_000);
      const a = await leerArchivo(r);
      return { ...a, vistas: datos.vistas, duracionSeg: datos.duracionSeg, autor: datos.autor };
    } catch (err) {
      ultimo = err;
    }
  }
  throw ultimo instanceof Error ? ultimo : new Error("No se pudo bajar el video de TikTok.");
}
