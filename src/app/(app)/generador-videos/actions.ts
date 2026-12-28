"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModuloEscritura } from "@/lib/auth";
import { esAdministrador } from "@/lib/permisos/acceso";
import { analisisGuardado, paraGuardar, type AnalisisParaLanding } from "@/lib/landings/textos-videos";
import { analizarVideoConGemini } from "@/lib/meta-ads/gemini-video";
import { normalizarAnalisisVideo, pedidoAnalisisVideo } from "@/lib/meta-ads/video-angulo";
import { getPaisActual } from "@/lib/pais";
import { detectarImagen } from "@/lib/seguridad/imagen";
import { claveLimite, DEMASIADAS_ACCIONES, limitar, LIMITES } from "@/lib/seguridad/limite";
import { puedeVerPaisId } from "@/lib/seguridad/pais-acceso";
import { descargarPublico } from "@/lib/seguridad/url-externa";
import { detectarVideo } from "@/lib/seguridad/video";
import { createServiceClient } from "@/lib/supabase/server";
import { bajarVideo } from "@/lib/testing/bajar-video";
import { enlaceTiktok, type VideoLeido } from "@/lib/testing/banco-videos";
import { leerGuionEditado, type FichaProducto } from "@/lib/videos/ideas";
import { leerPagina, pensarIdeas } from "@/lib/videos/ideas-servidor";
import { huellaDeCodigo, OTRA, type Hace } from "@/lib/videos/puente";
import { avanzarVideos, FALTA_1235, gastoActual, leerAjustes, reglasActivas, TOPE_ESTUDIO } from "@/lib/videos/servidor";
import { BUCKET_VIDEOS, cabeEnElMes, dolares, frasesDe, leerEntrada, limpio, MAX_IDEAS, minuto, siguienteEstado, topeDeCorreccion, type EstadoVideo, type Orden } from "@/lib/videos/videos";

const MODULO = "generador-videos";
const RUTA = "/generador-videos";
const SABE = "/generador-videos/lo-que-sabe";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Lo que cuesta como mucho pedir las ideas de un producto (dos vueltas). Solo sirve para no empezar con el mes agotado. */
const TOPE_IDEAS = 0.6;

type Usuario = Awaited<ReturnType<typeof requireModuloEscritura>>;
type R<T = object> = ({ error?: undefined } & T) | { error: string };
const quien = (u: Usuario) => ({ creado_por: u.id, creado_por_nombre: u.nombre || u.email });

/** El pedido, si existe y es de un país que la persona ve. */
async function pedidoPermitido(id: string, usuario: Usuario) {
  if (!UUID.test(String(id))) return null;
  const supabase = createServiceClient();
  const { data } = await supabase.from("gv_pedidos").select("id, nombre, pais_id, seleccion_id, ficha, estilos, cantidad, estado, hace, creado_por, creado_por_nombre").eq("id", id).maybeSingle();
  return data && (await puedeVerPaisId(supabase, usuario.paisesPermitidos, data.pais_id)) ? data : null;
}
async function videoPermitido(id: string, usuario: Usuario) {
  if (!UUID.test(String(id))) return null;
  const { data: v } = await createServiceClient().from("gv_videos").select("id, pedido_id, orden, gancho, angulo, guion, estilo, elegido, estado, video_ruta, proyecto_ruta, dice").eq("id", id).maybeSingle();
  if (!v) return null;
  const pedido = await pedidoPermitido(v.pedido_id as string, usuario);
  return pedido ? { ...v, estado: v.estado as EstadoVideo, pedido } : null;
}
/**
 * Un pedido que hace la computadora de alguien gasta SU plan de Claude, que es personal, y corre en su equipo: solo esa persona puede pedirle algo. Los demás
 * pueden verlo, aprobarlo y descargarlo. Devuelve el motivo si no puede.
 */
const noEsSuyo = (p: { hace?: unknown; creado_por?: unknown; creado_por_nombre?: unknown }, usuario: Usuario): string | null =>
  p.hace === "computadora" && p.creado_por !== usuario.id ? `Este pedido lo hace la computadora de ${p.creado_por_nombre || "otra persona"}. Solo esa persona puede cambiarlo.` : null;

/** Lo que está en cola empieza sin esperar al cron. */
const empujar = () => after(() => avanzarVideos(createServiceClient(), 200_000).then(() => undefined, (e) => console.error("generador-videos", e instanceof Error ? e.message : e)));

// --- Crear -----------------------------------------------------------------------------------------------------------------

/** Guarda la foto del producto en la carpeta del pedido. Nunca lanza: sin foto el video sale igual, con un envase liso. */
async function guardarFoto(id: string, urls: string[]): Promise<string | null> {
  for (const url of urls.slice(0, 3)) {
    const r = await descargarPublico(url, 8 * 1024 * 1024);
    if ("error" in r) continue;
    const imagen = detectarImagen(r.bytes.slice(0, 64));
    if (!imagen) continue;
    const ruta = `${id}/producto.${imagen.extension}`;
    const { error } = await createServiceClient().storage.from(BUCKET_VIDEOS).upload(ruta, r.bytes, { contentType: imagen.tipo, upsert: true });
    if (!error) return ruta;
  }
  return null;
}

