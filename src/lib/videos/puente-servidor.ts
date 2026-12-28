// El puente con la computadora de una persona (migración 1237): la reconoce por su llave, le da de a un trabajo de SUS pedidos y guarda lo que entrega. Solo
// servidor. La computadora no ve nada más: ni pedidos de otra persona, ni otras tablas, ni claves. Las reglas puras están en `puente.ts`.

import type { SupabaseClient } from "@supabase/supabase-js";
import { ejecutarEnEspacio } from "@/lib/espacios/actual";
import { aislamientoActivo, ESPACIO_1_ID } from "@/lib/espacios/constantes";
import { analisisGuardado } from "@/lib/landings/textos-videos";
import { nivelesEfectivos, type PermisoPropio, type PermisoRol } from "@/lib/permisos/acceso";
import { detectarImagen } from "@/lib/seguridad/imagen";
import { claveLimite, DEMASIADAS_ACCIONES, limitar, LIMITES } from "@/lib/seguridad/limite";
import { puedeVerPaisId } from "@/lib/seguridad/pais-acceso";
import { detectarVideo } from "@/lib/seguridad/video";
import { createServiceClient, createServiceClientGlobal } from "@/lib/supabase/server";
import { leerResultado } from "./encargo";
import { ESQUEMA_AVERIGUADO, ESQUEMA_IDEAS, leerAveriguado, leerIdeas, pedidoIdeas, type FichaProducto } from "./ideas";
import { CABECERA_CUENTA, esUuid, huellaDeLlave, OTRA, sinSenal, type Peticion } from "./puente";
import { cerrar, datosDeVideo, guardarTerminado, reglasActivas, type FilaTrabajo } from "./servidor";
import { BUCKET_VIDEOS } from "./videos";

const MODULO = "generador-videos";
const MB = 1024 * 1024;
/** Lo que se le da para volver con las ideas antes de ofrecérselas a otra ventana. */
const PENSANDO_MS = 30 * 60_000;
/** Un trabajo que lleva más de un día sin salir se cierra: algo falla siempre igual. */
const DIA_MS = 24 * 3600_000;

export interface Computadora {
  id: string;
  perfilId: string;
  nombre: string;
  espacio: string;
  /** `null` = todos los países. */
  paises: string[] | null;
}

const huellaDe = (request: Request) => huellaDeLlave(/^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "")?.[1]);

/** Quién pegó el código de esta computadora, para que ahí se confirme a cuál obedece. Con el correo: el nombre lo escribe cada quien. `null` si nadie. */
export async function cuentasDeLaComputadora(request: Request): Promise<{ id: string; nombre: string; correo: string; espacio: string }[] | null> {
  const huella = huellaDe(request);
  if (!huella) return null;
  const { data } = await createServiceClientGlobal().from("gv_computadoras").select("id, perfiles(nombre, email), workspaces(nombre)").eq("huella", huella).order("creado_en").limit(5);
  type Fila = { id: string; perfiles: { nombre: string | null; email: string } | null; workspaces: { nombre: string } | null };
  const filas = (data ?? []) as unknown as Fila[];
  return filas.length ? filas.map((f) => ({ id: f.id, nombre: f.perfiles?.nombre ?? "", correo: f.perfiles?.email ?? "", espacio: f.workspaces?.nombre ?? "" })) : null;
}

/**
 * De quién es la computadora que llama, o `null`. La llave viaja en `Authorization: Bearer` y se busca por su huella y por la conexión que se confirmó en la computadora: así
 * otra cuenta que pegue el mismo código no puede darle trabajo. Además, la persona tiene que seguir activa
 * y con permiso de escritura en el módulo HOY: quitarle el acceso apaga su computadora al instante.
 */
