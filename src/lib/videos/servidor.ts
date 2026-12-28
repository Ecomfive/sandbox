// El trabajo del Generador de videos: recoge lo que terminó la nube, pone en marcha lo que está en cola sin pasar los topes y guarda cada archivo. Solo servidor.
// Lo llaman el cron `generador-videos` y las acciones que ponen algo en cola; un turno en la base evita que dos lo hagan a la vez.

import type Anthropic from "@anthropic-ai/sdk";
import type { SupabaseClient } from "@supabase/supabase-js";
import { registrarConsumo } from "@/lib/ia/consumo";
import { detectarImagen } from "@/lib/seguridad/imagen";
import { detectarVideo } from "@/lib/seguridad/video";
import { decidir, EN_LA_COMPUTADORA, encargoCorreccion, encargoEstudio, encargoVideo, leerFicha, leerResultado, MODELO_VIDEOS, pasoDeEventos, type EstiloEncargo } from "./encargo";
import { abrirSesion, AperturaDudosa, bajarArchivo, clienteClaude, cortarSesion, esDelEncargo, esPasajero, mensajeDeError, mirarSesion, negarPermisos, prepararNube, SIN_CLAVE, type Adjunto, type ArchivoSalida, type DatosNube } from "./nube";
import type { Hace } from "./puente";
import { BUCKET_VIDEOS, cabeEnElMes, ES_BASE, ESTILOS_BASE, frasesDe, gastoDelMes, inicioDeMes, REGLAS_BASE, topeDeCorreccion, type Trabajo } from "./videos";

export const FALTA_1235 = "Falta correr en Supabase la migración 1235 (Generador de videos).";
/** Lo que se paga como mucho por estudiar un video de ejemplo. */
export const TOPE_ESTUDIO = 3;
const MB = 1024 * 1024;
const TURNO_MS = 5 * 60_000;

export interface Ajustes {
  id: string;
  tope_mes_usd: number;
  tope_video_usd: number;
  en_paralelo: number;
  nube: DatosNube;
  aviso: string | null;
}

/** La fila de ajustes del espacio. La primera vez la crea, con las cuatro animaciones y las reglas de base. `null` si falta la migración. */
export async function leerAjustes(supabase: SupabaseClient): Promise<Ajustes | null> {
  const leer = () => supabase.from("gv_ajustes").select("id, tope_mes_usd, tope_video_usd, en_paralelo, nube, aviso").limit(1).maybeSingle();
  const { data, error } = await leer();
  if (error) return null;
  if (data) return ajustes(data);
  const { error: e2 } = await supabase.from("gv_ajustes").insert({ unica: true });
  // 23505: otra persona la creó en este mismo momento, y también puso lo de base.
  if (e2 && e2.code !== "23505") return null;
  if (!e2) {
    await supabase.from("gv_estilos").insert(ESTILOS_BASE.map((e) => ({ clave: e.clave, nombre: e.nombre, descripcion: e.descripcion, base: e.clave })));
    await supabase.from("gv_reglas").insert(REGLAS_BASE.map((texto) => ({ texto, origen: "base" })));
  }
  const { data: nueva } = await leer();
  return nueva ? ajustes(nueva) : null;
}
const ajustes = (d: Record<string, unknown>): Ajustes => ({ id: String(d.id), tope_mes_usd: Number(d.tope_mes_usd), tope_video_usd: Number(d.tope_video_usd), en_paralelo: Number(d.en_paralelo), nube: (d.nube && typeof d.nube === "object" ? d.nube : {}) as DatosNube, aviso: typeof d.aviso === "string" ? d.aviso : null });

export async function gastoActual(supabase: SupabaseClient): Promise<{ gastado: number; comprometido: number }> {
  const [{ data: mes }, { data: activos }] = await Promise.all([
    supabase.from("gv_trabajos").select("id, estado, tope_usd, costo_usd").gte("creado_en", inicioDeMes(new Date())).limit(5000),
    supabase.from("gv_trabajos").select("id, estado, tope_usd, costo_usd").eq("estado", "activo").limit(200),
  ]);
  // Uno que empezó el mes pasado y sigue en marcha también gasta este mes.
  const todos = new Map<string, Trabajo>();
  for (const t of [...(mes ?? []), ...(activos ?? [])]) todos.set(t.id as string, t as unknown as Trabajo);
  return gastoDelMes([...todos.values()]);
}

