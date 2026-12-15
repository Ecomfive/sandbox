"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModulo, requireModuloEscritura } from "@/lib/auth";
import { SIN_ACCESO_PAIS } from "@/lib/seguridad/pais-acceso";
import { filaDePaisPermitida } from "@/lib/seguridad/fila-pais";
import { createServiceClient } from "@/lib/supabase/server";
import { bajarVideo } from "@/lib/testing/bajar-video";
import { ETIQUETA_ORIGEN, validarSenales, validarVideoLeido, VIDEOS_MAX_TEST, type OrigenVideo } from "@/lib/testing/banco-videos";

/**
 * El banco de videos de Selección (14 dic 2026): guardar los videos que leyó el favorito «Guardar videos», verlos en la ficha,
 * elegir los que van al test y quitar los que no sirven. El archivo va al bucket privado `testing-videos`; se ve con un enlace
 * firmado de una hora. Cada acción revisa el país de la fila (con países limitados, solo los de la persona).
 */

const MODULO = "seleccion-productos";
const TABLA = "testing_videos";
const SELECCION = "wms_seleccion_productos";
const BUCKET = "testing-videos";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FALTA_1022 = "Falta correr la migración 1022 (banco de videos).";
const faltaMigracion = (m: string | undefined) => /testing_videos|ads_leido_en|ads_anunciantes|bucket/i.test(m ?? "");

export interface VideoBanco {
  id: string;
  origen: OrigenVideo;
  urlOrigen: string | null;
  anunciante: string | null;
  activoDesde: string | null;
  anunciosMismoContenido: number | null;
  vistas: number | null;
  duracionSeg: number | null;
  /** Enlace firmado (una hora) para verlo; null si no se pudo bajar el archivo. */
  url: string | null;
  error: string | null;
  elegido: boolean;
  creadoEn: string;
}

async function seleccionPermitida(permitidos: string[] | null, id: string): Promise<boolean> {
  if (typeof id !== "string" || !UUID.test(id)) return false;
  const supabase = createServiceClient();
  const { data } = await supabase.from(SELECCION).select("id").eq("id", id).maybeSingle();
  return !!data && (await filaDePaisPermitida(supabase, permitidos, SELECCION, id));
}

/** Los videos ya guardados de un producto («origen:id»), para no volver a guardarlos. */
export async function videosYaGuardados(seleccionId: string): Promise<{ claves: string[] } | { error: string }> {
  const usuario = await requireModulo(MODULO);
  if (!(await seleccionPermitida(usuario.paisesPermitidos, seleccionId))) return { error: SIN_ACCESO_PAIS };
  const { data, error } = await createServiceClient().from(TABLA).select("origen, id_externo").eq("seleccion_id", seleccionId);
  if (error) return { error: faltaMigracion(error.message) ? FALTA_1022 : "No se pudieron leer los videos guardados." };
  return { claves: (data ?? []).map((v) => `${v.origen}:${v.id_externo}`) };
}

/**
 * Guarda un video en el banco de un producto: lo baja de Meta o de TikTok y lo sube al bucket. Si no se puede bajar, queda el
 * enlace con el motivo (se ve en la ficha como «Sin archivo»). Un video ya guardado en ese producto no se repite. Uno por llamada,
 * para que la página muestre el avance y ninguna llamada pase del tiempo máximo.
 */