export async function computadoraDeLaPeticion(request: Request): Promise<Computadora | null> {
  const huella = huellaDe(request);
  const cuenta = request.headers.get(CABECERA_CUENTA);
  if (!huella || !esUuid(cuenta)) return null;
  const { data: c } = await createServiceClientGlobal().from("gv_computadoras").select("id, perfil_id, workspace_id").eq("huella", huella).eq("id", cuenta).maybeSingle();
  if (!c) return null;
  const espacio = c.workspace_id as string;
  return ejecutarEnEspacio(espacio, async () => {
    const supabase = createServiceClient();
    const { data: p } = await supabase.from("perfiles").select("activo, nombre, email, rol_id, paises_permitidos").eq("id", c.perfil_id).maybeSingle();
    if (!p?.activo) return null;
    let rolId = p.rol_id as string | null;
    if (aislamientoActivo()) {
      const { data: m } = await createServiceClientGlobal().from("workspace_miembros").select("rol_id, workspaces(activo)").eq("perfil_id", c.perfil_id).eq("workspace_id", espacio).eq("activo", true).maybeSingle();
      const w = m?.workspaces as unknown as { activo: boolean } | { activo: boolean }[] | null | undefined;
      if (!m || !(Array.isArray(w) ? w[0] : w)?.activo) return null;
      rolId = m.rol_id as string | null;
    }
    if (!rolId) return null;
    const [rol, propios] = await Promise.all([
      supabase.from("permisos_rol").select("modulo, solo_lectura").eq("rol_id", rolId).eq("modulo", MODULO),
      // Lo propio de cada persona es del Espacio 1, igual que en `auth.ts`.
      espacio === ESPACIO_1_ID ? supabase.from("permisos_persona").select("modulo, nivel").eq("perfil_id", c.perfil_id).eq("modulo", MODULO) : Promise.resolve({ data: [], error: null }),
    ]);
    if (rol.error || propios.error) return null;
    if (nivelesEfectivos((rol.data ?? []) as PermisoRol[], (propios.data ?? []) as PermisoPropio[])[MODULO] !== "w") return null;
    return { id: c.id as string, perfilId: c.perfil_id as string, nombre: (p.nombre || p.email) as string, espacio, paises: Array.isArray(p.paises_permitidos) ? p.paises_permitidos.map(String) : null };
  });
}

export type Respuesta = { estado: number; cuerpo: Record<string, unknown> };
const bien = (cuerpo: Record<string, unknown>): Respuesta => ({ estado: 200, cuerpo });
const mal = (error: string, estado = 409): Respuesta => ({ estado, cuerpo: { error } });
const YA_NO = "Ese trabajo ya no es de esta computadora.";

export async function atender(c: Computadora, p: Exclude<Peticion, { que: "quien" }>): Promise<Respuesta> {
  const supabase = createServiceClient();
  if (!(await limitar(claveLimite("puente-videos", c.id), LIMITES.puenteVideos))) return mal(DEMASIADAS_ACCIONES, 429);
  await supabase.from("gv_computadoras").update({ visto_en: new Date().toISOString() }).eq("id", c.id);
  switch (p.que) {
    case "ver":
      return ver(supabase, c);
    case "tomar":
      return tomar(supabase, c);
    case "ideas":
      return recibirIdeas(supabase, c, p.pedidoId, p.ideas);
    case "fallar-ideas":
      return fallarIdeas(supabase, c, p.pedidoId, p.motivo);
  }
  const t = await trabajoDe(supabase, c, p.trabajoId);
  if (!t) return mal(YA_NO);
  switch (p.que) {
    case "paso": {
      const ahora = new Date().toISOString();
      await supabase.from("gv_trabajos").update({ pulso_en: ahora }).eq("id", t.id).eq("estado", "activo");
      await supabase.from("gv_videos").update({ paso: p.paso, actualizado_en: ahora }).eq("id", t.video_id!).eq("estado", "haciendose");
      return bien({ ok: true });
    }
    case "subir":
      return darSubidas(supabase, t);
    case "entregar":
      return recibirVideo(supabase, t, p.resultado);
    case "fallar":
      await cerrar(supabase, t, { fallo: p.motivo, costo: 0 });
      return bien({ ok: true });
  }
}

const COLUMNAS_TRABAJO = "id, tipo, video_id, estilo_id, sesion_id, creado_en, creado_por, hace, pulso_en";
type TrabajoLocal = FilaTrabajo & { pulso_en: string | null };