export async function reglasActivas(supabase: SupabaseClient): Promise<string[]> {
  const { data } = await supabase.from("gv_reglas").select("texto").eq("activa", true).order("creado_en").limit(60);
  return (data ?? []).map((r) => r.texto as string);
}

export type FilaTrabajo = { id: string; tipo: "ideas" | "video" | "correccion" | "estudio"; video_id: string | null; estilo_id: string | null; sesion_id: string | null; creado_en: string; creado_por: string | null; hace?: Hace };
export interface Avance {
  terminados: number;
  empezados: number;
  enMarcha: number;
  aviso?: string;
}

/** Un paso de todo lo pendiente de la nube (lo de una computadora lo lleva `puente-servidor.ts`). Barato cuando no hay nada: tres consultas. */
export async function avanzarVideos(supabase: SupabaseClient, limiteMs = 240_000): Promise<Avance> {
  const nada: Avance = { terminados: 0, empezados: 0, enMarcha: 0 };
  const inicio = Date.now();
  const [{ count: activos, error }, { count: cola }, { count: estudios }] = await Promise.all([
    supabase.from("gv_trabajos").select("id", { count: "exact", head: true }).eq("estado", "activo").eq("hace", "nube"),
    supabase.from("gv_videos").select("id", { count: "exact", head: true }).eq("estado", "en_cola").eq("hace", "nube"),
    supabase.from("gv_estilos").select("id", { count: "exact", head: true }).eq("estado", "estudiando"),
  ]);
  if (error || !((activos ?? 0) + (cola ?? 0) + (estudios ?? 0))) return nada;
  const a = await leerAjustes(supabase);
  if (!a) return nada;
  const ahora = new Date();
  const { data: turno } = await supabase.from("gv_ajustes").update({ turno_hasta: new Date(ahora.getTime() + TURNO_MS).toISOString() }).eq("id", a.id).lt("turno_hasta", ahora.toISOString()).select("id");
  if (!turno?.length) return { ...nada, enMarcha: activos ?? 0 };
  let aviso: string | undefined;
  try {
    const cliente = await clienteClaude();
    const r: Avance = { ...nada, enMarcha: activos ?? 0 };
    if (!cliente) {
      aviso = SIN_CLAVE;
      return { ...r, aviso };
    }
    const { data: filas } = await supabase.from("gv_trabajos").select("id, tipo, video_id, estilo_id, sesion_id, creado_en, creado_por").eq("estado", "activo").eq("hace", "nube").neq("tipo", "ideas").order("creado_en").limit(20);
    for (const t of (filas ?? []) as FilaTrabajo[]) {
      if (Date.now() - inicio > limiteMs) break;
      if (await revisarTrabajo(supabase, cliente, t)) r.terminados++;
    }
    if (Date.now() - inicio < limiteMs) Object.assign(r, await ponerEnMarcha(supabase, cliente, a, inicio + limiteMs));
    aviso = r.aviso;
    const { count } = await supabase.from("gv_trabajos").select("id", { count: "exact", head: true }).eq("estado", "activo").eq("hace", "nube");
    r.enMarcha = count ?? 0;
    return r;
  } finally {
    await supabase.from("gv_ajustes").update({ turno_hasta: new Date().toISOString(), aviso: aviso ?? null }).eq("id", a.id);
  }
}

// --- Lo que ya está en marcha ---------------------------------------------------------------------------------------------------

const topeDe = async (supabase: SupabaseClient, id: string) => Number((await supabase.from("gv_trabajos").select("tope_usd").eq("id", id).maybeSingle()).data?.tope_usd ?? 0);