export async function guardarVideoBanco(seleccionId: string, crudo: unknown): Promise<{ ok: true; sinArchivo: string | null } | { repetido: true } | { error: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  if (!(await seleccionPermitida(usuario.paisesPermitidos, seleccionId))) return { error: SIN_ACCESO_PAIS };
  const v = validarVideoLeido(crudo);
  if (!v) return { error: "El video no es válido." };
  const supabase = createServiceClient();
  const ya = await supabase.from(TABLA).select("id").eq("seleccion_id", seleccionId).eq("origen", v.origen).eq("id_externo", v.idExterno).maybeSingle();
  if (ya.error) return { error: faltaMigracion(ya.error.message) ? FALTA_1022 : "No se pudo revisar el banco." };
  if (ya.data) return { repetido: true };

  let archivoRuta: string | null = null;
  let tamano: number | null = null;
  let sinArchivo: string | null = null;
  let extra: { vistas: number | null; duracionSeg: number | null; autor: string | null } = { vistas: null, duracionSeg: null, autor: null };
  try {
    const b = await bajarVideo(v);
    extra = b;
    const ruta = `${seleccionId}/${v.origen}-${v.idExterno}.${b.tipo === "video/webm" ? "webm" : "mp4"}`;
    const subida = await supabase.storage.from(BUCKET).upload(ruta, b.bytes, { contentType: b.tipo, upsert: true });
    if (subida.error) {
      if (faltaMigracion(subida.error.message)) return { error: FALTA_1022 };
      sinArchivo = "No se pudo guardar el archivo.";
    } else {
      archivoRuta = ruta;
      tamano = b.bytes.byteLength;
    }
  } catch (e) {
    sinArchivo = e instanceof Error ? e.message.slice(0, 200) : "No se pudo bajar el video.";
  }

  const { error } = await supabase.from(TABLA).insert({
    seleccion_id: seleccionId,
    origen: v.origen,
    id_externo: v.idExterno,
    url_origen: v.urlOrigen,
    anunciante: v.anunciante ?? extra.autor,
    activo_desde: v.activoDesde,
    anuncios_mismo_contenido: v.anunciosMismoContenido,
    vistas: extra.vistas,
    duracion_seg: v.duracionSeg ?? extra.duracionSeg,
    archivo_ruta: archivoRuta,
    tamano_bytes: tamano,
    error: sinArchivo,
    creado_por: usuario.id,
    creado_por_nombre: usuario.nombre,
  });
  if (error) {
    if (archivoRuta) await supabase.storage.from(BUCKET).remove([archivoRuta]);
    if (error.code === "23505") return { repetido: true };
    return { error: faltaMigracion(error.message) ? FALTA_1022 : "No se pudo guardar el video." };
  }
  return { ok: true, sinArchivo };
}

/**
 * Cierra un guardado: deja en la fila de Selección las señales de la página de Ads Library (cuántos anunciantes y cuántos días
 * lleva el anuncio más viejo, para la probabilidad de winner) y anota en su actividad cuántos videos llegaron.
 */
export async function cerrarGuardadoVideos(seleccionId: string, resumen: { origen: unknown; guardados: unknown; sinArchivo: unknown; senales: unknown }): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  if (!(await seleccionPermitida(usuario.paisesPermitidos, seleccionId))) return { error: SIN_ACCESO_PAIS };
  const origen = resumen.origen === "tiktok" ? "tiktok" : "ads_library";
  const n = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x <= 1000 ? x : 0);
  const guardados = n(resumen.guardados);
  const sinArchivo = n(resumen.sinArchivo);
  const senales = origen === "ads_library" ? validarSenales(resumen.senales) : null;
  const supabase = createServiceClient();
  if (senales) {
    const { error } = await supabase
      .from(SELECCION)
      .update({ ads_anunciantes: senales.anunciantes, ads_dias_max: senales.diasMax, ads_resultados: senales.resultados, ads_leido_en: new Date().toISOString() })
      .eq("id", seleccionId);
    if (error) return { error: faltaMigracion(error.message) ? FALTA_1022 : "No se pudieron guardar las señales de Ads Library." };
  }
  if (guardados > 0 || senales) {
    await registrarAuditoria({
      accion: "guardar_videos_seleccion",
      entidad: SELECCION,
      entidadId: seleccionId,
      detalle: [
        `${guardados} ${guardados === 1 ? "video" : "videos"} de ${ETIQUETA_ORIGEN[origen]} al banco`,
        sinArchivo ? `${sinArchivo} sin archivo` : null,
        senales ? `Ads Library: ${senales.anunciantes} anunciantes${senales.diasMax !== null ? `, el anuncio más viejo con ${senales.diasMax} días` : ""}` : null,
      ]
        .filter(Boolean)
        .join(" · "),
    });
  }
  revalidatePath("/seleccion-productos");
  return {};
}