/** El trabajo activo con ese id, solo si es de esta persona y de su computadora. */
async function trabajoDe(supabase: SupabaseClient, c: Computadora, id: string): Promise<TrabajoLocal | null> {
  const { data } = await supabase.from("gv_trabajos").select(COLUMNAS_TRABAJO).eq("id", id).eq("estado", "activo").eq("hace", "computadora").eq("creado_por", c.perfilId).maybeSingle();
  return data?.video_id ? (data as TrabajoLocal) : null;
}

type PedidoMio = { id: string; pais_id: string; nombre: string; ficha: FichaProducto; estilos: string[]; cantidad: number; estado: string; seleccion_id: string | null; usa_videos: boolean; pensando_desde: string | null; creado_en: string; link: string | null; foto_ruta: string | null };

/** Sus pedidos con algo por hacer, del más viejo al más nuevo, solo de los países que ve hoy. */
async function misPedidos(supabase: SupabaseClient, c: Computadora): Promise<PedidoMio[]> {
  const { data } = await supabase
    .from("gv_pedidos")
    .select("id, pais_id, nombre, ficha, estilos, cantidad, estado, seleccion_id, usa_videos, pensando_desde, creado_en, link, foto_ruta")
    .eq("hace", "computadora")
    .eq("creado_por", c.perfilId)
    .order("creado_en", { ascending: false })
    .limit(100);
  const todos = ((data ?? []) as PedidoMio[]).reverse();
  const paises = new Map<string, boolean>();
  for (const id of new Set(todos.map((p) => p.pais_id))) paises.set(id, await puedeVerPaisId(supabase, c.paises, id));
  return todos.filter((p) => paises.get(p.pais_id));
}

/** ¿Este pedido espera ideas? Los que toman en cuenta videos esperan unos minutos a que se lean (`proponerIdeas`). */
function esperaIdeas(p: PedidoMio, ahora: number): boolean {
  if (p.estado !== "pensando" || (p.pensando_desde && ahora - Date.parse(p.pensando_desde) < PENSANDO_MS)) return false;
  return !(p.usa_videos && p.seleccion_id && p.ficha?.videos === undefined && ahora - Date.parse(p.creado_en) < 5 * 60_000);
}

async function ver(supabase: SupabaseClient, c: Computadora): Promise<Respuesta> {
  const pedidos = await misPedidos(supabase, c);
  const ahora = Date.now();
  const ids = pedidos.map((p) => p.id);
  const [{ data: cola }, { data: activo }] = await Promise.all([
    ids.length ? supabase.from("gv_videos").select("id").in("pedido_id", ids).eq("estado", "en_cola").eq("hace", "computadora") : Promise.resolve({ data: [] }),
    supabase.from("gv_trabajos").select("id, pulso_en").eq("estado", "activo").eq("hace", "computadora").eq("creado_por", c.perfilId).not("video_id", "is", null).limit(1).maybeSingle(),
  ]);
  return bien({ ideas: pedidos.filter((p) => esperaIdeas(p, ahora)).length, videos: (cola ?? []).length, haciendo: !!activo, sinSenal: !!activo && sinSenal(activo.pulso_en as string | null, ahora) });
}