/** Mira una sesión y, si terminó, guarda lo que dejó. Devuelve si quedó cerrada. Nunca lanza. */
async function revisarTrabajo(supabase: SupabaseClient, cliente: Anthropic, t: FilaTrabajo): Promise<boolean> {
  if (!t.sesion_id) {
    // Se apartó el lugar pero no se supo si la sesión se abrió. Se cuenta su tope como gastado: más vale de más que de menos.
    if (Date.now() - Date.parse(t.creado_en) < 15 * 60_000) return false;
    await cerrar(supabase, t, { fallo: "No se pudo confirmar que empezara. Vuelve a intentar.", costo: await topeDe(supabase, t.id) });
    return true;
  }
  try {
    const s = await mirarSesion(cliente, t.sesion_id);
    const entrega = t.tipo === "estudio" ? ["ficha.json", "muestra.jpg"] : ["video.mp4", "resultado.json", "portada.jpg"];
    const archivo = (nombre: string) => s.archivos.filter((f) => f.nombre === nombre || f.nombre.endsWith(`/${nombre}`)).at(0);
    const d = decidir({ estado: s.estado, eventos: s.eventos, tieneEntrega: entrega.every((n) => archivo(n)), creadaEn: t.creado_en, ahora: Date.now() });
    switch (d.que) {
      case "seguir":
        await supabase.from("gv_trabajos").update({ costo_usd: s.costoUsd }).eq("id", t.id);
        if (t.video_id) await supabase.from("gv_videos").update({ paso: pasoDeEventos(s.eventos), actualizado_en: new Date().toISOString() }).eq("id", t.video_id).eq("estado", "haciendose");
        return false;
      case "negar":
        await negarPermisos(cliente, t.sesion_id, d.ids);
        return false;
      case "cortar":
        await cortarSesion(cliente, t.sesion_id);
        await cerrar(supabase, t, { fallo: d.motivo, costo: s.costoUsd });
        return true;
      case "detenido":
        await cerrar(supabase, t, { fallo: "Llegó a su tope de gasto y se detuvo.", costo: s.costoUsd, detenido: true });
        return true;
      case "error":
        await cerrar(supabase, t, { fallo: d.motivo, costo: s.costoUsd });
        return true;
      case "recoger": {
        const fallo = t.tipo === "estudio" ? await recogerEstudio(supabase, cliente, t, archivo) : await recogerVideo(supabase, cliente, t, archivo);
        await cerrar(supabase, t, { fallo, costo: s.costoUsd });
        return true;
      }
    }
  } catch (e) {
    // Un corte pasajero se reintenta en la vuelta siguiente; la sesión sigue viva en la nube.
    console.error("generador-videos", t.id, e instanceof Error ? e.message : e);
    if (!esPasajero(e) && Date.now() - Date.parse(t.creado_en) > 12 * 3600_000) {
      // No se sabe cuánto gastó: cuenta su tope, para que el del mes no se quede corto.
      await cerrar(supabase, t, { fallo: "No se pudo leer cómo terminó.", costo: await topeDe(supabase, t.id) });
      return true;
    }
  }
  return false;
}

/** Cierra el trabajo, deja el video o la animación en su estado final, anota el consumo y avisa. */
export async function cerrar(supabase: SupabaseClient, t: FilaTrabajo, d: { fallo: string | null; costo: number; detenido?: boolean }): Promise<void> {
  const ahora = new Date().toISOString();
  if (d.fallo && t.video_id) {
    const { data: v } = await supabase.from("gv_videos").select("video_ruta").eq("id", t.video_id).maybeSingle();
    // Una corrección que no salió deja el video como estaba: sigue sirviendo el anterior.
    const estado = t.tipo === "correccion" && v?.video_ruta ? "listo" : d.detenido ? "detenido" : "error";
    await supabase.from("gv_videos").update({ estado, error: d.fallo, paso: null, correccion: null, actualizado_en: ahora }).eq("id", t.video_id);
  }
  if (d.fallo && t.estilo_id) await supabase.from("gv_estilos").update({ estado: "error", error: d.fallo }).eq("id", t.estilo_id);
  await supabase.from("gv_trabajos").update({ estado: d.fallo ? "fallo" : "terminado", error: d.fallo, costo_usd: d.costo, terminado_en: ahora }).eq("id", t.id);
  // En una computadora lo paga el plan de la persona: no es gasto del sistema.
  if (t.hace !== "computadora") await registrarConsumo({ operacion: `video_${t.tipo}`, modulo: "generador-videos", referencia: t.id }, { proveedor: "anthropic", modelo: MODELO_VIDEOS, costoUsd: d.costo, ok: !d.fallo, error: d.fallo });
  await avisar(supabase, t, d.fallo);
}

