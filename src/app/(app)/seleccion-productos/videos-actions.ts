"use server";

import { claveLimite, DEMASIADAS_ACCIONES, limitar, LIMITES } from "@/lib/seguridad/limite";
import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModulo, requireModuloEscritura } from "@/lib/auth";
import { SIN_ACCESO_PAIS } from "@/lib/seguridad/pais-acceso";
import { filaDePaisPermitida } from "@/lib/seguridad/fila-pais";
import { createServiceClient } from "@/lib/supabase/server";
import { bajarVideo } from "@/lib/testing/bajar-video";
import { analizarVideoConGemini } from "@/lib/meta-ads/gemini-video";
import { ETIQUETA_ORIGEN, validarSenales, validarVideoLeido, VIDEOS_MAX_TEST, type OrigenVideo } from "@/lib/testing/banco-videos";
import { cortarFinal, DURACION_MIN_CORTE, MARGEN_CORTE, segundoDeCorte } from "@/lib/testing/cortar-video";
import { esApto, hallazgosGuardados, leerRevision, leerSoloGancho, pedidoGanchoVideo, pedidoRevisionVideo, textoHallazgo, type GanchoVideo, type Hallazgo, type RevisionVideo } from "@/lib/testing/revision-video";
import { cargarSenalesDeVentas } from "@/lib/testing/senales-ventas-datos";
import { recomendarGanchos, type RecomendacionDeGanchos } from "@/lib/testing/senales-ventas";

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
const FALTA_1030 = "Falta correr la migración 1030 (revisión de videos).";
const falta1030 = (m: string | undefined) => /revision|hallazgos|revisado/i.test(m ?? "");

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
  /** La revisión antes del test (migración 1030): null = sin revisar. */
  revision: RevisionVideo | null;
  hallazgos: Hallazgo[];
  revisionError: string | null;
  revisadoPor: string | null;
  /** El gancho de sus primeros segundos (migración 1216): null = todavía sin clasificar. */
  ganchoTipo: string | null;
  ganchoTexto: string | null;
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
export async function guardarVideoBanco(seleccionId: string, crudo: unknown): Promise<{ ok: true; id: string; sinArchivo: string | null } | { repetido: true } | { error: string }> {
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

  const { data: nuevo, error } = await supabase.from(TABLA).insert({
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
  }).select("id").single();
  if (error || !nuevo) {
    if (archivoRuta) await supabase.storage.from(BUCKET).remove([archivoRuta]);
    if (error?.code === "23505") return { repetido: true };
    return { error: faltaMigracion(error?.message) ? FALTA_1022 : "No se pudo guardar el video." };
  }
  return { ok: true, id: nuevo.id, sinArchivo };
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
  const BASE = "id, origen, url_origen, anunciante, activo_desde, anuncios_mismo_contenido, vistas, duracion_seg, archivo_ruta, error, elegido, creado_en";
  const pedir = (campos: string) => supabase.from(TABLA).select(campos).eq("seleccion_id", seleccionId).order("elegido", { ascending: false }).order("creado_en", { ascending: false }).limit(200);
  // Sin la migración 1030 los videos se ven igual, todos sin revisar.
  // Sin la migración 1216 los videos se ven sin gancho; sin la 1030, también sin revisión.
  let r = await pedir(`${BASE}, revision, hallazgos, revision_error, revisado_por_nombre, gancho_tipo, gancho_texto`);
  if (r.error && /gancho/i.test(r.error.message)) r = await pedir(`${BASE}, revision, hallazgos, revision_error, revisado_por_nombre`);
  if (r.error && falta1030(r.error.message)) r = await pedir(BASE);
  const { error } = r;
  const data = r.data as unknown as FilaVideo[] | null;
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
      revision: (v.revision ?? null) as RevisionVideo | null,
      hallazgos: hallazgosGuardados(v.hallazgos),
      revisionError: v.revision_error ?? null,
      revisadoPor: v.revisado_por_nombre ?? null,
      ganchoTipo: v.gancho_tipo ?? null,
      ganchoTexto: v.gancho_texto ?? null,
    })),
  };
}

interface FilaVideo {
  id: string;
  origen: string;
  url_origen: string | null;
  anunciante: string | null;
  activo_desde: string | null;
  anuncios_mismo_contenido: number | null;
  vistas: number | string | null;
  duracion_seg: number | null;
  archivo_ruta: string | null;
  error: string | null;
  elegido: boolean;
  creado_en: string;
  revision?: string | null;
  hallazgos?: unknown;
  revision_error?: string | null;
  revisado_por_nombre?: string | null;
  gancho_tipo?: string | null;
  gancho_texto?: string | null;
}