/** Da el siguiente trabajo: uno a la vez. Primero lo que quedó a medias, luego las ideas (alguien las espera) y después los videos en cola. */
async function tomar(supabase: SupabaseClient, c: Computadora): Promise<Respuesta> {
  const ahora = new Date();
  // Dos ventanas no eligen a la vez: la segunda espera a la vuelta siguiente.
  const { data: turno } = await supabase.from("gv_computadoras").update({ turno_hasta: new Date(ahora.getTime() + 60_000).toISOString() }).eq("id", c.id).lt("turno_hasta", ahora.toISOString()).select("id");
  if (!turno?.length) return bien({ que: "ocupada" });
  try {
    const { data: activos } = await supabase.from("gv_trabajos").select(COLUMNAS_TRABAJO).eq("estado", "activo").eq("hace", "computadora").eq("creado_por", c.perfilId).not("video_id", "is", null).order("creado_en").limit(5);
    for (const t of (activos ?? []) as TrabajoLocal[]) {
      if (!sinSenal(t.pulso_en, ahora.getTime())) return bien({ que: "ocupada" });
      if (ahora.getTime() - Date.parse(t.creado_en) > DIA_MS) {
        await cerrar(supabase, t, { fallo: "Tu computadora no lo terminó en un día. Vuelve a intentar.", costo: 0 });
        continue;
      }
      await supabase.from("gv_trabajos").update({ pulso_en: ahora.toISOString() }).eq("id", t.id);
      const r = await entregarEncargo(supabase, t);
      if (r) return r;
    }
    const pedidos = await misPedidos(supabase, c);
    for (const p of pedidos.filter((x) => esperaIdeas(x, ahora.getTime()))) {
      const { data: suyo } = await supabase.from("gv_pedidos").update({ pensando_desde: ahora.toISOString() }).eq("id", p.id).eq("estado", "pensando").select("id");
      if (suyo?.length) return pedirIdeas(supabase, p);
    }
    if (!pedidos.length) return bien({ que: "nada" });
    const { data: cola } = await supabase.from("gv_videos").select("id, correccion, video_ruta").in("pedido_id", pedidos.map((p) => p.id)).eq("estado", "en_cola").eq("hace", "computadora").order("actualizado_en").order("orden").limit(20);
    for (const v of cola ?? []) {
      const tipo = v.correccion && v.video_ruta ? "correccion" : "video";
      const { data: t } = await supabase
        .from("gv_trabajos")
        .insert({ tipo, video_id: v.id, hace: "computadora", pulso_en: ahora.toISOString(), creado_por: c.perfilId, creado_por_nombre: c.nombre })
        .select(COLUMNAS_TRABAJO)
        .single();
      if (!t) continue;
      const { data: tomado } = await supabase.from("gv_videos").update({ estado: "haciendose", paso: "Preparando", error: null }).eq("id", v.id).eq("estado", "en_cola").select("id");
      if (!tomado?.length) {
        await supabase.from("gv_trabajos").update({ estado: "fallo", error: "Salió de la cola antes de empezar.", terminado_en: new Date().toISOString() }).eq("id", t.id);
        continue;
      }
      const r = await entregarEncargo(supabase, t as TrabajoLocal);
      if (r) return r;
    }
    return bien({ que: "nada" });
  } finally {
    await supabase.from("gv_computadoras").update({ turno_hasta: new Date().toISOString() }).eq("id", c.id);
  }
}

/** El encargo con enlaces de una hora a la foto y al proyecto anterior. Si no se puede armar, cierra el trabajo y devuelve `null`. */
async function entregarEncargo(supabase: SupabaseClient, t: TrabajoLocal): Promise<Respuesta | null> {
  const d = await datosDeVideo(supabase, t.video_id!, t.tipo === "correccion" ? "correccion" : "video", "computadora");
  if ("error" in d) {
    await cerrar(supabase, t, { fallo: d.error as string, costo: 0 });
    return null;
  }
  const [foto, proyecto] = await Promise.all([fotoDe(supabase, d.foto), enlace(supabase, d.proyecto)]);
  const archivos = [...foto, ...(proyecto ? [{ nombre: "proyecto.tgz", url: proyecto }] : [])];
  return bien({ que: "video", tipo: t.tipo, trabajoId: t.id, producto: d.producto, titulo: d.titulo, encargo: d.texto(!!foto.length), archivos });
}
/** Un enlace de una hora a un archivo guardado. */
const enlace = async (supabase: SupabaseClient, ruta: string | null) => (ruta ? ((await supabase.storage.from(BUCKET_VIDEOS).createSignedUrl(ruta, 3600)).data?.signedUrl ?? null) : null);
async function fotoDe(supabase: SupabaseClient, ruta: string | null): Promise<{ nombre: string; url: string }[]> {
  const url = await enlace(supabase, ruta);
  return ruta && url ? [{ nombre: `producto.${ruta.split(".").at(-1)}`, url }] : [];
}