/** Un aviso «Para ti» a quien lo pidió, cuando ya no queda ningún video de ese producto en marcha. */
async function avisar(supabase: SupabaseClient, t: FilaTrabajo, fallo: string | null): Promise<void> {
  try {
    if (!t.creado_por) return;
    let titulo = fallo ? "No se pudo estudiar el video de ejemplo" : "Hay una animación nueva por revisar";
    let texto = fallo ?? "Mira la prueba en Lo que sabe y decide si se usa.";
    let href = "/generador-videos/lo-que-sabe";
    if (t.video_id) {
      const { data: v } = await supabase.from("gv_videos").select("pedido_id").eq("id", t.video_id).maybeSingle();
      if (!v) return;
      const { data: todos } = await supabase.from("gv_videos").select("estado").eq("pedido_id", v.pedido_id);
      if ((todos ?? []).some((x) => x.estado === "en_cola" || x.estado === "haciendose")) return;
      const { data: p } = await supabase.from("gv_pedidos").select("nombre").eq("id", v.pedido_id).maybeSingle();
      const listos = (todos ?? []).filter((x) => x.estado === "listo" || x.estado === "aprobado").length;
      titulo = `Videos de ${p?.nombre ?? "tu producto"}: ${listos} ${listos === 1 ? "listo" : "listos"}`;
      texto = "Ábrelos para aprobarlos o pedir cambios.";
      href = `/generador-videos/${v.pedido_id}`;
    }
    await supabase.from("notificaciones_usuario").insert({ usuario_id: t.creado_por, tipo: "tarea", titulo: titulo.slice(0, 200), texto, href, autor_nombre: "Generador de videos" });
  } catch {
    // Un aviso que no sale no deshace el trabajo.
  }
}

type Busca = (nombre: string) => ArchivoSalida | undefined;

const guardarArchivo = async (supabase: SupabaseClient, ruta: string, bytes: Uint8Array, contentType: string) => {
  const { error } = await supabase.storage.from(BUCKET_VIDEOS).upload(ruta, bytes, { contentType, upsert: true });
  if (error) throw new Error(`No se pudo guardar ${ruta.split("/").at(-1)}: ${error.message}`);
  return ruta;
};
const leerJson = async (cliente: Anthropic, a: ArchivoSalida): Promise<unknown> => {
  try {
    return JSON.parse(new TextDecoder().decode(await bajarArchivo(cliente, a, 200_000)));
  } catch {
    return null;
  }
};

/** Guarda el video, su portada y su proyecto. Devuelve el motivo si no sirve. Los archivos de una versión nueva no pisan los de la anterior. */
async function recogerVideo(supabase: SupabaseClient, cliente: Anthropic, t: FilaTrabajo, archivo: Busca): Promise<string | null> {
  const { data: v } = await supabase.from("gv_videos").select("id, pedido_id").eq("id", t.video_id!).maybeSingle();
  if (!v) return "El video ya no existe.";
  const [fv, fp, fr, fz] = ["video.mp4", "portada.jpg", "resultado.json", "proyecto.tgz"].map(archivo);
  // Lo que pesa de más pesaría igual en cada vuelta: se cierra ya, con lo que costó.
  if (fv!.bytes > 60 * MB || fp!.bytes > 5 * MB) return "Lo que entregó pesa demasiado.";
  const video = await bajarArchivo(cliente, fv!, 60 * MB);
  if (detectarVideo(video.slice(0, 32))?.tipo !== "video/mp4") return "Lo que entregó no es un video.";
  const portada = await bajarArchivo(cliente, fp!, 5 * MB);
  const imagen = detectarImagen(portada.slice(0, 64));
  if (!imagen) return "Lo que entregó como portada no es una imagen.";
  const resultado = leerResultado(await leerJson(cliente, fr!));
  const base = `${v.pedido_id}/${v.id}/${t.id}`;
  const rutas = {
    video_ruta: await guardarArchivo(supabase, `${base}-video.mp4`, video, "video/mp4"),
    portada_ruta: await guardarArchivo(supabase, `${base}-portada.${imagen.extension}`, portada, imagen.tipo),
  };
  // Sin el proyecto el video sirve igual; solo costaría más corregirlo.
  let proyecto_ruta: string | null = null;
  if (fz) {
    try {
      const z = await bajarArchivo(cliente, fz, 90 * MB);
      if (z[0] === 0x1f && z[1] === 0x8b) proyecto_ruta = await guardarArchivo(supabase, `${base}-proyecto.tgz`, z, "application/gzip");
    } catch (e) {
      console.error("generador-videos proyecto", t.id, e instanceof Error ? e.message : e);
    }
  }
  return guardarTerminado(supabase, v.id as string, { ...rutas, ...(proyecto_ruta ? { proyecto_ruta } : {}) }, resultado);
}