/** Crea el pedido de un producto de Selección, del link de una página o de los dos: el producto y, aparte, el link donde está su información. Las ideas se piden después, al abrirlo (`proponerIdeas`). */
export async function crearPedido(d: { entrada: string; link?: string; seleccionId?: string | null; cantidad: number; estilos: string[]; usarVideos: boolean; hace?: Hace }): Promise<R<{ id: string }>> {
  const usuario = await requireModuloEscritura(MODULO);
  const supabase = createServiceClient();
  if (!(await limitar(claveLimite("ideas-video", usuario.id), LIMITES.ideasVideo))) return { error: DEMASIADAS_ACCIONES };
  const cantidad = Math.min(MAX_IDEAS, Math.max(1, Math.round(Number(d.cantidad)) || MAX_IDEAS));
  const pedidos = new Set((Array.isArray(d.estilos) ? d.estilos : []).map(String));
  const { data: estilos, error: errorEstilos } = await supabase.from("gv_estilos").select("clave").eq("tipo", "animacion").eq("estado", "aprobado");
  if (errorEstilos) return { error: FALTA_1235 };
  const claves = (estilos ?? []).map((e) => e.clave as string).filter((c) => pedidos.has(c));
  if (!claves.length) return { error: "Deja marcada al menos una animación." };

  const hace: Hace = d.hace === "computadora" ? "computadora" : "nube";
  if (hace === "computadora") {
    const { data: mia } = await supabase.from("gv_computadoras").select("id").eq("perfil_id", usuario.id).maybeSingle();
    if (!mia) return { error: "Tu computadora no está conectada. Se conecta en Lo que sabe." };
  }

  let entrada = leerEntrada(d.entrada);
  const aparte = leerEntrada(d.link ?? "");
  if (aparte && !("link" in aparte)) return { error: "El link con la información tiene que empezar con https://." };
  const link = aparte?.link ?? (entrada && "link" in entrada ? entrada.link : null);
  if (entrada && "link" in entrada) entrada = null;
  if (!entrada && !d.seleccionId && !link) return { error: "Escribe un producto o pega el link de su página." };

  let seleccionId: string | null = null;
  let paisId: string | null = null;
  let ficha: FichaProducto = { nombre: entrada?.nombre ?? "" };
  let fotos: string[] = [];
  if (d.seleccionId || entrada) {
    let consulta = supabase.from("wms_seleccion_productos").select("id, nombre, pais_id, foto_url, categoria, notas");
    if (d.seleccionId) {
      if (!UUID.test(d.seleccionId)) return { error: "Producto no válido." };
      consulta = consulta.eq("id", d.seleccionId);
    } else consulta = consulta.ilike("nombre", entrada!.nombre.replace(/[%_\\]/g, "\\$&"));
    const { data: sel } = await consulta.order("numero", { ascending: false }).limit(1).maybeSingle();
    if (sel && (await puedeVerPaisId(supabase, usuario.paisesPermitidos, sel.pais_id))) {
      seleccionId = sel.id;
      paisId = sel.pais_id;
      ficha = { nombre: limpio(sel.nombre, 120), categoria: sel.categoria, notas: sel.notas };
      fotos = sel.foto_url ? [sel.foto_url] : [];
    } else if (d.seleccionId || !link) return { error: "Ese producto no está en Selección. Elígelo de la lista o pega el link con su información." };
  }
  if (!paisId) {
    const pais = await getPaisActual(supabase);
    if (!pais.codigo) return { error: "Elige un país en la barra de arriba." };
    paisId = pais.id as string;
  }
  if (link) {
    const pagina = await leerPagina(link);
    if ("error" in pagina || !pagina.textos.length) {
      // Hay páginas que no se dejan leer desde el servidor. Claude en la computadora sí puede abrirlas, si se sabe de qué producto se trata.
      if (!ficha.nombre || hace === "nube") return { error: "error" in pagina ? pagina.error : "Esa página no tiene un producto que se pueda leer." };
    } else {
      ficha = { ...ficha, nombre: ficha.nombre || pagina.titulo, pagina: pagina.textos };
      fotos = [...fotos, ...pagina.imagenes];
    }
    if (!ficha.nombre) return { error: "No se pudo leer cómo se llama el producto. Escribe su nombre arriba." };
  }

  const { data: nuevo, error } = await supabase
    .from("gv_pedidos")
    .insert({ pais_id: paisId, seleccion_id: seleccionId, nombre: ficha.nombre, link, ficha, cantidad, estilos: claves, usa_videos: !!d.usarVideos, hace, ...quien(usuario) })
    .select("id")
    .single();
  if (error || !nuevo) return { error: "No se pudo crear el pedido." };
  const foto = await guardarFoto(nuevo.id, fotos);
  if (foto) await supabase.from("gv_pedidos").update({ foto_ruta: foto }).eq("id", nuevo.id);
  await registrarAuditoria({ accion: "crear_pedido_videos", entidad: "gv_pedidos", entidadId: nuevo.id, detalle: `${ficha.nombre}: ${cantidad} ${cantidad === 1 ? "idea" : "ideas"}` });
  revalidatePath(RUTA);
  return { id: nuevo.id };
}