// --- Ideas -----------------------------------------------------------------------------------------------------------------

/** Lo que falta en un pedido: las que alguien pidió cambiar o, si no hay ninguna, todas. Los ganchos que ya existen no se repiten. */
async function faltantes(supabase: SupabaseClient, p: PedidoMio) {
  const { data } = await supabase.from("gv_videos").select("id, orden, gancho, estado, paso, estilo").eq("pedido_id", p.id).order("orden");
  const todos = data ?? [];
  const cambiar = todos.filter((v) => v.estado === "idea" && v.paso === OTRA);
  return { todos, cambiar, cuantas: todos.length ? cambiar.length : p.cantidad, evitar: todos.map((v) => v.gancho as string) };
}
async function clavesUsables(supabase: SupabaseClient, p: PedidoMio) {
  const { data } = await supabase.from("gv_estilos").select("clave, nombre, descripcion").eq("tipo", "animacion").eq("estado", "aprobado").in("clave", p.estilos);
  return (data ?? []) as { clave: string; nombre: string; descripcion: string }[];
}

async function pedirIdeas(supabase: SupabaseClient, p: PedidoMio): Promise<Respuesta> {
  const [estilos, reglas, f, { data: guiones }, { data: videos }] = await Promise.all([
    clavesUsables(supabase, p),
    reglasActivas(supabase),
    faltantes(supabase, p),
    supabase.from("gv_estilos").select("ficha").eq("tipo", "guion").eq("estado", "aprobado").order("creado_en", { ascending: false }).limit(6),
    p.seleccion_id && p.usa_videos && !p.ficha?.videos?.length ? supabase.from("testing_videos").select("analisis").eq("seleccion_id", p.seleccion_id).eq("elegido", true).neq("origen", "propio").limit(10) : Promise.resolve({ data: [] as { analisis: unknown }[] }),
  ]);
  if (!estilos.length || !f.cuantas) {
    await supabase.from("gv_pedidos").update({ estado: f.todos.length ? "ideas" : "error", error: f.todos.length ? null : "Las animaciones de este pedido ya no están aprobadas.", pensando_desde: null }).eq("id", p.id);
    return bien({ que: "nada" });
  }
  const leidos = (videos ?? []).flatMap((v) => analisisGuardado(v.analisis) ?? []).map((a) => ({ angulo: a.angulo, gancho: a.gancho, promesa: a.promesa }));
  const ficha = { ...p.ficha, ...(leidos.length ? { videos: leidos } : {}) };
  const t = pedidoIdeas({ ficha, cuantas: f.cuantas, estilos, reglas, evitar: f.evitar, guiones: (guiones ?? []).map((g) => g.ficha as string) });
  const averiguar = !p.ficha?.averiguado;
  const forma = averiguar ? { ...ESQUEMA_IDEAS, required: ["producto", ...ESQUEMA_IDEAS.required], properties: { producto: ESQUEMA_AVERIGUADO, ...ESQUEMA_IDEAS.properties } } : ESQUEMA_IDEAS;
  return bien({ que: "ideas", pedidoId: p.id, producto: p.nombre, cuantas: f.cuantas, encargo: `${t.sistema}\n\n${t.texto}`, forma, averiguar, link: p.link, archivos: averiguar ? await fotoDe(supabase, p.foto_ruta) : [] });
}