/** Los videos del banco de un producto, del más nuevo al más viejo, con su enlace para verlos. */
export async function videosDeSeleccion(seleccionId: string): Promise<{ videos: VideoBanco[] } | { error: string }> {
  const usuario = await requireModulo(MODULO);
  if (!(await seleccionPermitida(usuario.paisesPermitidos, seleccionId))) return { error: SIN_ACCESO_PAIS };
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from(TABLA)
    .select("id, origen, url_origen, anunciante, activo_desde, anuncios_mismo_contenido, vistas, duracion_seg, archivo_ruta, error, elegido, creado_en")
    .eq("seleccion_id", seleccionId)
    .order("elegido", { ascending: false })
    .order("creado_en", { ascending: false })
    .limit(200);
  if (error) return { error: faltaMigracion(error.message) ? FALTA_1022 : "No se pudieron leer los videos." };
  const rutas = (data ?? []).map((v) => v.archivo_ruta).filter((r): r is string => !!r);
  const firmadas = new Map<string, string>();
  if (rutas.length) {
    const f = await supabase.storage.from(BUCKET).createSignedUrls(rutas, 3600);
    for (const x of f.data ?? []) if (x.path && x.signedUrl) firmadas.set(x.path, x.signedUrl);
  }
  return {
    videos: (data ?? []).map((v) => ({
      id: v.id,
      origen: v.origen as OrigenVideo,
      urlOrigen: v.url_origen,
      anunciante: v.anunciante,
      activoDesde: v.activo_desde,
      anunciosMismoContenido: v.anuncios_mismo_contenido,
      vistas: v.vistas === null ? null : Number(v.vistas),
      duracionSeg: v.duracion_seg,
      url: v.archivo_ruta ? (firmadas.get(v.archivo_ruta) ?? null) : null,
      error: v.error,
      elegido: v.elegido,
      creadoEn: v.creado_en,
    })),
  };
}

async function videoPermitido(permitidos: string[] | null, id: string) {
  if (typeof id !== "string" || !UUID.test(id)) return null;
  const { data } = await createServiceClient().from(TABLA).select("id, seleccion_id, origen, anunciante, archivo_ruta, elegido").eq("id", id).maybeSingle();
  if (!data || !(await filaDePaisPermitida(createServiceClient(), permitidos, SELECCION, data.seleccion_id))) return null;
  return data;
}

/** «Usar en el test»: marca o desmarca un video para el test del producto. */
export async function elegirVideoBanco(id: string, elegido: boolean): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  const v = await videoPermitido(usuario.paisesPermitidos, id);
  if (!v) return { error: "El video ya no existe." };
  if (v.elegido === !!elegido) return {};
  if (elegido) {
    if (!v.archivo_ruta) return { error: "Este video no tiene archivo: no puede ir al test." };
    const { count } = await createServiceClient().from(TABLA).select("id", { count: "exact", head: true }).eq("seleccion_id", v.seleccion_id).eq("elegido", true);
    if ((count ?? 0) >= VIDEOS_MAX_TEST) return { error: `Ya hay ${VIDEOS_MAX_TEST} elegidos: quita uno para elegir otro.` };
  }
  const { error } = await createServiceClient().from(TABLA).update({ elegido: !!elegido }).eq("id", id);
  if (error) return { error: "No se pudo cambiar." };
  await registrarAuditoria({
    accion: elegido ? "elegir_video_seleccion" : "quitar_eleccion_video_seleccion",
    entidad: SELECCION,
    entidadId: v.seleccion_id,
    detalle: `${elegido ? "Eligió para el test" : "Ya no va al test"} el video de ${ETIQUETA_ORIGEN[v.origen as OrigenVideo] ?? v.origen}${v.anunciante ? ` (${v.anunciante})` : ""}`,
  });
  revalidatePath("/seleccion-productos");
  return {};
}

/** Quita un video del banco (y su archivo): uno que no sirve o que se guardó en el producto equivocado. */
export async function quitarVideoBanco(id: string): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  const v = await videoPermitido(usuario.paisesPermitidos, id);
  if (!v) return { error: "El video ya no existe." };
  const supabase = createServiceClient();
  const { error } = await supabase.from(TABLA).delete().eq("id", id);
  if (error) return { error: "No se pudo quitar." };
  if (v.archivo_ruta) await supabase.storage.from(BUCKET).remove([v.archivo_ruta]);
  await registrarAuditoria({
    accion: "quitar_video_seleccion",
    entidad: SELECCION,
    entidadId: v.seleccion_id,
    detalle: `Quitó del banco el video de ${ETIQUETA_ORIGEN[v.origen as OrigenVideo] ?? v.origen}${v.anunciante ? ` (${v.anunciante})` : ""}`,
  });
  revalidatePath("/seleccion-productos");
  return {};
}