/** Deja el video listo con sus archivos, que ya están en Storage. Devuelve el motivo si no se pudo. */
export async function guardarTerminado(supabase: SupabaseClient, id: string, rutas: { video_ruta: string; portada_ruta: string; proyecto_ruta?: string }, resultado: ReturnType<typeof leerResultado>): Promise<string | null> {
  const { data: v } = await supabase.from("gv_videos").select("correccion, correcciones").eq("id", id).maybeSingle();
  if (!v) return "El video ya no existe.";
  const hechas = Array.isArray(v.correcciones) ? v.correcciones : [];
  const { error } = await supabase
    .from("gv_videos")
    .update({
      ...rutas,
      dice: resultado.dice,
      duracion_seg: resultado.dura,
      resumen: resultado.resumen,
      estado: "listo",
      paso: null,
      error: null,
      correccion: null,
      correcciones: v.correccion ? [...hechas, { texto: v.correccion, en: new Date().toISOString() }].slice(-20) : hechas,
      actualizado_en: new Date().toISOString(),
    })
    .eq("id", id);
  return error ? "No se pudo guardar el video terminado." : null;
}

async function recogerEstudio(supabase: SupabaseClient, cliente: Anthropic, t: FilaTrabajo, archivo: Busca): Promise<string | null> {
  const ficha = leerFicha(await leerJson(cliente, archivo("ficha.json")!));
  if (!ficha) return "No quedó claro cómo hacer esa animación. Prueba con otro video.";
  if (archivo("muestra.jpg")!.bytes > 5 * MB) return "La imagen de prueba pesa demasiado.";
  const muestra = await bajarArchivo(cliente, archivo("muestra.jpg")!, 5 * MB);
  const imagen = detectarImagen(muestra.slice(0, 64));
  if (!imagen) return "La imagen de prueba no salió bien.";
  const muestra_ruta = await guardarArchivo(supabase, `estilos/${t.estilo_id}/${t.id}.${imagen.extension}`, muestra, imagen.tipo);
  const { error } = await supabase.from("gv_estilos").update({ ...ficha, muestra_ruta, estado: "por_revisar", error: null }).eq("id", t.estilo_id!);
  return error ? "No se pudo guardar lo aprendido." : null;
}

// --- Lo que espera ----------------------------------------------------------------------------------------------------------------

async function ponerEnMarcha(supabase: SupabaseClient, cliente: Anthropic, a: Ajustes, hasta: number): Promise<{ empezados: number; aviso?: string }> {
  const [{ data: activos }, { data: cola }, { data: estudios }] = await Promise.all([
    supabase.from("gv_trabajos").select("video_id, estilo_id").eq("estado", "activo").eq("hace", "nube").neq("tipo", "ideas"),
    supabase.from("gv_videos").select("id, correccion, video_ruta").eq("estado", "en_cola").eq("hace", "nube").order("actualizado_en").order("orden").limit(20),
    supabase.from("gv_estilos").select("id").eq("estado", "estudiando").order("creado_en").limit(5),
  ]);
  const ocupados = new Set((activos ?? []).flatMap((t) => [t.video_id, t.estilo_id]).filter(Boolean));
  const pendientes = [
    ...(estudios ?? []).map((e) => ({ tipo: "estudio" as const, id: e.id as string, tope: TOPE_ESTUDIO })),
    ...(cola ?? []).map((v) => (v.correccion && v.video_ruta ? { tipo: "correccion" as const, id: v.id as string, tope: topeDeCorreccion(a.tope_video_usd) } : { tipo: "video" as const, id: v.id as string, tope: a.tope_video_usd })),
  ].filter((p) => !ocupados.has(p.id));
  let empezados = 0;
  let libres = a.en_paralelo - (activos ?? []).length;
  let nube: Awaited<ReturnType<typeof prepararNube>> | null = null;
  for (const p of pendientes) {
    if (libres <= 0 || Date.now() > hasta) break;
    if (!cabeEnElMes(await gastoActual(supabase), p.tope, a.tope_mes_usd)) return { empezados, aviso: "Se llegó al tope de gasto del mes. Lo que está en cola espera." };
    try {
      nube ??= await prepararNube(cliente, a.nube, async (n) => void (await supabase.from("gv_ajustes").update({ nube: n }).eq("id", a.id)));
    } catch (e) {
      console.error("generador-videos preparar", e instanceof Error ? e.message : e);
      return { empezados, aviso: mensajeDeError(e) };
    }
    const r = await empezar(supabase, cliente, nube, p);
    if (r === "ok") {
      empezados++;
      libres--;
    } else if (r) return { empezados, aviso: r };
  }
  return { empezados };
}