/** Lo que dicen los videos elegidos del producto. Los que nadie ha leído se leen ahora (hasta 5, con un minuto y medio); el que no alcance se queda sin usar. */
async function videosDelTest(seleccionId: string | null, usar: boolean, producto: string, usuario: Usuario): Promise<FichaProducto["videos"]> {
  if (!seleccionId || !usar) return [];
  const supabase = createServiceClient();
  const { data } = await supabase.from("testing_videos").select("id, archivo_ruta, analisis").eq("seleccion_id", seleccionId).eq("elegido", true).neq("origen", "propio").not("archivo_ruta", "is", null).limit(10);
  const leidos: AnalisisParaLanding[] = (data ?? []).flatMap((v) => analisisGuardado(v.analisis) ?? []);
  const leer = async (v: { id: string; archivo_ruta: string }) => {
    const { data: archivo } = await supabase.storage.from("testing-videos").download(v.archivo_ruta);
    if (!archivo) return;
    const consumo = { operacion: "angulo_video_test", modulo: MODULO, usuario: { id: usuario.id, nombre: usuario.nombre, email: usuario.email }, referencia: v.id };
    const r = await analizarVideoConGemini(new Uint8Array(await archivo.arrayBuffer()), archivo.type?.startsWith("video/") ? archivo.type : "video/mp4", pedidoAnalisisVideo({ producto, copy: null, titulo: null, angulosExistentes: [], soloTexto: false, sinTranscribir: false }), consumo);
    const x = "texto" in r ? normalizarAnalisisVideo(r.texto) : null;
    if (!x) return;
    const a = paraGuardar(x);
    leidos.push(a);
    await supabase.from("testing_videos").update({ analisis: a }).eq("id", v.id);
  };
  const faltan = (data ?? []).filter((v) => !analisisGuardado(v.analisis)).slice(0, 5);
  if (faltan.length) await Promise.race([Promise.allSettled(faltan.map((v) => leer({ id: v.id as string, archivo_ruta: v.archivo_ruta as string }))), new Promise((listo) => setTimeout(listo, 90_000))]);
  return leidos.map((a) => ({ angulo: a.angulo, gancho: a.gancho, promesa: a.promesa }));
}

/** Lo que hace falta para pedir ideas: animaciones, reglas y lo aprendido de anuncios que vendieron bien. */
async function materialIdeas(claves: string[]) {
  const supabase = createServiceClient();
  const [{ data: estilos }, reglas, { data: guiones }] = await Promise.all([
    supabase.from("gv_estilos").select("clave, nombre, descripcion").eq("tipo", "animacion").eq("estado", "aprobado").in("clave", claves),
    reglasActivas(supabase),
    supabase.from("gv_estilos").select("ficha").eq("tipo", "guion").eq("estado", "aprobado").order("creado_en", { ascending: false }).limit(6),
  ]);
  return { estilos: (estilos ?? []) as { clave: string; nombre: string; descripcion: string }[], reglas, guiones: (guiones ?? []).map((g) => g.ficha as string) };
}

const anotarIdeas = (usuario: Usuario, costoUsd: number, error?: string) =>
  createServiceClient().from("gv_trabajos").insert({ tipo: "ideas", estado: error ? "fallo" : "terminado", costo_usd: costoUsd, error: error ?? null, terminado_en: new Date().toISOString(), ...quien(usuario) });

/** Pide las ideas del pedido. Tarda de 30 a 90 segundos. Si otra ventana ya las está pidiendo, no hace nada. */
export async function proponerIdeas(id: string): Promise<R<{ ideas: number; espera?: boolean }>> {
  const usuario = await requireModuloEscritura(MODULO);
  const p = await pedidoPermitido(id, usuario);
  if (!p) return { error: "El pedido ya no existe o no es de tus países." };
  const supabase = createServiceClient();
  if (p.estado !== "pensando" && p.estado !== "error") return { ideas: 0 };
  if (p.hace === "computadora") {
    // Las escribe Claude en su computadora (`puente-servidor.ts`). Aquí solo se leen los videos que nadie ha leído y se deja listo para que lo tome.
    if (noEsSuyo(p, usuario)) return { ideas: 0, espera: true };
    const { data: fila } = await supabase.from("gv_pedidos").select("usa_videos").eq("id", id).maybeSingle();
    const ficha = p.ficha as FichaProducto;
    const videos = ficha.videos === undefined ? await videosDelTest(p.seleccion_id, !!fila?.usa_videos, p.nombre, usuario) : ficha.videos;
    await supabase.from("gv_pedidos").update({ ficha: { ...ficha, videos: videos ?? [] }, ...(p.estado === "error" ? { estado: "pensando", error: null, pensando_desde: null } : {}) }).eq("id", id).eq("estado", p.estado);
    return { ideas: 0, espera: true };
  }
  const a = await leerAjustes(supabase);
  if (!a) return { error: FALTA_1235 };
  if (!cabeEnElMes(await gastoActual(supabase), TOPE_IDEAS, a.tope_mes_usd)) return { error: `Se llegó al tope de ${dolares(a.tope_mes_usd)} de este mes.` };
  const ahora = new Date();
  const { data: turno } = await supabase
    .from("gv_pedidos")
    .update({ pensando_desde: ahora.toISOString(), estado: "pensando", error: null })
    .eq("id", id)
    .in("estado", ["pensando", "error"])
    .or(`pensando_desde.is.null,pensando_desde.lt.${new Date(ahora.getTime() - 5 * 60_000).toISOString()}`)
    .select("id, usa_videos");
  if (!turno?.length) return { ideas: 0, espera: true };

  const [videos, material] = await Promise.all([videosDelTest(p.seleccion_id, turno[0].usa_videos, p.nombre, usuario), materialIdeas(p.estilos as string[])]);
  const base = p.ficha as FichaProducto;
  const r = material.estilos.length
    ? await pensarIdeas({ ficha: { ...base, videos: videos?.length ? videos : undefined }, cuantas: p.cantidad, evitar: [], ...material, consumo: { operacion: "ideas_video", modulo: MODULO, usuario: { id: usuario.id, nombre: usuario.nombre, email: usuario.email }, referencia: id } })
    : { ideas: [], costoUsd: 0, error: "Las animaciones de este pedido ya no están aprobadas." };
  await anotarIdeas(usuario, r.costoUsd, r.error);
  if (r.ideas.length) {
    const { error } = await supabase.from("gv_videos").insert(r.ideas.map((x, i) => ({ pedido_id: id, orden: i + 1, ...x })));
    if (error) r.error = "No se pudieron guardar las ideas.";
  }
  await supabase.from("gv_pedidos").update({ estado: r.error ? "error" : "ideas", error: r.error ?? null, pensando_desde: null, actualizado_en: new Date().toISOString() }).eq("id", id);
  revalidatePath(`${RUTA}/${id}`);
  revalidatePath(RUTA);
  return r.error ? { error: r.error } : { ideas: r.ideas.length };
}