async function videoPermitido(permitidos: string[] | null, id: string) {
  if (typeof id !== "string" || !UUID.test(id)) return null;
  const supabase = createServiceClient();
  const r1 = await supabase.from(TABLA).select("id, seleccion_id, origen, anunciante, archivo_ruta, elegido, revision").eq("id", id).maybeSingle();
  const r = r1.error && falta1030(r1.error.message) ? await supabase.from(TABLA).select("id, seleccion_id, origen, anunciante, archivo_ruta, elegido").eq("id", id).maybeSingle() : r1;
  const data = r.data as { id: string; seleccion_id: string; origen: string; anunciante: string | null; archivo_ruta: string | null; elegido: boolean; revision?: string | null } | null;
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
    if (!esApto(v.revision)) return { error: v.revision === "no_apto" ? "Este video no es apto: nombra un país, una oferta o algo de otra tienda." : "Primero hay que revisar el video." };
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

/**
 * Revisa un video antes del test (15 dic 2026, pedido de Hernán): Gemini lo mira entero y anota si nombra un país o ciudad,
 * muestra un precio u oferta, o da el contacto o la marca de otra tienda. Sin hallazgos queda «apto»; con alguno, «no apto» y,
 * si estaba elegido, deja de ir al test. Uno por llamada (tarda de 20 a 60 segundos).
 */
export async function revisarVideoBanco(id: string): Promise<{ revision: RevisionVideo; hallazgos: Hallazgo[]; gancho: GanchoVideo | null } | { error: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  const v = await videoPermitido(usuario.paisesPermitidos, id);
  if (!v) return { error: "El video ya no existe." };
  if (!v.archivo_ruta) return { error: "Este video no tiene archivo: no se puede revisar." };
  if (!(await limitar(claveLimite("leer-video-ia", usuario.id), LIMITES.leerVideoIa))) return { error: DEMASIADAS_ACCIONES };
  const supabase = createServiceClient();
  const [{ data: archivo, error: errorArchivo }, { data: producto }] = await Promise.all([
    supabase.storage.from(BUCKET).download(v.archivo_ruta),
    supabase.from(SELECCION).select("nombre").eq("id", v.seleccion_id).maybeSingle(),
  ]);
  if (errorArchivo || !archivo) return { error: "No se pudo abrir el archivo del video." };
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  const contexto = { operacion: "revision_video_test", modulo: MODULO, usuario: { id: usuario.id, nombre: usuario.nombre, email: usuario.email }, referencia: id };
  const pedido = pedidoRevisionVideo(producto?.nombre ?? null);
  const tipo = archivo.type?.startsWith("video/") ? archivo.type : "video/mp4";
  let respuesta = await analizarVideoConGemini(bytes, tipo, pedido, contexto);
  let leida = "texto" in respuesta ? leerRevision(respuesta.texto) : null;
  // Una respuesta que no se entiende se pide otra vez, con otra temperatura.
  if (!leida && "texto" in respuesta) {
    respuesta = await analizarVideoConGemini(bytes, tipo, pedido, contexto, 0.5);
    leida = "texto" in respuesta ? leerRevision(respuesta.texto) : null;
  }
  if (!leida) {
    const motivo = "error" in respuesta ? respuesta.error : "La IA no contestó en el formato esperado.";
    const { error } = await supabase.from(TABLA).update({ revision_error: motivo.slice(0, 300) }).eq("id", id);
    if (error && falta1030(error.message)) return { error: FALTA_1030 };
    return { error: motivo };
  }
  const cambios: Record<string, unknown> = { revision: leida.revision, hallazgos: leida.hallazgos, revisado_en: new Date().toISOString(), revision_error: null, revisado_por_nombre: null };
  if (leida.revision === "no_apto" && v.elegido) cambios.elegido = false;
  // El gancho (migración 1216): si la columna no existe todavía, la revisión se guarda igual, sin él.
  let { error } = await supabase.from(TABLA).update({ ...cambios, ...(leida.gancho ? { gancho_tipo: leida.gancho.tipo, gancho_texto: leida.gancho.texto } : {}) }).eq("id", id);
  if (error && /gancho/i.test(error.message)) ({ error } = await supabase.from(TABLA).update(cambios).eq("id", id));
  if (error) return { error: falta1030(error.message) ? FALTA_1030 : "No se pudo guardar la revisión." };
  if (leida.revision === "no_apto") {
    await registrarAuditoria({
      accion: "revisar_video_seleccion",
      entidad: SELECCION,
      entidadId: v.seleccion_id,
      detalle: `Video de ${ETIQUETA_ORIGEN[v.origen as OrigenVideo] ?? v.origen}${v.anunciante ? ` (${v.anunciante})` : ""} no apto: ${leida.hallazgos.slice(0, 3).map(textoHallazgo).join(" · ")}${v.elegido ? " · ya no va al test" : ""}`,
    });
  }
  revalidatePath("/seleccion-productos");
  return { revision: leida.revision, hallazgos: leida.hallazgos, gancho: leida.gancho };
}

/**
 * Clasifica solo el gancho de un video que ya estaba revisado (23 dic 2026, pedido de Jhokser: el banco recomienda los ganchos que venden en el tipo del producto, y los videos revisados antes
 * no lo traían). Gemini mira el video y dice qué pasa en los primeros 3 segundos; no cambia si el video es apto. Uno por llamada.
 */
export async function clasificarGanchoVideoBanco(id: string): Promise<{ gancho: GanchoVideo } | { error: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  const v = await videoPermitido(usuario.paisesPermitidos, id);
  if (!v) return { error: "El video ya no existe." };
  if (!v.archivo_ruta) return { error: "Este video no tiene archivo: no se puede clasificar." };
  if (!(await limitar(claveLimite("leer-video-ia", usuario.id), LIMITES.leerVideoIa))) return { error: DEMASIADAS_ACCIONES };
  const supabase = createServiceClient();
  const [{ data: archivo, error: errorArchivo }, { data: producto }] = await Promise.all([
    supabase.storage.from(BUCKET).download(v.archivo_ruta),
    supabase.from(SELECCION).select("nombre").eq("id", v.seleccion_id).maybeSingle(),
  ]);
  if (errorArchivo || !archivo) return { error: "No se pudo abrir el archivo del video." };
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  const contexto = { operacion: "gancho_video_test", modulo: MODULO, usuario: { id: usuario.id, nombre: usuario.nombre, email: usuario.email }, referencia: id };
  const pedido = pedidoGanchoVideo(producto?.nombre ?? null);
  const tipo = archivo.type?.startsWith("video/") ? archivo.type : "video/mp4";
  let respuesta = await analizarVideoConGemini(bytes, tipo, pedido, contexto);
  let gancho = "texto" in respuesta ? leerSoloGancho(respuesta.texto) : null;
  if (!gancho && "texto" in respuesta) {
    respuesta = await analizarVideoConGemini(bytes, tipo, pedido, contexto, 0.5);
    gancho = "texto" in respuesta ? leerSoloGancho(respuesta.texto) : null;
  }
  if (!gancho) return { error: "error" in respuesta ? respuesta.error : "La IA no contestó en el formato esperado." };
  const { error } = await supabase.from(TABLA).update({ gancho_tipo: gancho.tipo, gancho_texto: gancho.texto }).eq("id", id);
  if (error) return { error: /gancho/i.test(error.message) ? "Falta correr la migración 1216 (gancho de los videos)." : "No se pudo guardar el gancho." };
  revalidatePath("/seleccion-productos");
  return { gancho };
}

/** Los ganchos que venden en el tipo del producto (y los que casi no), con lo que ya sabemos de campañas y tests; null si todavía no hay con qué decir algo. */
export async function ganchosRecomendados(seleccionId: string): Promise<RecomendacionDeGanchos | null> {
  const usuario = await requireModulo(MODULO);
  if (!(await seleccionPermitida(usuario.paisesPermitidos, seleccionId))) return null;
  const supabase = createServiceClient();
  const { data } = await supabase.from(SELECCION).select("nombre, categoria, pais_id").eq("id", seleccionId).maybeSingle();
  if (!data?.pais_id) return null;
  const senales = await cargarSenalesDeVentas(supabase, String(data.pais_id)).catch(() => null);
  return recomendarGanchos({ nombre: String(data.nombre ?? ""), categoria: (data.categoria as string | null) ?? null }, senales);
}

/** «Es apto igual»: alguien vio un video marcado como no apto y lo da por bueno (la IA se equivocó). Queda su nombre. */
export async function marcarVideoApto(id: string): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  const v = await videoPermitido(usuario.paisesPermitidos, id);
  if (!v) return { error: "El video ya no existe." };
  if (v.revision !== "no_apto") return { error: "Solo se marca a mano un video que la revisión dio por no apto." };
  const { error } = await createServiceClient().from(TABLA).update({ revision: "apto_a_mano", revisado_por_nombre: usuario.nombre, revisado_en: new Date().toISOString() }).eq("id", id);
  if (error) return { error: falta1030(error.message) ? FALTA_1030 : "No se pudo cambiar." };
  await registrarAuditoria({
    accion: "marcar_video_apto_seleccion",
    entidad: SELECCION,
    entidadId: v.seleccion_id,
    detalle: `Dio por apto a mano el video de ${ETIQUETA_ORIGEN[v.origen as OrigenVideo] ?? v.origen}${v.anunciante ? ` (${v.anunciante})` : ""}, que la revisión marcó como no apto`,
  });
  revalidatePath("/seleccion-productos");
  return {};
}