/** Aparta el lugar, abre la sesión y la anota. Devuelve "ok", un aviso si hay que parar, o `null` si solo este no se pudo. */
async function empezar(supabase: SupabaseClient, cliente: Anthropic, nube: { motorId: string; entornoId: string; agenteId: string }, p: { tipo: "video" | "correccion" | "estudio"; id: string; tope: number }): Promise<string | null> {
  const video = p.tipo !== "estudio";
  // El lugar se aparta antes de abrir la sesión (llave única por video activo): nunca se paga dos veces por el mismo.
  const { data: t, error } = await supabase
    .from("gv_trabajos")
    .insert({ tipo: p.tipo, ...(video ? { video_id: p.id } : { estilo_id: p.id }), tope_usd: p.tope })
    .select("id")
    .single();
  if (error || !t) return null;
  const soltar = async (motivo: string) => void (await supabase.from("gv_trabajos").update({ estado: "fallo", error: motivo, terminado_en: new Date().toISOString() }).eq("id", t.id));
  const fallar = async (motivo: string) => {
    if (!video) await supabase.from("gv_estilos").update({ estado: "error", error: motivo }).eq("id", p.id);
    else await supabase.from("gv_videos").update({ estado: p.tipo === "correccion" ? "listo" : "error", error: motivo, paso: null, correccion: null, actualizado_en: new Date().toISOString() }).eq("id", p.id);
  };
  // Se toma de la cola solo si sigue ahí: si alguien lo sacó mientras tanto, no se hace ni se paga.
  const { data: tomado } = video
    ? await supabase.from("gv_videos").update({ estado: "haciendose", paso: "Preparando", error: null }).eq("id", p.id).eq("estado", "en_cola").select("id")
    : await supabase.from("gv_estilos").select("id").eq("id", p.id).eq("estado", "estudiando");
  if (!tomado?.length) {
    await soltar("Salió de la cola antes de empezar.");
    return null;
  }
  const encargo = p.tipo === "estudio" ? await armarEstudio(supabase, p.id) : await armarVideo(supabase, p.id, p.tipo);
  if ("error" in encargo) {
    await soltar(encargo.error);
    await fallar(encargo.error);
    return null;
  }
  await supabase.from("gv_trabajos").update({ creado_por: encargo.quien, creado_por_nombre: encargo.quienNombre }).eq("id", t.id);
  try {
    const sesion = await abrirSesion(cliente, nube, { titulo: encargo.titulo, encargo: encargo.texto, topeUsd: p.tope, adjuntos: encargo.adjuntos, trabajoId: t.id });
    await supabase.from("gv_trabajos").update({ sesion_id: sesion }).eq("id", t.id);
    return "ok";
  } catch (e) {
    console.error("generador-videos abrir", t.id, e instanceof Error ? e.message : e);
    // El trabajo queda apartado sin sesión: a los 15 minutos `revisarTrabajo` lo cierra contando su tope.
    if (e instanceof AperturaDudosa) return "Se cortó la conexión con Claude.";
    await soltar(mensajeDeError(e));
    if (esDelEncargo(e)) {
      await fallar(mensajeDeError(e));
      return null;
    }
    // Sin crédito, sin permiso o con la nube caída, los demás fallarían igual: vuelve a la cola y se avisa.
    if (video) await supabase.from("gv_videos").update({ estado: "en_cola", paso: null }).eq("id", p.id).eq("estado", "haciendose");
    return mensajeDeError(e);
  }
}

type Encargo = { titulo: string; texto: string; adjuntos: Adjunto[]; quien: string | null; quienNombre: string | null };

async function bajarDeCaja(supabase: SupabaseClient, ruta: string | null): Promise<Uint8Array | null> {
  if (!ruta) return null;
  const { data } = await supabase.storage.from(BUCKET_VIDEOS).download(ruta);
  return data ? new Uint8Array(await data.arrayBuffer()) : null;
}