// --- Ideas -----------------------------------------------------------------------------------------------------------------

/** Marca o desmarca una idea, le cambia la animación o guarda el guion que escribió una persona. */
export async function cambiarIdea(id: string, d: { elegido?: boolean; estilo?: string; guion?: string }): Promise<R> {
  const usuario = await requireModuloEscritura(MODULO);
  const v = await videoPermitido(id, usuario);
  if (!v || v.estado !== "idea") return { error: "Esa idea ya no se puede cambiar." };
  const ajeno = noEsSuyo(v.pedido, usuario);
  if (ajeno) return { error: ajeno };
  const supabase = createServiceClient();
  const cambio: Record<string, unknown> = {};
  if (typeof d.elegido === "boolean") cambio.elegido = d.elegido;
  if (d.estilo !== undefined) {
    const { data: e } = await supabase.from("gv_estilos").select("clave").eq("clave", String(d.estilo)).eq("tipo", "animacion").eq("estado", "aprobado").maybeSingle();
    if (!e) return { error: "Esa animación no está aprobada." };
    cambio.estilo = e.clave;
  }
  if (d.guion !== undefined) {
    const g = leerGuionEditado(d.guion);
    if ("error" in g) return { error: g.error };
    cambio.guion = g.guion;
    cambio.gancho = g.guion[0].slice(0, 160);
  }
  const { error } = await supabase.from("gv_videos").update({ ...cambio, actualizado_en: new Date().toISOString() }).eq("id", id).eq("estado", "idea");
  if (error) return { error: "No se pudo guardar el cambio." };
  revalidatePath(`${RUTA}/${v.pedido_id}`);
  return {};
}

/** Cambia una idea por otra distinta de todas las del pedido. */
export async function otraIdea(id: string): Promise<R> {
  const usuario = await requireModuloEscritura(MODULO);
  const v = await videoPermitido(id, usuario);
  if (!v || v.estado !== "idea") return { error: "Esa idea ya no se puede cambiar." };
  const ajeno = noEsSuyo(v.pedido, usuario);
  if (ajeno) return { error: ajeno };
  if (!(await limitar(claveLimite("ideas-video", usuario.id), LIMITES.ideasVideo))) return { error: DEMASIADAS_ACCIONES };
  const supabase = createServiceClient();
  if (v.pedido.hace === "computadora") {
    // Queda anotada y sin marcar: su computadora la cambia la próxima vez que pregunte.
    const { error } = await supabase.from("gv_videos").update({ paso: OTRA, elegido: false, actualizado_en: new Date().toISOString() }).eq("id", id).eq("estado", "idea");
    if (error) return { error: "No se pudo pedir otra idea." };
    await supabase.from("gv_pedidos").update({ estado: "pensando", pensando_desde: null }).eq("id", v.pedido_id);
    revalidatePath(`${RUTA}/${v.pedido_id}`);
    return {};
  }
  const a = await leerAjustes(supabase);
  if (!a) return { error: FALTA_1235 };
  if (!cabeEnElMes(await gastoActual(supabase), TOPE_IDEAS, a.tope_mes_usd)) return { error: `Se llegó al tope de ${dolares(a.tope_mes_usd)} de este mes.` };
  const [{ data: todas }, material] = await Promise.all([supabase.from("gv_videos").select("gancho").eq("pedido_id", v.pedido_id), materialIdeas([v.estilo as string])]);
  if (!material.estilos.length) return { error: "Esa animación ya no está aprobada. Elige otra." };
  const r = await pensarIdeas({ ficha: v.pedido.ficha as FichaProducto, cuantas: 1, evitar: (todas ?? []).map((x) => x.gancho as string), ...material, consumo: { operacion: "ideas_video", modulo: MODULO, usuario: { id: usuario.id, nombre: usuario.nombre, email: usuario.email }, referencia: v.pedido_id as string } });
  await anotarIdeas(usuario, r.costoUsd, r.error);
  if (r.error || !r.ideas[0]) return { error: r.error ?? "No salió otra idea. Vuelve a intentar." };
  const { error } = await supabase.from("gv_videos").update({ ...r.ideas[0], elegido: true, actualizado_en: new Date().toISOString() }).eq("id", id).eq("estado", "idea");
  if (error) return { error: "No se pudo guardar la idea nueva." };
  revalidatePath(`${RUTA}/${v.pedido_id}`);
  return {};
}

