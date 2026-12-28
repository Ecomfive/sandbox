"use server";

import { claveLimite, DEMASIADAS_ACCIONES, limitar, LIMITES } from "@/lib/seguridad/limite";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModulo, requireModuloEscritura } from "@/lib/auth";
import { filaDePaisPermitida } from "@/lib/seguridad/fila-pais";
import { SIN_ACCESO_PAIS } from "@/lib/seguridad/pais-acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { validarSenales, validarVideoLeido, type SenalesAds, type VideoLeido } from "@/lib/testing/banco-videos";
import { armarCola, esBusqueda, resumirBusqueda, validarTerminos, type BusquedaVideos, type ResumenBusqueda, type TerminosVideos } from "@/lib/testing/buscar-videos";
import { avanzarBusqueda, FALTA_1220, falta1220, proponerTerminos } from "@/lib/testing/buscar-videos-servidor";

// «Buscar 10 videos» de Selección (24 dic 2026): el navegador pide las palabras, la extensión lee las búsquedas y aquí se crea la búsqueda; el
// servidor la trabaja después de contestar (`after`) y, si no alcanza el tiempo, sigue con la próxima consulta de la ficha o con el cron.

const MODULO = "seleccion-productos";
const TABLA = "wms_seleccion_productos";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Lo que trabaja cada vuelta: la página que la llama tiene 300 segundos en total. */
const VUELTA_MS = 270_000;

async function leer(permitidos: string[] | null, id: string) {
  if (typeof id !== "string" || !UUID.test(id)) return { error: "El producto no es válido." } as const;
  const supabase = createServiceClient();
  if (!(await filaDePaisPermitida(supabase, permitidos, TABLA, id))) return { error: SIN_ACCESO_PAIS } as const;
  const { data, error } = await supabase.from(TABLA).select("id, nombre, foto_url, estado, videos_busqueda").eq("id", id).maybeSingle();
  if (error) return { error: falta1220(error.message) ? FALTA_1220 : "No se pudo leer el producto." } as const;
  if (!data) return { error: "El producto ya no existe." } as const;
  return { supabase, fila: data, busqueda: esBusqueda(data.videos_busqueda) ? data.videos_busqueda : null } as const;
}

/** Con qué palabras buscar este producto (la IA lee su nombre y su foto). */
export async function prepararBusquedaVideos(id: string, marcaLibre: boolean): Promise<{ terminos: TerminosVideos } | { error: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  const r = await leer(usuario.paisesPermitidos, id);
  if ("error" in r) return { error: r.error as string };
  if (r.busqueda?.estado === "procesando") return { error: "Ya se están revisando los videos de este producto." };
  if (!(await limitar(claveLimite("buscar-videos-palabras", usuario.id), LIMITES.buscarVideos))) return { error: DEMASIADAS_ACCIONES };
  return { terminos: await proponerTerminos(r.fila.nombre as string, r.fila.foto_url as string | null, usuario, marcaLibre === true) };
}