/** Guarda las ideas solo si están todas y todas sirven; si no, dice cuáles no para escribirlas de nuevo. Ningún video se hace hasta que la persona las apruebe. */
async function recibirIdeas(supabase: SupabaseClient, c: Computadora, pedidoId: string, json: unknown): Promise<Respuesta> {
  const p = (await misPedidos(supabase, c)).find((x) => x.id === pedidoId && x.estado === "pensando");
  if (!p) return mal("Ese pedido ya no espera ideas.");
  // Un programa anterior no lo manda: las ideas valen igual y queda por averiguar.
  const averiguado = p.ficha?.averiguado ? null : leerAveriguado((json as { producto?: unknown } | null)?.producto, p.link);
  const [estilos, f] = await Promise.all([clavesUsables(supabase, p), faltantes(supabase, p)]);
  const r = leerIdeas(json, estilos.map((e) => e.clave), f.evitar, f.cuantas);
  if (r.ideas.length < f.cuantas) return bien({ guardadas: 0, sirven: r.ideas.map((i) => i.gancho), faltan: f.cuantas - r.ideas.length, rechazado: r.rechazado });
  // Se cierra el pedido antes de escribir: si otra ventana llegó primero, esta no agrega las suyas.
  const hechos = f.todos.some((v) => v.estado !== "idea");
  const { data: mio } = await supabase.from("gv_pedidos").update({ ...(averiguado ? { ficha: { ...p.ficha, averiguado } } : {}), estado: hechos ? "en_marcha" : "ideas", error: null, pensando_desde: null, actualizado_en: new Date().toISOString() }).eq("id", p.id).eq("estado", "pensando").select("id");
  if (!mio?.length) return mal("Ese pedido ya no espera ideas.");
  let error: unknown = null;
  if (f.todos.length) {
    for (const [i, v] of f.cambiar.entries()) error ??= (await supabase.from("gv_videos").update({ ...r.ideas[i], elegido: true, paso: null, actualizado_en: new Date().toISOString() }).eq("id", v.id).eq("estado", "idea")).error;
  } else ({ error } = await supabase.from("gv_videos").insert(r.ideas.map((x, i) => ({ pedido_id: p.id, orden: i + 1, hace: "computadora", ...x }))));
  if (error) {
    await supabase.from("gv_pedidos").update({ estado: "pensando" }).eq("id", p.id);
    return mal("No se pudieron guardar las ideas.", 503);
  }
  await avisar(supabase, c, p, `Ideas listas para ${p.nombre}`, "Revísalas y elige cuáles se hacen.");
  return bien({ guardadas: r.ideas.length });
}

/** Un aviso que no sale no deshace lo hecho. */
async function avisar(supabase: SupabaseClient, c: Computadora, p: PedidoMio, titulo: string, texto: string) {
  try {
    await supabase.from("notificaciones_usuario").insert({ usuario_id: c.perfilId, tipo: "tarea", titulo: titulo.slice(0, 200), texto, href: `/generador-videos/${p.id}`, autor_nombre: "Generador de videos" });
  } catch {
    // Sin aviso, la página lo dice igual.
  }
}

/** No pudo escribir las ideas: deja de ofrecerse, o gastaría el plan de la persona una y otra vez. Si solo faltaba cambiar una, las demás quedan como estaban. */
async function fallarIdeas(supabase: SupabaseClient, c: Computadora, pedidoId: string, motivo: string): Promise<Respuesta> {
  const p = (await misPedidos(supabase, c)).find((x) => x.id === pedidoId && x.estado === "pensando");
  if (!p) return mal("Ese pedido ya no espera ideas.");
  const f = await faltantes(supabase, p);
  const estado = !f.todos.length ? "error" : f.todos.some((v) => v.estado !== "idea") ? "en_marcha" : "ideas";
  const { data: mio } = await supabase.from("gv_pedidos").update({ estado, error: estado === "error" ? motivo : null, pensando_desde: null, actualizado_en: new Date().toISOString() }).eq("id", p.id).eq("estado", "pensando").select("id");
  if (!mio?.length) return mal("Ese pedido ya no espera ideas.");
  if (f.cambiar.length) await supabase.from("gv_videos").update({ paso: null }).in("id", f.cambiar.map((v) => v.id as string)).eq("estado", "idea");
  await avisar(supabase, c, p, `No salieron las ideas para ${p.nombre}`, motivo);
  return bien({ ok: true });
}

// --- Lo que entrega ----------------------------------------------------------------------------------------------------------

/** Los archivos de un trabajo: siempre los mismos nombres, que pone el servidor. */
const PIEZAS = { video: { fin: "video.mp4", max: 60 * MB }, portada: { fin: "portada.jpg", max: 5 * MB }, proyecto: { fin: "proyecto.tgz", max: 90 * MB } } as const;
type Pieza = keyof typeof PIEZAS;

