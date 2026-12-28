import "server-only";

import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { analizarSoloTextoConGemini, analizarVideoConGemini } from "@/lib/meta-ads/gemini-video";
import { descargarPublico } from "@/lib/seguridad/url-externa";
import { bajarVideo } from "./bajar-video";
import { VIDEOS_MAX_TEST, type VideoLeido } from "./banco-videos";
import { claveVideo, DURACION_MAX_BUSQUEDA, esBusqueda, leerRevisionBusqueda, leerTerminos, MAX_NO_APTOS_GUARDADOS, pedidoBusquedaVideo, pedidoTerminos, terminosDelNombre, type BusquedaVideos, type LecturaBusqueda, type TerminosVideos, type VideoHecho } from "./buscar-videos";
import { cortarFinal, segundoDeCorte } from "./cortar-video";
import { huellaDeVideo, mismoVideo } from "./huella-video";
import { esApto } from "./revision-video";

// «Buscar 10 videos» › lo que hace el servidor con lo que leyó la extensión: baja, comprueba, revisa, corta y guarda. Sigue solo aunque se
// cierre la página (el cron de Testing Lab retoma lo que quede). Nunca publica ni escribe en Meta o TikTok.

const SELECCION = "wms_seleccion_productos";
const TABLA = "testing_videos";
const BUCKET = "testing-videos";
const COLUMNA = "videos_busqueda";
const A_LA_VEZ = 3;
/** Cuánto se espera a quien tiene el turno antes de darlo por caído (un video tarda como mucho unos 3 minutos). */
const TURNO_MS = 5 * 60_000;
/** Un video tarda de 20 a 90 segundos: no se empieza uno que no cabe. */
const POR_VIDEO_MS = 95_000;
const VENCE_MS = 24 * 3600_000;

export const FALTA_1220 = "Falta correr la migración 1220 (búsqueda de videos).";
export const falta1220 = (m: string | undefined) => /videos_busqueda/i.test(m ?? "");

type Imagen = { bytes: Uint8Array; mime: string };
/** La IA no puede seguir con ninguno (sin crédito, sin clave): se para y se retoma luego, sin gastar la cola. */
class Pausa extends Error {}