/** Pone en cola las ideas marcadas. Desde aquí se gasta: solo lo hace una persona con este botón. */
export async function hacerVideos(pedidoId: string): Promise<R<{ cuantos: number }>> {
  const usuario = await requireModuloEscritura(MODULO);
  const p = await pedidoPermitido(pedidoId, usuario);
  if (!p) return { error: "El pedido ya no existe o no es de tus países." };
  const ajeno = noEsSuyo(p, usuario);
  if (ajeno) return { error: ajeno };
  const enLaNube = p.hace !== "computadora";
  const supabase = createServiceClient();
  const a = await leerAjustes(supabase);
  if (!a) return { error: FALTA_1235 };
  if (enLaNube && !cabeEnElMes(await gastoActual(supabase), a.tope_video_usd, a.tope_mes_usd)) return { error: `Ya no cabe otro video en el tope de ${dolares(a.tope_mes_usd)} de este mes. Se cambia en Lo que sabe.` };
  const { data, error } = await supabase.from("gv_videos").update({ estado: "en_cola", paso: null, error: null, actualizado_en: new Date().toISOString() }).eq("pedido_id", pedidoId).eq("estado", "idea").eq("elegido", true).is("paso", null).select("id");
  if (error) return { error: "No se pudieron poner en cola." };
  if (!data?.length) return { error: "Deja marcada al menos una idea." };
  // Si queda alguna idea por cambiar, el pedido sigue esperando a la computadora.
  await supabase.from("gv_pedidos").update({ estado: "en_marcha", actualizado_en: new Date().toISOString() }).eq("id", pedidoId).neq("estado", "pensando");
  await registrarAuditoria({ accion: "hacer_videos", entidad: "gv_pedidos", entidadId: pedidoId, detalle: `${p.nombre}: ${data.length} ${data.length === 1 ? "video" : "videos"}, ${enLaNube ? `hasta ${dolares(data.length * a.tope_video_usd)}` : "en su computadora"}` });
  if (enLaNube) empujar();
  revalidatePath(`${RUTA}/${pedidoId}`);
  revalidatePath(RUTA);
  return { cuantos: data.length };
}

// --- Videos ----------------------------------------------------------------------------------------------------------------

const ORDENES = new Set<Orden>(["aprobar", "quitar_aprobacion", "descartar", "recuperar", "reintentar", "sacar_de_cola"]);

export async function ordenarVideo(id: string, orden: Orden): Promise<R> {
  const usuario = await requireModuloEscritura(MODULO);
  if (!ORDENES.has(orden)) return { error: "Eso no se puede hacer." };
  const v = await videoPermitido(id, usuario);
  const nuevo = v && siguienteEstado(v.estado, orden, !!v.video_ruta);
  if (!v || !nuevo) return { error: "El video cambió mientras tanto. Actualiza la página." };
  const ajeno = nuevo === "en_cola" ? noEsSuyo(v.pedido, usuario) : null;
  if (ajeno) return { error: ajeno };
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("gv_videos")
    .update({ estado: nuevo, actualizado_en: new Date().toISOString(), ...(orden === "reintentar" ? { error: null, paso: null } : {}), ...(orden === "sacar_de_cola" ? { correccion: null } : {}) })
    .eq("id", id)
    .eq("estado", v.estado)
    .select("id");
  if (error || !data?.length) return { error: "El video cambió mientras tanto. Actualiza la página." };
  if (orden === "aprobar" || orden === "descartar") await registrarAuditoria({ accion: `${orden}_video`, entidad: "gv_pedidos", entidadId: v.pedido_id as string, detalle: `${v.pedido.nombre}: «${v.gancho}»` });
  if (nuevo === "en_cola" && v.pedido.hace !== "computadora") empujar();
  revalidatePath(`${RUTA}/${v.pedido_id}`);
  return {};
}

/** Pide un cambio, de todo el video o de una frase. Con `recordar` queda como regla para los siguientes. */
export async function corregirVideo(id: string, d: { texto: string; frase: number | null; recordar: boolean }): Promise<R<{ regla: boolean }>> {
  const usuario = await requireModuloEscritura(MODULO);
  const v = await videoPermitido(id, usuario);
  const texto = limpio(d.texto, 600);
  if (!v || !siguienteEstado(v.estado, "corregir", !!v.video_ruta)) return { error: "Este video no se puede corregir ahora." };
  const ajeno = noEsSuyo(v.pedido, usuario);
  if (ajeno) return { error: ajeno };
  const enLaNube = v.pedido.hace !== "computadora";
  if (texto.length < 4) return { error: "Escribe qué cambiarías." };
  if (!v.proyecto_ruta) return { error: "Este video no guardó su proyecto: no se puede corregir. Pide uno nuevo." };
  const supabase = createServiceClient();
  const a = await leerAjustes(supabase);
  if (!a) return { error: FALTA_1235 };
  if (enLaNube && !cabeEnElMes(await gastoActual(supabase), topeDeCorreccion(a.tope_video_usd), a.tope_mes_usd)) return { error: `Ya no cabe una corrección en el tope de ${dolares(a.tope_mes_usd)} de este mes.` };
  const f = d.frase === null ? undefined : frasesDe(v.dice)[Number(d.frase)];
  const correccion = f ? `En la frase del ${minuto(f[0])} («${f[2]}»): ${texto}` : texto;
  const { data, error } = await supabase.from("gv_videos").update({ estado: "en_cola", correccion, paso: null, error: null, actualizado_en: new Date().toISOString() }).eq("id", id).eq("estado", v.estado).select("id");
  if (error || !data?.length) return { error: "El video cambió mientras tanto. Actualiza la página." };
  let regla = false;
  if (d.recordar) regla = !("error" in (await ponerRegla(texto, "correccion", usuario)));
  await registrarAuditoria({ accion: "corregir_video", entidad: "gv_pedidos", entidadId: v.pedido_id as string, detalle: `${v.pedido.nombre}: ${correccion}`.slice(0, 400) });
  if (enLaNube) empujar();
  revalidatePath(`${RUTA}/${v.pedido_id}`);
  if (regla) revalidatePath(SABE);
  return { regla };
}