/**
 * «Cortar el final» (Hernán, 15 dic 2026): un video no apto porque termina con la oferta de otra tienda («envío gratis, pago contra
 * entrega, 50 %») no se descarta: se deja hasta un poco antes del primer hallazgo, sin recodificar, y queda sin revisar para que la
 * ficha lo revise otra vez. Solo si lo que queda dura 10 segundos o más.
 */
export async function cortarFinalVideoBanco(id: string): Promise<{ ok: true; duracionSeg: number } | { error: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  const v = await videoPermitido(usuario.paisesPermitidos, id);
  if (!v) return { error: "El video ya no existe." };
  if (!v.archivo_ruta) return { error: "Este video no tiene archivo: no se puede cortar." };
  if (v.revision !== "no_apto") return { error: "Solo se corta un video que la revisión dio por no apto." };
  const supabase = createServiceClient();
  const { data: fila } = await supabase.from(TABLA).select("hallazgos, duracion_seg").eq("id", id).maybeSingle();
  const hasta = segundoDeCorte(hallazgosGuardados(fila?.hallazgos), (fila?.duracion_seg as number | null) ?? null);
  if (hasta === null) return { error: `No se puede cortar: lo que encontró la revisión está antes del segundo ${DURACION_MIN_CORTE + MARGEN_CORTE} o no tiene segundo.` };
  const { data: archivo, error: errorArchivo } = await supabase.storage.from(BUCKET).download(v.archivo_ruta);
  if (errorArchivo || !archivo) return { error: "No se pudo abrir el archivo del video." };
  let cortado: { bytes: Uint8Array; duracionSeg: number };
  try {
    cortado = await cortarFinal(new Uint8Array(await archivo.arrayBuffer()), hasta);
  } catch (e) {
    return { error: e instanceof Error ? e.message.slice(0, 200) : "No se pudo cortar el video." };
  }
  const ruta = v.archivo_ruta.replace(/(-corte)?\.(mp4|webm)$/i, "") + "-corte.mp4";
  const subida = await supabase.storage.from(BUCKET).upload(ruta, cortado.bytes, { contentType: "video/mp4", upsert: true });
  if (subida.error) return { error: "No se pudo guardar el video cortado." };
  const { error } = await supabase
    .from(TABLA)
    .update({ archivo_ruta: ruta, tamano_bytes: cortado.bytes.byteLength, duracion_seg: cortado.duracionSeg, revision: null, hallazgos: null, revisado_en: null, revision_error: null, revisado_por_nombre: null })
    .eq("id", id);
  if (error) {
    if (ruta !== v.archivo_ruta) await supabase.storage.from(BUCKET).remove([ruta]);
    return { error: "No se pudo guardar el video cortado." };
  }
  if (ruta !== v.archivo_ruta) await supabase.storage.from(BUCKET).remove([v.archivo_ruta]);
  await registrarAuditoria({
    accion: "cortar_video_seleccion",
    entidad: SELECCION,
    entidadId: v.seleccion_id,
    detalle: `Cortó el final del video de ${ETIQUETA_ORIGEN[v.origen as OrigenVideo] ?? v.origen}${v.anunciante ? ` (${v.anunciante})` : ""}: queda hasta el segundo ${hasta} (${cortado.duracionSeg} s) para revisarlo otra vez`,
  });
  revalidatePath("/seleccion-productos");
  return { ok: true, duracionSeg: cortado.duracionSeg };
}