/** La foto del producto, chica, para que la IA la compare con el video; null si no se puede bajar. */
export async function fotoDeReferencia(url: string | null): Promise<Imagen | null> {
  if (!url) return null;
  try {
    const d = await descargarPublico(url, 10 * 1024 * 1024);
    if ("error" in d) return null;
    const jpg = await sharp(d.bytes).rotate().flatten({ background: "#ffffff" }).resize(768, 768, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
    return { bytes: new Uint8Array(jpg), mime: "image/jpeg" };
  } catch {
    return null;
  }
}

/** Con qué palabras buscar: las propone la IA leyendo el nombre y la foto; si no contesta, salen del nombre. */
export async function proponerTerminos(nombre: string, fotoUrl: string | null, usuario: { id: string; nombre: string | null; email: string }, marcaLibre = false): Promise<TerminosVideos> {
  const r = await analizarSoloTextoConGemini(pedidoTerminos(nombre, marcaLibre), await fotoDeReferencia(fotoUrl), { operacion: "terminos_videos_test", modulo: "seleccion-productos", usuario }).catch(() => ({ error: "" }));
  const t = ("texto" in r ? leerTerminos(r.texto, nombre) : null) ?? terminosDelNombre(nombre);
  return marcaLibre ? { ...t, marcaLibre: true } : t;
}

/** Escribe la búsqueda solo si nadie la cambió desde que se leyó. Devuelve la nueva, o null si otra vuelta (o una persona) la tocó. */
async function escribir(supabase: SupabaseClient, id: string, antes: string, b: BusquedaVideos): Promise<BusquedaVideos | null> {
  const nueva = { ...b, rev: randomUUID() };
  const { data, error } = await supabase.from(SELECCION).update({ [COLUMNA]: nueva }).eq("id", id).eq(`${COLUMNA}->>rev`, antes).select("id");
  return !error && data?.length ? nueva : null;
}

async function revisar(bytes: Uint8Array, tipo: string, pedido: string, foto: Imagen | null, referencia: string): Promise<LecturaBusqueda | { error: string }> {
  const contexto = { operacion: "buscar_videos_test", modulo: "seleccion-productos", referencia };
  const motivo = "La IA no contestó en el formato esperado.";
  for (const temperatura of [0.2, 0.5]) {
    const r = await analizarVideoConGemini(bytes, tipo, pedido, contexto, temperatura, foto);
    if ("error" in r) {
      if (/al límite|sin crédito|Falta conectar/i.test(r.error)) throw new Pausa(r.error);
      return { error: r.error };
    }
    const leida = leerRevisionBusqueda(r.texto);
    if (leida) return leida;
  }
  return { error: motivo };
}

interface Contexto {
  supabase: SupabaseClient;
  id: string;
  pedido: string;
  foto: Imagen | null;
  autor: { id: string; nombre: string | null };
  /** Lo que lleva el banco: se comparte entre los que trabajan a la vez. */
  banco: { aptos: number; elegidos: number; noAptos: number };
  /** Los aptos que ya hay: el mismo video en el anuncio de otra tienda no cuenta dos veces. */
  huellas: { clave: string; h: number[] }[];
}

async function trabajarVideo(c: Contexto, v: VideoLeido): Promise<Omit<VideoHecho, "clave">> {
  let b;
  try {
    b = await bajarVideo(v);
  } catch (e) {
    return { resultado: "sin_archivo", motivo: e instanceof Error ? e.message.slice(0, 120) : null };
  }
  let duracion = v.duracionSeg ?? b.duracionSeg;
  if (duracion !== null && duracion > DURACION_MAX_BUSQUEDA) return { resultado: "muy_largo", motivo: null };
  const huella = await huellaDeVideo(b.bytes);
  const repetido = () => c.huellas.some((x) => mismoVideo(x.h, huella));
  if (repetido()) return { resultado: "repetido", motivo: null };
  let bytes = b.bytes;
  let tipo = b.tipo;
  let r = await revisar(bytes, tipo, c.pedido, c.foto, c.id);
  if ("error" in r) return { resultado: "error", motivo: r.error.slice(0, 120) };
  if (r.mismo !== "si") return { resultado: "otro_producto", motivo: r.motivo ?? (r.mismo === "duda" ? "No se alcanza a ver si es el mismo" : null) };
  if (r.idioma === "otro") return { resultado: "otro_idioma", motivo: null };
  // La oferta de otra tienda al final no descarta el video: se corta y se vuelve a revisar (Hernán, 15 dic 2026).
  const hasta = r.revision === "no_apto" ? segundoDeCorte(r.hallazgos, duracion) : null;
  if (hasta !== null) {
    const cortado = await cortarFinal(bytes, hasta).catch(() => null);
    if (cortado) {
      const otra = await revisar(cortado.bytes, "video/mp4", c.pedido, c.foto, c.id);
      if (!("error" in otra) && otra.revision === "apto" && otra.mismo === "si") {
        bytes = cortado.bytes;
        tipo = "video/mp4";
        duracion = cortado.duracionSeg;
        r = otra;
      }
    }
  }
  const apto = r.revision === "apto";
  // Otra vez: el repetido pudo entrar mientras se revisaba este.
  if (apto && repetido()) return { resultado: "repetido", motivo: null };
  const motivo = apto ? null : (r.hallazgos[0]?.texto ?? null);
  if (!apto && c.banco.noAptos >= MAX_NO_APTOS_GUARDADOS) return { resultado: "no_apto", motivo };
  // Se cuentan antes de guardar: los que trabajan a la vez no pasan del tope.
  const elegido = apto && c.banco.elegidos < VIDEOS_MAX_TEST;
  if (apto) c.banco.aptos++;
  else c.banco.noAptos++;
  if (elegido) c.banco.elegidos++;
  if (apto && huella.length) c.huellas.push({ clave: claveVideo(v), h: huella });
  const devolver = () => {
    if (apto) c.huellas = c.huellas.filter((x) => x.clave !== claveVideo(v));
    if (apto) c.banco.aptos--;
    else c.banco.noAptos--;
    if (elegido) c.banco.elegidos--;
  };
  const ruta = `${c.id}/${v.origen}-${v.idExterno}.${tipo === "video/webm" ? "webm" : "mp4"}`;
  const subida = await c.supabase.storage.from(BUCKET).upload(ruta, bytes, { contentType: tipo, upsert: true });
  if (subida.error) {
    devolver();
    return { resultado: "sin_archivo", motivo: "No se pudo guardar el archivo." };
  }
  const { error } = await c.supabase.from(TABLA).insert({
    seleccion_id: c.id,
    origen: v.origen,
    id_externo: v.idExterno,
    url_origen: v.urlOrigen,
    anunciante: v.anunciante ?? b.autor,
    activo_desde: v.activoDesde,
    anuncios_mismo_contenido: v.anunciosMismoContenido,
    vistas: b.vistas,
    duracion_seg: duracion,
    archivo_ruta: ruta,
    tamano_bytes: bytes.byteLength,
    elegido,
    creado_por: c.autor.id,
    creado_por_nombre: c.autor.nombre,
    revision: r.revision,
    hallazgos: r.hallazgos,
    revisado_en: new Date().toISOString(),
    ...(r.gancho ? { gancho_tipo: r.gancho.tipo, gancho_texto: r.gancho.texto } : {}),
  });
  if (error) {
    devolver();
    // 23505: ya estaba en el banco (lo guardó alguien a mano); el archivo es el mismo y no se toca.
    if (error.code !== "23505") await c.supabase.storage.from(BUCKET).remove([ruta]);
    return { resultado: "error", motivo: error.code === "23505" ? "Ya estaba en el banco." : "No se pudo guardar." };
  }
  return { resultado: r.revision, motivo };
}

/** Las huellas de los aptos que ya están en el banco: las guardadas y, las que falten, sacadas del archivo. `repetidos`: cuántos son el mismo video que otro. */
async function huellasDelBanco(supabase: SupabaseClient, aptos: { origen: string; id_externo: string; archivo_ruta: string }[], guardadas: { clave: string; h: number[] }[]) {
  const leidas = await Promise.all(
    aptos.slice(0, 40).map(async (v) => {
      const clave = `${v.origen}:${v.id_externo}`;
      const ya = guardadas.find((x) => x.clave === clave);
      if (ya) return ya;
      const { data } = await supabase.storage.from(BUCKET).download(v.archivo_ruta);
      return { clave, h: data ? await huellaDeVideo(new Uint8Array(await data.arrayBuffer())) : [] };
    }),
  );
  const lista: { clave: string; h: number[] }[] = [];
  let repetidos = 0;
  for (const x of leidas) {
    if (lista.some((y) => mismoVideo(y.h, x.h))) repetidos++;
    else if (x.h.length) lista.push(x);
  }
  return { lista, repetidos };
}

/** Trabaja la búsqueda de un producto hasta que haya 10 aptos, se acaben los videos o se acabe el tiempo. No hace nada si otro la está trabajando. */
export async function avanzarBusqueda(supabase: SupabaseClient, id: string, { limiteMs }: { limiteMs: number }): Promise<{ hechos: number; termino: boolean }> {
  const inicio = Date.now();
  const nada = { hechos: 0, termino: false };
  const { data: fila } = await supabase.from(SELECCION).select(`foto_url, ${COLUMNA}`).eq("id", id).maybeSingle();
  const leida = (fila as Record<string, unknown> | null)?.[COLUMNA];
  if (!esBusqueda(leida) || leida.estado !== "procesando") return nada;
  if (leida.turnoHasta && Date.parse(leida.turnoHasta) > inicio) return nada;
  const turno = () => new Date(Date.now() + TURNO_MS).toISOString();
  let actual = await escribir(supabase, id, leida.rev, { ...leida, turnoHasta: turno(), pausa: null });
  if (!actual) return nada;

  const [foto, { data: delBanco }] = await Promise.all([
    fotoDeReferencia((fila as unknown as { foto_url: string | null }).foto_url),
    supabase.from(TABLA).select("origen, id_externo, revision, elegido, archivo_ruta").eq("seleccion_id", id).limit(1000),
  ]);
  const aptosDelBanco = (delBanco ?? []).filter((v) => v.archivo_ruta && esApto(v.revision));
  const huellas = await huellasDelBanco(supabase, aptosDelBanco as { origen: string; id_externo: string; archivo_ruta: string }[], leida.huellas ?? []);
  const banco = {
    // El mismo video guardado dos veces cuenta una.
    aptos: aptosDelBanco.length - huellas.repetidos,
    elegidos: (delBanco ?? []).filter((v) => v.elegido).length,
    noAptos: (delBanco ?? []).filter((v) => v.revision === "no_apto").length,
  };
  const enBanco = new Set((delBanco ?? []).map((v) => `${v.origen}:${v.id_externo}`));
  const c: Contexto = { supabase, id, foto, banco, huellas: huellas.lista, autor: leida.pedidaPor, pedido: pedidoBusquedaVideo(leida.terminos.producto, !!foto, !!leida.terminos.marcaLibre) };
  const cola = leida.cola.filter((v) => !enBanco.has(claveVideo(v)));
  let hechos = 0;
  let pausa: string | null = null;
  // Las escrituras van en fila: cada una parte de la anterior. Si una falla, alguien la detuvo o empezó otra: se deja todo como está.
  let turnos = Promise.resolve();
  const anotar = (cambio: (b: BusquedaVideos) => BusquedaVideos) =>
    (turnos = turnos.then(async () => {
      if (actual) actual = await escribir(supabase, id, actual.rev, cambio(actual));
    }));

  await Promise.all(
    Array.from({ length: A_LA_VEZ }, async () => {
      while (actual && !pausa && cola.length && banco.aptos < VIDEOS_MAX_TEST && Date.now() - inicio < limiteMs - POR_VIDEO_MS) {
        const v = cola.shift() as VideoLeido;
        const clave = claveVideo(v);
        try {
          const h = await trabajarVideo(c, v);
          hechos++;
          await anotar((b) => ({ ...b, turnoHasta: turno(), cola: b.cola.filter((x) => claveVideo(x) !== clave), hechos: [...b.hechos, { clave, ...h }], huellas: c.huellas }));
        } catch (e) {
          if (e instanceof Pausa) pausa = e.message;
          else {
            hechos++;
            await anotar((b) => ({ ...b, cola: b.cola.filter((x) => claveVideo(x) !== clave), hechos: [...b.hechos, { clave, resultado: "error", motivo: "Falló al revisarlo." }] }));
          }
        }
      }
    }),
  );
  const completo = banco.aptos >= VIDEOS_MAX_TEST;
  const vencida = Date.now() - Date.parse(leida.pedidaEn) > VENCE_MS;
  const termino = completo || (!cola.length && !pausa) || vencida;
  await anotar((b) => ({
    ...b,
    turnoHasta: null,
    pausa: termino ? null : pausa,
    ...(termino ? { estado: "lista" as const, cola: [], fin: completo ? "completa" : vencida ? "vencida" : "sin_mas" } : {}),
  }));
  return { hechos, termino: termino && !!actual };
}

/** Lo que quedó a medias (se cerró la página o se acabó el tiempo): lo retoma el cron de Testing Lab. */
export async function avanzarBusquedasPendientes(supabase: SupabaseClient, { limiteMs }: { limiteMs: number }): Promise<{ productos: number; videos: number }> {
  const inicio = Date.now();
  const { data, error } = await supabase.from(SELECCION).select("id").eq(`${COLUMNA}->>estado`, "procesando").order("numero").limit(20);
  if (error || !data?.length) return { productos: 0, videos: 0 };
  let videos = 0;
  let productos = 0;
  for (const f of data) {
    const queda = limiteMs - (Date.now() - inicio);
    if (queda < POR_VIDEO_MS) break;
    const r = await avanzarBusqueda(supabase, f.id as string, { limiteMs: queda });
    videos += r.hechos;
    if (r.hechos) productos++;
  }
  return { productos, videos };
}