/** Los aprobados pasan al banco de videos del producto, elegidos y con su ángulo: de ahí los toma el Generador de landings. */
export async function llevarALanding(pedidoId: string): Promise<R<{ seleccionId: string; cuantos: number }>> {
  const usuario = await requireModuloEscritura(MODULO);
  const p = await pedidoPermitido(pedidoId, usuario);
  if (!p) return { error: "El pedido ya no existe o no es de tus países." };
  if (!p.seleccion_id) return { error: "Este pedido salió de un link: descarga los videos y súbelos donde los necesites." };
  const supabase = createServiceClient();
  const { data: videos } = await supabase.from("gv_videos").select("id, gancho, angulo, resumen, dice, duracion_seg, video_ruta, testing_video_id").eq("pedido_id", pedidoId).eq("estado", "aprobado").not("video_ruta", "is", null).order("orden");
  if (!videos?.length) return { error: "Aprueba al menos un video." };
  let cuantos = 0;
  for (const v of videos) {
    const { data: archivo } = await supabase.storage.from(BUCKET_VIDEOS).download(v.video_ruta as string);
    if (!archivo) continue;
    // El nombre lleva la versión: una corrección nueva no se confunde con el archivo anterior.
    const ruta = `${p.seleccion_id}/propio-${(v.video_ruta as string).split("/").at(-1)}`;
    const subida = await supabase.storage.from("testing-videos").upload(ruta, archivo, { contentType: "video/mp4", upsert: true });
    if (subida.error) continue;
    const dicho = frasesDe(v.dice).map((x) => x[2]).join(" ");
    const fila = {
      archivo_ruta: ruta,
      tamano_bytes: archivo.size,
      duracion_seg: v.duracion_seg === null ? null : Math.round(Number(v.duracion_seg)),
      elegido: true,
      analisis: { v: 1, angulo: v.angulo, anguloDetalle: "", promesa: v.resumen ?? "", gancho: v.gancho, resumen: v.resumen ?? "", transcripcion: dicho, publico: "" },
    };
    const { data: ya } = await supabase.from("testing_videos").select("id").eq("seleccion_id", p.seleccion_id).eq("origen", "propio").eq("id_externo", v.id).maybeSingle();
    const r = ya
      ? await supabase.from("testing_videos").update(fila).eq("id", ya.id).select("id").single()
      : await supabase.from("testing_videos").insert({ ...fila, seleccion_id: p.seleccion_id, origen: "propio", id_externo: v.id, anunciante: "Generador de videos", ...quien(usuario) }).select("id").single();
    if (r.error || !r.data) continue;
    await supabase.from("gv_videos").update({ testing_video_id: r.data.id }).eq("id", v.id);
    cuantos++;
  }
  if (!cuantos) return { error: "No se pudieron pasar los videos. Vuelve a intentar." };
  await registrarAuditoria({ accion: "llevar_videos_a_landing", entidad: "gv_pedidos", entidadId: pedidoId, detalle: `${p.nombre}: ${cuantos} ${cuantos === 1 ? "video" : "videos"}` });
  revalidatePath("/seleccion-productos");
  revalidatePath("/generador-landings");
  return { seleccionId: p.seleccion_id as string, cuantos };
}

// --- Lo que sabe -----------------------------------------------------------------------------------------------------------

async function ponerRegla(texto: string, origen: "persona" | "correccion", usuario: Usuario): Promise<R> {
  const t = limpio(texto, 300);
  if (t.length < 4) return { error: "Escribe la regla." };
  const supabase = createServiceClient();
  const { data: hay, error } = await supabase.from("gv_reglas").select("id, texto").eq("activa", true).limit(100);
  if (error) return { error: FALTA_1235 };
  if ((hay ?? []).some((r) => (r.texto as string).toLowerCase() === t.toLowerCase())) return {};
  if ((hay ?? []).length >= 50) return { error: "Ya hay 50 reglas. Quita alguna antes de agregar otra." };
  const { error: e } = await supabase.from("gv_reglas").insert({ texto: t, origen, ...quien(usuario) });
  return e ? { error: "No se pudo guardar la regla." } : {};
}

export async function agregarRegla(texto: string): Promise<R> {
  const usuario = await requireModuloEscritura(MODULO);
  const r = await ponerRegla(texto, "persona", usuario);
  if (r.error) return r;
  await registrarAuditoria({ accion: "agregar_regla_videos", entidad: "gv_reglas", detalle: limpio(texto, 300) });
  revalidatePath(SABE);
  return {};
}

export async function quitarRegla(id: string): Promise<R> {
  await requireModuloEscritura(MODULO);
  if (!UUID.test(String(id))) return { error: "Regla no válida." };
  const { data, error } = await createServiceClient().from("gv_reglas").update({ activa: false }).eq("id", id).select("texto").maybeSingle();
  if (error || !data) return { error: "No se pudo quitar la regla." };
  await registrarAuditoria({ accion: "quitar_regla_videos", entidad: "gv_reglas", entidadId: id, detalle: data.texto });
  revalidatePath(SABE);
  return {};
}

/** Da permiso para subir un video de ejemplo directo desde el navegador. */
export async function prepararEjemplo(): Promise<R<{ ruta: string; token: string }>> {
  const usuario = await requireModuloEscritura(MODULO);
  if (!(await limitar(claveLimite("subir-ejemplo", usuario.id), LIMITES.subirEjemplo))) return { error: DEMASIADAS_ACCIONES };
  const ruta = `ejemplos/${crypto.randomUUID()}.video`;
  const { data, error } = await createServiceClient().storage.from(BUCKET_VIDEOS).createSignedUploadUrl(ruta);
  return error || !data ? { error: "No se pudo preparar la subida." } : { ruta, token: data.token };
}

/**
 * Le enseña un video: `animacion` lo estudia Claude en su nube y deja una prueba por revisar; `guion` lee cómo cuenta la historia un anuncio que vendió bien.
 * Nada se usa hasta que alguien lo aprueba.
 */
