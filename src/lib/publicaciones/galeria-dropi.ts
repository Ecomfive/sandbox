// Cambiar las fotos de una publicación en Dropi desde su ficha (3 dic 2026, pedido de Hernán): subir fotos propias, quitar las que sobran, elegir
// la principal y el orden. Va como un «cambio» en la cola de «Aplicar en Dropi» (en `datos.galeria`, sin migración) y lo aplica el favorito.
// Dropi no tiene cómo reordenar ni cambiar la principal (visto en su pantalla de edición): solo borra una foto (`DELETE /product/photos/<id>`) y
// sube otra; la principal es la que se sube marcada (`main=true`). Por eso, si la principal y el orden de las que quedan no cambian y las nuevas van
// al final, basta quitar y subir; si no, el favorito sube todas en el orden pedido y después borra las de antes. Sin base ni red, con prueba.

import type { FotoCrear } from "./crear-dropi";

/** Lo mismo que admite «Publicar en Dropi». */
export const MAX_FOTOS_GALERIA = 12;

/**
 * La galería pedida y cómo va su aplicación. `fotos` es como debe quedar (la principal primero). Lo demás lo anota el favorito en el primer intento
 * para que un reintento siga desde ahí: `modo` («quitar» o «rehacer»), `borrar` (los IDs de la galería de Dropi que se quitan), `subir` (las
 * direcciones que hay que subir) y `subidas` (las que Dropi ya recibió).
 */
export interface GaleriaDropi {
  fotos: FotoCrear[];
  modo: "quitar" | "rehacer" | null;
  borrar: number[] | null;
  subir: string[] | null;
  subidas: string[];
}

type Obj = Record<string, unknown>;

const URL_FOTO = /^https:\/\/[^\s]+$/i;

function fotosDe(v: unknown): FotoCrear[] {
  const fotos: FotoCrear[] = [];
  for (const f of Array.isArray(v) ? v : []) {
    const url = typeof (f as Obj)?.url === "string" ? ((f as Obj).url as string).trim().slice(0, 600) : "";
    if (!URL_FOTO.test(url) || fotos.some((x) => x.url === url)) continue;
    const nombre = typeof (f as Obj)?.nombre === "string" ? ((f as Obj).nombre as string).trim().slice(0, 160) : "";
    fotos.push({ url, nombre: nombre || url.split("/").pop() || "foto.jpg" });
    if (fotos.length >= MAX_FOTOS_GALERIA) break;
  }
  return fotos;
}

const ids = (v: unknown): number[] | null => (Array.isArray(v) ? [...new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0))] : null);

/** La galería de un cambio (`datos.galeria`), sin confiar en la forma. `null` si el cambio no trae galería. */
export function normalizarGaleria(datos: unknown): GaleriaDropi | null {
  const g = datos && typeof datos === "object" ? (datos as Obj).galeria : null;
  if (!g || typeof g !== "object") return null;
  const o = g as Obj;
  const fotos = fotosDe(o.fotos);
  if (!fotos.length) return null;
  const urls = new Set(fotos.map((f) => f.url));
  const modo = o.modo === "quitar" || o.modo === "rehacer" ? o.modo : null;
  const subir = Array.isArray(o.subir) ? o.subir.filter((u): u is string => typeof u === "string" && urls.has(u)) : null;
  return {
    fotos,
    modo,
    // Sin modo no hay intento anterior: lo que se borra y lo que se sube se decide en el primero.
    borrar: modo ? ids(o.borrar) : null,
    subir: modo ? subir : null,
    subidas: [...new Set(Array.isArray(o.subidas) ? o.subidas.filter((u): u is string => typeof u === "string" && urls.has(u)) : [])],
  };
}

/** Lo que el favorito devolvió de un intento (`galeria` del resultado) sobre la galería del cambio: para guardarlo y que el reintento siga desde ahí. */
export function unirEstadoGaleria(g: GaleriaDropi, r: unknown): GaleriaDropi {
  if (!r || typeof r !== "object") return g;
  const o = r as Obj;
  const urls = new Set(g.fotos.map((f) => f.url));
  const modo = o.modo === "quitar" || o.modo === "rehacer" ? o.modo : g.modo;
  const subidas = Array.isArray(o.subidas) ? o.subidas.filter((u): u is string => typeof u === "string" && urls.has(u)) : [];
  return {
    fotos: g.fotos,
    modo,
    borrar: ids(o.borrar) ?? g.borrar,
    subir: Array.isArray(o.subir) ? o.subir.filter((u): u is string => typeof u === "string" && urls.has(u)) : g.subir,
    subidas: [...new Set([...g.subidas, ...subidas])],
  };
}

/** Una galería nueva (sin intentos) con estas fotos; las fotos que ya esperaban para sumarse al producto van al final. */
export function galeriaNueva(fotos: readonly FotoCrear[], sumar: readonly FotoCrear[] = []): GaleriaDropi {
  const todas = fotosDe([...fotos, ...sumar]);
  return { fotos: todas, modo: null, borrar: null, subir: null, subidas: [] };
}

/** La clave de una foto para compararla con la galería (como `claveFoto`): sin el número que Dropi antepone, sin extensión ni signos. */
const clave = (nombre: string) => {
  const a = nombre.replace(/\.[a-z0-9]{2,5}$/i, "").toLowerCase();
  const b = a.replace(/^(?:1\d{9})+/, "");
  return (b || a).replace(/[^a-z0-9]+/g, "") || nombre.toLowerCase();
};

/**
 * Qué va a pasar en Dropi, para mostrarlo antes de mandarlo: cuántas fotos se quitan y cuántas se suben, y si hay que volver a subirlas todas
 * (cambia la principal o el orden). `actuales` es la galería de Dropi como la copió el sistema, la principal primero.
 */
export function resumenGaleria(actuales: readonly { nombre: string }[], pedidas: readonly { nombre: string; nueva: boolean }[]) {
  const usadas = new Set<number>();
  const pos = pedidas.map((f) => {
    if (f.nueva) return -1;
    const k = clave(f.nombre);
    const i = actuales.findIndex((a, j) => !usadas.has(j) && clave(a.nombre) === k);
    if (i >= 0) usadas.add(i);
    return i;
  });
  const quedan = pos.filter((p) => p >= 0);
  const enOrden = quedan.every((p, i) => !i || p > quedan[i - 1]);
  const nuevasAlFinal = pos.every((p, i) => p >= 0 || pos.slice(i).every((q) => q < 0));
  const rehacer = !(pos[0] === 0 && enOrden && nuevasAlFinal);
  const quitar = actuales.length - quedan.length;
  const nuevas = pos.filter((p) => p < 0).length;
  return { quitar, nuevas, rehacer, sinCambios: !rehacer && quitar === 0 && nuevas === 0 };
}
