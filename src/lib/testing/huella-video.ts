import { ALL_FORMATS, BufferSource, EncodedPacketSink, Input } from "mediabunny";

/**
 * Reconocer el mismo video en dos anuncios (24 dic 2026): varias tiendas anuncian el mismo video y el banco lo elegía dos veces. Se compara cuánto
 * pesa la imagen cada cuarto de segundo, sin decodificar ni usar IA: cambia con cada escena y se mantiene aunque el video se comprima de nuevo o le
 * quiten el final. Medido con 29 videos reales (406 pares): los repetidos dan 0,985 o más; los distintos, 0,73 como mucho.
 */
const PASO_SEG = 0.25;
const MIN_PASOS = 24;
/** Cuánto puede empezar uno antes que el otro (en pasos): 1,5 segundos. */
const DESFASE = 6;
export const PARECIDO_MISMO_VIDEO = 0.9;

export async function huellaDeVideo(bytes: Uint8Array): Promise<number[]> {
  try {
    const pista = await new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS }).getPrimaryVideoTrack();
    if (!pista) return [];
    const pesos: number[] = [];
    for await (const p of new EncodedPacketSink(pista).packets()) {
      const k = Math.floor(p.timestamp / PASO_SEG);
      if (k >= 0 && k < 2000) pesos[k] = (pesos[k] ?? 0) + p.byteLength;
    }
    return Array.from(pesos, (x) => Math.round(Math.log(1 + (x ?? 0)) * 100));
  } catch {
    return [];
  }
}

/** Cuánto se parecen dos huellas (de -1 a 1) en lo que duran las dos. */
export function parecido(a: number[], b: number[]): number {
  let mejor = -1;
  for (let d = -DESFASE; d <= DESFASE; d++) {
    const x = d > 0 ? a.slice(d) : a;
    const y = d < 0 ? b.slice(-d) : b;
    const n = Math.min(x.length, y.length);
    if (n < MIN_PASOS) continue;
    let mx = 0;
    let my = 0;
    for (let i = 0; i < n; i++) {
      mx += x[i] / n;
      my += y[i] / n;
    }
    let c = 0;
    let vx = 0;
    let vy = 0;
    for (let i = 0; i < n; i++) {
      c += (x[i] - mx) * (y[i] - my);
      vx += (x[i] - mx) ** 2;
      vy += (y[i] - my) ** 2;
    }
    if (vx && vy) mejor = Math.max(mejor, c / Math.sqrt(vx * vy));
  }
  return mejor;
}

export const mismoVideo = (a: number[], b: number[]): boolean => parecido(a, b) >= PARECIDO_MISMO_VIDEO;