export async function ensenarVideo(d: { ruta?: string; link?: string; tipo: "animacion" | "guion"; nota?: string }): Promise<R<{ tipo: "animacion" | "guion" }>> {
  const usuario = await requireModuloEscritura(MODULO);
  if (!(await limitar(claveLimite("ideas-video", usuario.id), LIMITES.ideasVideo))) return { error: DEMASIADAS_ACCIONES };
  const supabase = createServiceClient();
  const a = await leerAjustes(supabase);
  if (!a) return { error: FALTA_1235 };
  const tipo = d.tipo === "guion" ? "guion" : "animacion";
  if (tipo === "animacion" && !cabeEnElMes(await gastoActual(supabase), TOPE_ESTUDIO, a.tope_mes_usd)) return { error: `Estudiar un video gasta hasta ${dolares(TOPE_ESTUDIO)} y ya no cabe en el tope de este mes.` };

  let ruta = d.ruta && /^ejemplos\/[0-9a-f-]{36}\.video$/.test(d.ruta) ? d.ruta : null;
  let bytes: Uint8Array | null = null;
  let url: string | null = null;
  if (ruta) {
    const { data } = await supabase.storage.from(BUCKET_VIDEOS).download(ruta);
    bytes = data ? new Uint8Array(await data.arrayBuffer()) : null;
  } else {
    url = limpio(d.link, 600);
    const t = enlaceTiktok(url);
    if (!/^(https?:\/\/|www\.)/i.test(url)) return { error: "Pega el link de un video de TikTok o súbelo. Si es una regla, elige «Regla para todos los videos»." };
    if (!t) return { error: "Desde el sistema solo se pueden traer videos de TikTok. Los de Instagram y Facebook, descárgalos y súbelos aquí." };
    try {
      bytes = (await bajarVideo({ origen: "tiktok", idExterno: t.id, urlOrigen: t.url } as VideoLeido)).bytes;
    } catch {
      return { error: "No se pudo traer ese video. Descárgalo y súbelo aquí." };
    }
    ruta = `ejemplos/${crypto.randomUUID()}.video`;
    const { error } = await supabase.storage.from(BUCKET_VIDEOS).upload(ruta, bytes, { contentType: "video/mp4" });
    if (error) return { error: "No se pudo guardar el video." };
  }
  const formato = bytes ? detectarVideo(bytes.slice(0, 32)) : null;
  if (!bytes || !formato) {
    await supabase.storage.from(BUCKET_VIDEOS).remove([ruta]);
    return { error: "Ese archivo no es un video (MP4, MOV o WebM)." };
  }

  const comun = { clave: `v-${crypto.randomUUID().slice(0, 8)}`, origen: url ? "link" : "video", fuente_url: url, fuente_ruta: ruta, tipo, ...quien(usuario) };
  if (tipo === "animacion") {
    const { error } = await supabase.from("gv_estilos").insert({ ...comun, nombre: "Animación en estudio", descripcion: limpio(d.nota, 280), estado: "estudiando" });
    if (error) return { error: "No se pudo guardar." };
    empujar();
  } else {
    const consumo = { operacion: "anuncio_ejemplo", modulo: MODULO, usuario: { id: usuario.id, nombre: usuario.nombre, email: usuario.email }, referencia: comun.clave };
    const r = await analizarVideoConGemini(bytes, formato.tipo, pedidoAnalisisVideo({ producto: null, copy: null, titulo: null, angulosExistentes: [], soloTexto: false, sinTranscribir: false }), consumo);
    const x = "texto" in r ? normalizarAnalisisVideo(r.texto) : null;
    if (!x) return { error: "error" in r ? r.error : "No se pudo entender ese anuncio. Prueba con otro." };
    const partes = x.estructura.map((e) => JSON.stringify(e)).join("\n").slice(0, 3000);
    const ficha = [`Ángulo: ${x.angulo}`, `Gancho: ${x.gancho}`, `Cómo cuenta la historia: ${x.resumen}`, partes && `Partes:\n${partes}`, d.nota && `Nota del equipo: ${limpio(d.nota, 280)}`].filter(Boolean).join("\n");
    const { error } = await supabase.from("gv_estilos").insert({ ...comun, nombre: limpio(x.angulo, 80) || "Anuncio de ejemplo", descripcion: limpio(x.gancho, 280), ficha, estado: "por_revisar" });
    if (error) return { error: "No se pudo guardar." };
  }
  await registrarAuditoria({ accion: "ensenar_video", entidad: "gv_estilos", detalle: tipo === "animacion" ? "Una animación para estudiar" : "Un anuncio que vendió bien" });
  revalidatePath(SABE);
  return { tipo };
}