async function rutasDe(supabase: SupabaseClient, t: TrabajoLocal): Promise<Record<Pieza, string> | null> {
  const { data: v } = await supabase.from("gv_videos").select("id, pedido_id").eq("id", t.video_id!).maybeSingle();
  if (!v) return null;
  const r = (p: Pieza) => `${v.pedido_id}/${v.id}/${t.id}-${PIEZAS[p].fin}`;
  return { video: r("video"), portada: r("portada"), proyecto: r("proyecto") };
}

/** Permisos para subir justo esos tres archivos, directo a Storage. */
async function darSubidas(supabase: SupabaseClient, t: TrabajoLocal): Promise<Respuesta> {
  const rutas = await rutasDe(supabase, t);
  if (!rutas) return mal(YA_NO);
  const caja = supabase.storage.from(BUCKET_VIDEOS);
  const firmas = await Promise.all((Object.keys(PIEZAS) as Pieza[]).map(async (p) => [p, (await caja.createSignedUploadUrl(rutas[p], { upsert: true })).data?.signedUrl] as const));
  if (firmas.some(([, url]) => !url)) return mal("No se pudo preparar la subida.", 503);
  await supabase.from("gv_trabajos").update({ pulso_en: new Date().toISOString() }).eq("id", t.id);
  return bien({ subidas: Object.fromEntries(firmas) });
}

/** Los primeros bytes de un archivo guardado y cuánto pesa, sin bajarlo entero. `null` si no está. */
async function cabeza(supabase: SupabaseClient, ruta: string): Promise<{ bytes: Uint8Array; pesa: number } | null> {
  const { data } = await supabase.storage.from(BUCKET_VIDEOS).createSignedUrl(ruta, 120);
  if (!data?.signedUrl) return null;
  const r = await fetch(data.signedUrl, { headers: { range: "bytes=0-63" }, cache: "no-store", signal: AbortSignal.timeout(30_000) }).catch(() => null);
  if (!r?.ok || !r.body) return null;
  const pesa = Number(r.headers.get("content-range")?.split("/").at(-1) ?? r.headers.get("content-length"));
  const lector = r.body.getReader();
  const { value } = await lector.read();
  await lector.cancel().catch(() => undefined);
  return value && Number.isFinite(pesa) ? { bytes: value.slice(0, 64), pesa } : null;
}

/** Comprueba lo que subió y deja el video listo para aprobar. Si algo no sirve, el trabajo sigue abierto para arreglarlo y entregar otra vez. */
async function recibirVideo(supabase: SupabaseClient, t: TrabajoLocal, resultado: unknown): Promise<Respuesta> {
  const rutas = await rutasDe(supabase, t);
  if (!rutas) return mal(YA_NO);
  const [video, portada, proyecto] = await Promise.all([cabeza(supabase, rutas.video), cabeza(supabase, rutas.portada), cabeza(supabase, rutas.proyecto)]);
  if (!video || detectarVideo(video.bytes)?.tipo !== "video/mp4") return mal("Lo que se subió no es un video MP4.", 422);
  if (!portada || detectarImagen(portada.bytes)?.extension !== "jpg") return mal("La portada no es una imagen JPG.", 422);
  if (video.pesa > PIEZAS.video.max || portada.pesa > PIEZAS.portada.max) return mal("Lo que se subió pesa demasiado.", 422);
  const conProyecto = !!proyecto && proyecto.bytes[0] === 0x1f && proyecto.bytes[1] === 0x8b && proyecto.pesa <= PIEZAS.proyecto.max;
  const leido = leerResultado(resultado);
  if (!leido.dura) return mal("Falta cuánto dura el video.", 422);
  const fallo = await guardarTerminado(supabase, t.video_id!, { video_ruta: rutas.video, portada_ruta: rutas.portada, ...(conProyecto ? { proyecto_ruta: rutas.proyecto } : {}) }, leido);
  if (fallo) return mal(fallo, 503);
  await cerrar(supabase, t, { fallo: null, costo: 0 });
  return bien({ ok: true, conProyecto });
}