/** Recibe lo que leyó la extensión, arma la cola y arranca la revisión. Lo ya guardado o descartado antes no se repite. */
export async function crearBusquedaVideos(id: string, datos: { terminos: unknown; videos: unknown; senales: unknown; avisos: unknown }): Promise<{ resumen: ResumenBusqueda } | { error: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  const r = await leer(usuario.paisesPermitidos, id);
  if ("error" in r) return { error: r.error as string };
  if (r.busqueda?.estado === "procesando") return { error: "Ya se están revisando los videos de este producto." };
  if (!(await limitar(claveLimite("buscar-videos", usuario.id), LIMITES.buscarVideos))) return { error: DEMASIADAS_ACCIONES };
  const { supabase } = r;
  const terminos = validarTerminos(datos?.terminos, r.fila.nombre as string);
  const videos = (Array.isArray(datos?.videos) ? datos.videos.slice(0, 400) : []).map(validarVideoLeido).filter((v): v is VideoLeido => !!v);
  const avisos = (Array.isArray(datos?.avisos) ? datos.avisos : []).filter((a): a is string => typeof a === "string").map((a) => a.slice(0, 200)).slice(0, 6);
  const senales: SenalesAds | null = validarSenales(datos?.senales);
  const { data: delBanco, error: errBanco } = await supabase.from("testing_videos").select("origen, id_externo").eq("seleccion_id", id).limit(1000);
  if (errBanco) return { error: "No se pudo leer el banco de videos." };
  // Al marcar «La marca no importa», lo que se descartó por ser otro producto se mira otra vez.
  const otraVez = !!terminos.marcaLibre && !r.busqueda?.terminos.marcaLibre;
  const vistosAntes = [...new Set([...(r.busqueda?.vistosAntes ?? []), ...(r.busqueda?.hechos ?? []).filter((h) => h.resultado !== "error" && h.resultado !== "sin_archivo" && !(otraVez && h.resultado === "otro_producto")).map((h) => h.clave)])].slice(-500);
  const vistos = new Set([...vistosAntes, ...(delBanco ?? []).map((v) => `${v.origen}:${v.id_externo}`)]);
  const ahora = new Date();
  const cola = armarCola(videos, terminos.producto, vistos, ahora.toISOString().slice(0, 10));
  const unicos = (o: string) => new Set(videos.filter((v) => v.origen === o).map((v) => v.idExterno)).size;
  const busqueda: BusquedaVideos = {
    v: 1,
    rev: randomUUID(),
    estado: cola.length ? "procesando" : "lista",
    pedidaEn: ahora.toISOString(),
    pedidaPor: { id: usuario.id, nombre: usuario.nombre },
    terminos,
    leidos: { ads_library: unicos("ads_library"), tiktok: unicos("tiktok") },
    avisos,
    cola,
    hechos: [],
    huellas: r.busqueda?.huellas ?? [],
    vistosAntes,
    turnoHasta: null,
    pausa: null,
    fin: cola.length ? null : "sin_videos",
  };
  const { error } = await supabase
    .from(TABLA)
    .update({ videos_busqueda: busqueda, ...(senales ? { ads_anunciantes: senales.anunciantes, ads_dias_max: senales.diasMax, ads_resultados: senales.resultados, ads_leido_en: ahora.toISOString() } : {}) })
    .eq("id", id);
  if (error) return { error: falta1220(error.message) ? FALTA_1220 : "No se pudo guardar la búsqueda." };
  await registrarAuditoria({
    accion: "buscar_videos_seleccion",
    entidad: TABLA,
    entidadId: id,
    detalle: `Buscó videos de «${terminos.producto}»: ${busqueda.leidos.ads_library} en Ads Library y ${busqueda.leidos.tiktok} en TikTok, ${cola.length} por revisar`,
  });
  if (cola.length) after(() => avanzarBusqueda(createServiceClient(), id, { limiteMs: VUELTA_MS }).catch((e) => console.error("[videos]", e instanceof Error ? e.message : e)));
  revalidatePath("/seleccion-productos");
  return { resumen: resumirBusqueda(busqueda) };
}

/** Cómo va la búsqueda de un producto (null si nunca se buscó). Si quedó a medias y nadie la trabaja, la retoma. */
export async function estadoBusquedaVideos(id: string): Promise<{ resumen: ResumenBusqueda | null } | { error: string }> {
  const usuario = await requireModulo(MODULO);
  const r = await leer(usuario.paisesPermitidos, id);
  if ("error" in r) return r.error === FALTA_1220 ? { resumen: null } : { error: r.error as string };
  const b = r.busqueda;
  if (!b) return { resumen: null };
  const libre = !b.turnoHasta || Date.parse(b.turnoHasta) < Date.now();
  // En pausa (la IA sin crédito) no se insiste desde aquí: la retoma el cron.
  if (b.estado === "procesando" && libre && !b.pausa && !usuario.modulosSoloLectura.includes(MODULO))
    after(() => avanzarBusqueda(createServiceClient(), id, { limiteMs: VUELTA_MS }).catch((e) => console.error("[videos]", e instanceof Error ? e.message : e)));
  return { resumen: resumirBusqueda(b) };
}

/** «Detener»: deja lo que ya se guardó y no revisa más. */
export async function detenerBusquedaVideos(id: string): Promise<{ resumen: ResumenBusqueda | null } | { error: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  const r = await leer(usuario.paisesPermitidos, id);
  if ("error" in r) return { error: r.error as string };
  if (!r.busqueda || r.busqueda.estado !== "procesando") return { resumen: r.busqueda ? resumirBusqueda(r.busqueda) : null };
  // Con otra `rev`, quien la estaba trabajando ya no puede escribir encima.
  const parada: BusquedaVideos = { ...r.busqueda, rev: randomUUID(), estado: "lista", cola: [], turnoHasta: null, pausa: null, fin: "detenida" };
  const { error } = await r.supabase.from(TABLA).update({ videos_busqueda: parada }).eq("id", id);
  if (error) return { error: "No se pudo detener." };
  revalidatePath("/seleccion-productos");
  return { resumen: resumirBusqueda(parada) };
}