/** Lo que hace falta para pedir un video, sin bajar archivos. `texto` arma el encargo: dentro van la ficha, el guion aprobado y las reglas. */
export async function datosDeVideo(supabase: SupabaseClient, id: string, tipo: "video" | "correccion", hace: Hace) {
  const { data: v } = await supabase.from("gv_videos").select("id, pedido_id, gancho, angulo, guion, escenas, estilo, correccion, dice, proyecto_ruta").eq("id", id).maybeSingle();
  const { data: p } = v ? await supabase.from("gv_pedidos").select("nombre, ficha, foto_ruta, creado_por, creado_por_nombre").eq("id", v.pedido_id).maybeSingle() : { data: null };
  if (!v || !p) return { error: "El video ya no existe." };
  const reglas = await reglasActivas(supabase);
  const lugar = hace === "computadora" ? EN_LA_COMPUTADORA : undefined;
  const comun = {
    quien: p.creado_por as string | null,
    quienNombre: p.creado_por_nombre as string | null,
    titulo: `${tipo === "correccion" ? "Corrección" : "Video"}: ${v.gancho}`,
    producto: p.nombre as string,
    foto: p.foto_ruta as string | null,
    proyecto: tipo === "correccion" ? (v.proyecto_ruta as string | null) : null,
  };
  if (tipo === "correccion") {
    if (!comun.proyecto) return { error: "Este video no guardó su proyecto: no se puede corregir. Pide uno nuevo." };
    return { ...comun, texto: (conFoto: boolean) => encargoCorreccion({ producto: comun.producto, correccion: v.correccion as string, conFoto, dice: frasesDe(v.dice), reglas }, lugar) };
  }
  const { data: e } = await supabase.from("gv_estilos").select("nombre, descripcion, base, ficha").eq("clave", v.estilo).eq("tipo", "animacion").maybeSingle();
  if (!e || !ES_BASE(e.base)) return { error: "La animación de este video ya no existe. Elige otra." };
  const guion = Array.isArray(v.guion) ? v.guion.map(String) : [];
  return { ...comun, texto: (conFoto: boolean) => encargoVideo({ producto: comun.producto, ficha: p.ficha, conFoto, gancho: v.gancho as string, angulo: v.angulo as string, guion, escenas: v.escenas as string, estilo: e as EstiloEncargo, reglas }, lugar) };
}

async function armarVideo(supabase: SupabaseClient, id: string, tipo: "video" | "correccion"): Promise<Encargo | { error: string }> {
  const d = await datosDeVideo(supabase, id, tipo, "nube");
  if ("error" in d) return { error: d.error as string };
  const [foto, proyecto] = await Promise.all([bajarDeCaja(supabase, d.foto), bajarDeCaja(supabase, d.proyecto)]);
  if (tipo === "correccion" && !proyecto) return { error: "Este video no guardó su proyecto: no se puede corregir. Pide uno nuevo." };
  const imagen = foto ? detectarImagen(foto.slice(0, 64)) : null;
  const adjuntos: Adjunto[] = foto && imagen ? [{ nombre: `producto.${imagen.extension}`, tipo: imagen.tipo, bytes: foto }] : [];
  if (proyecto) adjuntos.push({ nombre: "proyecto.tgz", tipo: "application/gzip", bytes: proyecto });
  return { titulo: d.titulo, quien: d.quien, quienNombre: d.quienNombre, adjuntos, texto: d.texto(!!imagen) };
}

async function armarEstudio(supabase: SupabaseClient, id: string): Promise<Encargo | { error: string }> {
  const { data: e } = await supabase.from("gv_estilos").select("nombre, descripcion, fuente_ruta, creado_por, creado_por_nombre").eq("id", id).maybeSingle();
  const video = await bajarDeCaja(supabase, (e?.fuente_ruta as string | null) ?? null);
  const tipo = video ? detectarVideo(video.slice(0, 32)) : null;
  if (!e || !video || !tipo) return { error: "No se encontró el video de ejemplo." };
  return { titulo: "Estudiar una animación", quien: e.creado_por as string | null, quienNombre: e.creado_por_nombre as string | null, adjuntos: [{ nombre: `ejemplo.${tipo.extension}`, tipo: tipo.tipo, bytes: video }], texto: encargoEstudio({ nota: e.descripcion as string }) };
}