/** Aprueba, apaga, vuelve a encender, reintenta o borra lo aprendido. Las cuatro animaciones de base solo se apagan y encienden. */
export async function decidirEstilo(id: string, que: "aprobar" | "apagar" | "encender" | "reintentar" | "borrar"): Promise<R> {
  await requireModuloEscritura(MODULO);
  if (!UUID.test(String(id))) return { error: "No válido." };
  const supabase = createServiceClient();
  const { data: e } = await supabase.from("gv_estilos").select("id, clave, nombre, tipo, origen, estado, fuente_ruta, muestra_ruta").eq("id", id).maybeSingle();
  if (!e) return { error: "Ya no existe." };
  if (que === "borrar") {
    if (e.origen === "base" || !["por_revisar", "error"].includes(e.estado)) return { error: "Eso no se puede borrar. Apágalo." };
    const { error } = await supabase.from("gv_estilos").delete().eq("id", id).in("estado", ["por_revisar", "error"]);
    if (error) return { error: "No se pudo borrar." };
    const rutas = [e.fuente_ruta, e.muestra_ruta].filter((r): r is string => !!r);
    if (rutas.length) await supabase.storage.from(BUCKET_VIDEOS).remove(rutas);
  } else {
    const paso = { aprobar: ["por_revisar", "aprobado"], apagar: ["aprobado", "apagado"], encender: ["apagado", "aprobado"], reintentar: ["error", "estudiando"] }[que];
    if (!paso || e.estado !== paso[0] || (que === "reintentar" && e.tipo !== "animacion")) return { error: "Cambió mientras tanto. Actualiza la página." };
    if (que === "apagar" && e.tipo === "animacion") {
      const { count } = await supabase.from("gv_estilos").select("id", { count: "exact", head: true }).eq("tipo", "animacion").eq("estado", "aprobado");
      if ((count ?? 0) <= 1) return { error: "Tiene que quedar al menos una animación encendida." };
    }
    const { error } = await supabase.from("gv_estilos").update({ estado: paso[1], error: null }).eq("id", id).eq("estado", paso[0]);
    if (error) return { error: "No se pudo guardar." };
    if (que === "reintentar") empujar();
  }
  await registrarAuditoria({ accion: `${que}_animacion`, entidad: "gv_estilos", entidadId: id, detalle: e.nombre });
  revalidatePath(SABE);
  revalidatePath(RUTA);
  return {};
}

/** Cambia cuánto se puede gastar por mes y por video. */
export async function guardarTopes(d: { mes: number; video: number }): Promise<R> {
  // El tope frena el gasto de quien usa el módulo: no lo sube la misma persona (28 dic 2026).
  if (!esAdministrador(await requireModuloEscritura(MODULO))) return { error: "Los topes de gasto los cambia un administrador." };
  const [mes, video] = [Math.round(Number(d.mes)), Math.round(Number(d.video) * 2) / 2];
  if (!(mes >= 0 && mes <= 2000)) return { error: "El tope del mes va de $0 a $2000." };
  if (!(video >= 1 && video <= 20)) return { error: "El tope por video va de $1 a $20." };
  const supabase = createServiceClient();
  const a = await leerAjustes(supabase);
  if (!a) return { error: FALTA_1235 };
  const { error } = await supabase.from("gv_ajustes").update({ tope_mes_usd: mes, tope_video_usd: video, actualizado_en: new Date().toISOString() }).eq("id", a.id);
  if (error) return { error: "No se pudo guardar." };
  await registrarAuditoria({ accion: "cambiar_topes_videos", entidad: "gv_ajustes", entidadId: a.id, detalle: `Mes ${dolares(a.tope_mes_usd)} → ${dolares(mes)}; video ${dolares(a.tope_video_usd)} → ${dolares(video)}` });
  revalidatePath(SABE);
  revalidatePath(RUTA);
  return {};
}

// --- Tu computadora ----------------------------------------------------------------------------------------------------------

/** Conecta la computadora de quien entra. El código es la huella de una llave que se quedó allá; falta confirmar en ella que esta es la cuenta. Reemplaza a la anterior. */
export async function conectarComputadora(codigo: string): Promise<R> {
  const usuario = await requireModuloEscritura(MODULO);
  if (usuario.vistaPrevia) return { error: "Sal de «Ver así» para conectar tu computadora." };
  const huella = huellaDeCodigo(codigo);
  if (!huella) return { error: "Ese código no es de una computadora. Empieza con PC- y Claude lo da completo." };
  const supabase = createServiceClient();
  const { data: ya } = await supabase.from("gv_computadoras").select("id").eq("perfil_id", usuario.id).maybeSingle();
  const fila = { huella, visto_en: null, creado_en: new Date().toISOString() };
  const { error } = ya ? await supabase.from("gv_computadoras").update(fila).eq("id", ya.id) : await supabase.from("gv_computadoras").insert({ ...fila, perfil_id: usuario.id });
  if (error) return { error: error.code === "23505" ? "Esa computadora ya está conectada a otra cuenta." : "No se pudo conectar." };
  await registrarAuditoria({ accion: "conectar_computadora_videos", entidad: "gv_computadoras", detalle: ya ? "Reemplaza a la anterior" : "Primera" });
  revalidatePath(SABE);
  revalidatePath(RUTA);
  return {};
}

/** La desconecta: su llave deja de servir ya. Lo que estaba haciendo vuelve a la cola. */
export async function desconectarComputadora(): Promise<R> {
  const usuario = await requireModuloEscritura(MODULO);
  const supabase = createServiceClient();
  const { data, error } = await supabase.from("gv_computadoras").delete().eq("perfil_id", usuario.id).select("id");
  if (error) return { error: "No se pudo desconectar." };
  if (!data?.length) return {};
  const ahora = new Date().toISOString();
  const { data: abiertos } = await supabase.from("gv_trabajos").update({ estado: "fallo", error: "Se desconectó la computadora.", terminado_en: ahora }).eq("hace", "computadora").eq("creado_por", usuario.id).eq("estado", "activo").select("video_id");
  const videos = (abiertos ?? []).flatMap((t) => (t.video_id ? [t.video_id as string] : []));
  if (videos.length) await supabase.from("gv_videos").update({ estado: "en_cola", paso: null, actualizado_en: ahora }).in("id", videos).eq("estado", "haciendose");
  await registrarAuditoria({ accion: "desconectar_computadora_videos", entidad: "gv_computadoras", entidadId: data[0].id as string });
  revalidatePath(SABE);
  revalidatePath(RUTA);
  return {};
}
