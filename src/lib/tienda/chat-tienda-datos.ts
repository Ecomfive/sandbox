// Chat de WhatsApp del cliente de tienda con iComfly (13 nov 2026): leer y responder el chat de WhatsApp de un cliente en el número de su tienda, por el conector de iComfly. Solo
// servidor; quien llama ya comprobó el permiso. Lo que iComfly no da (cuándo llegó cada mensaje, quién de nosotros lo mandó, si el bot se pausó desde aquí)
// se anota en `tienda_chat_mensajes` y `tienda_chat_conversaciones` (migración 0285).

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  conLoNuestro,
  conRemitentes,
  esPlantilla,
  mensajesDeIcomfly,
  rellenarPlantilla,
  variablesDePlantilla,
  type MensajeChat,
  type PersonaDelSistema,
} from "./chat-tienda";
import { armarLlamadaFlujos, herramientaDeFlujos, type HerramientaConEsquema } from "./flujos-chat";
import { armarQuitarEtiquetaChat, etiquetaDeRequerimiento, herramientaQuitarEtiquetaChat } from "./etiquetas-chat";
import { armarMarcarLeido, herramientaMarcarLeido } from "./leido-chat";
import { anotarLeidoEnRespaldo } from "./respaldo-chats-leido";
import { after } from "next/server";
import { esDeUnFlujo } from "./flujos-icomfly";
import { memoriaDeFlujos, VIGENCIA_GUARDADA_MS, type FlujosGuardados } from "./flujos-compartidos";
import { prefijoDelEspacio } from "@/lib/espacios/registro";
import { guardarEnLaBase, leerDeLaBase } from "@/lib/compartir-lectura-base";
import { herramientaIcomfly, herramientasIcomfly, textosDeFlujosDeIcomfly } from "./icomfly";
import { armarLlamadaMedia, fallaDeRespuestaMedia, herramientaDeMedia, resumenDeRespuestaMedia } from "./media-chat";
import { conMotivos } from "./motivo-fallo-datos";
import {
  armarLlamadaCrearPlantilla,
  armarLlamadaEnviarAprobacion,
  extraerErrorHerramienta,
  extraerIdPlantilla,
  herramientaPlantilla,
  normalizarListaPlantillasEstado,
  type BorradorPlantilla,
  type DatosNuevaPlantilla,
} from "./plantillas-icomfly";
import type { TipoEnvio } from "@/lib/whatsapp/archivos";

export const SIN_MIGRACION_CHATS =
  "Falta correr la migración 0285 (chat de WhatsApp de tienda) en Supabase.";

export const SIN_MIGRACION_FLUJOS = "Falta correr la migración 0298 (flujos pausados del chat de tienda) en Supabase.";

export interface ChatLeido {
  conversacionId: number | null;
  /** El teléfono del contacto como lo da iComfly (puede venir oculto). */
  telefonoContacto?: string | null;
  mensajes: MensajeChat[];
  botPausado: boolean;
  pausadoPor: string | null;
  /** Los flujos (mensajes programados y plantillas automáticas) de este chat están en pausa. */
  flujosPausados: boolean;
}

/**
 * Anota los mensajes que el sistema no había visto: si es la primera vez que se abre el chat, sin hora (es historial); si no, con la hora de ahora. Devuelve lo
 * anotado de cada mensaje (cuándo y quién).
 */
async function anotarVistos(
  supabase: SupabaseClient,
  tiendaId: string,
  mensajes: MensajeChat[],
): Promise<Map<number, { vistoEn: string | null; autor: string | null }>> {
  const ids = mensajes.map((m) => m.id);
  const nuestros = new Map<number, { vistoEn: string | null; autor: string | null }>();
  if (!ids.length) return nuestros;
  const res = await supabase.from("tienda_chat_mensajes").select("mensaje_id, visto_en, autor_nombre").eq("tienda_id", tiendaId).in("mensaje_id", ids);
  if (res.error) return nuestros;
  const ya = new Set<number>();
  for (const f of (res.data ?? []) as { mensaje_id: unknown; visto_en?: unknown; autor_nombre?: unknown }[]) {
    ya.add(Number(f.mensaje_id));
    if (f.visto_en || f.autor_nombre)
      nuestros.set(Number(f.mensaje_id), {
        vistoEn: (f.visto_en as string | null) ?? null,
        autor: (f.autor_nombre as string | null) ?? null,
      });
  }
  const nuevos = mensajes.filter((m) => !ya.has(m.id));
  if (nuevos.length) {
    const primeraVez = ya.size === 0;
    const ahora = new Date().toISOString();
    await supabase.from("tienda_chat_mensajes").upsert(
      nuevos.map((m) => ({
        tienda_id: tiendaId,
        mensaje_id: m.id,
        conversacion_id: m.conversacionId,
        visto_en: primeraVez ? null : ahora,
      })),
      { onConflict: "tienda_id,mensaje_id", ignoreDuplicates: true },
    );
    if (!primeraVez)
      for (const m of nuevos)
        nuestros.set(m.id, { vistoEn: ahora, autor: null });
  }
  return nuestros;
}

let personasGuardadas: { vence: number; personas: PersonaDelSistema[] } | null = null;

/**
 * Nuestros usuarios (nombre y correo), para reconocer a quien iComfly dice que escribió un mensaje directo en su panel (guardados 2 minutos: casi no cambian). Es la misma lista para todos y
 * el correo no sale del servidor.
 */
async function personasDelSistema(supabase: SupabaseClient): Promise<PersonaDelSistema[]> {
  if (personasGuardadas && personasGuardadas.vence > Date.now()) return personasGuardadas.personas;
  const { data, error } = await supabase.from("perfiles").select("nombre, email").limit(1000);
  if (error) return [];
  const personas = ((data ?? []) as { nombre?: unknown; email?: unknown }[]).map((p) => ({
    nombre: typeof p.nombre === "string" ? p.nombre : null,
    email: typeof p.email === "string" ? p.email : null,
  }));
  personasGuardadas = { vence: Date.now() + 2 * 60_000, personas };
  return personas;
}

/** El chat de un cliente en el número de la tienda: por su teléfono o, desde «Por atender», por su conversación. */
export async function leerChat(
  supabase: SupabaseClient,
  tiendaId: string,
  quien: string | { conversacion: number },
): Promise<ChatLeido | { error: string }> {
  const pedida = typeof quien === "string" ? null : quien.conversacion;
  const r = await herramientaIcomfly(
    supabase,
    tiendaId,
    "ver_conversacion_whatsapp",
    typeof quien === "string" ? { telefono: quien, limite: 80 } : { conversation_id: quien.conversacion, limite: 80 },
  );
  if ("error" in r)
    return /no se encontr|sin conversaci|not found|no hay/i.test(r.error)
      ? {
          conversacionId: pedida,
          mensajes: [],
          botPausado: false,
          pausadoPor: null,
          flujosPausados: false,
        }
      : r;
  const mensajes = mensajesDeIcomfly(r.datos);
  const conversacionId =
    mensajes.find((m) => m.conversacionId !== null)?.conversacionId ?? pedida;
  const contacto = (r.datos as { contacto?: { phone_number?: unknown } } | null)?.contacto?.phone_number;
  // Lo nuestro de cada mensaje y cómo está la conversación (bot y flujos), a la vez y en una sola consulta (5 dic 2026, las asesoras: «el chat tarda en
  // abrir»; antes eran tres consultas una tras otra).
  const estadoConversacion = async (): Promise<{ bot_pausado?: boolean | null; pausado_por?: string | null; flujos_pausados?: boolean | null } | null> => {
    if (conversacionId === null) return null;
    const todo = await supabase.from("tienda_chat_conversaciones").select("bot_pausado, pausado_por, flujos_pausados").eq("tienda_id", tiendaId).eq("conversacion_id", conversacionId).maybeSingle();
    if (!todo.error) return todo.data;
    // Sin la migración 0298 la columna de los flujos no existe y se ven como activos.
    const { data } = await supabase.from("tienda_chat_conversaciones").select("bot_pausado, pausado_por").eq("tienda_id", tiendaId).eq("conversacion_id", conversacionId).maybeSingle();
    return data;
  };
  const [nuestros, estado] = await Promise.all([anotarVistos(supabase, tiendaId, mensajes), estadoConversacion()]);
  const botPausado = estado?.bot_pausado === true;
  const pausadoPor = (estado?.pausado_por as string | null | undefined) ?? null;
  const flujosPausados = estado?.flujos_pausados === true;
  // Lo que se escribió directo en iComfly por una persona (no desde aquí): se cruza con nuestros usuarios para ver quién fue. Solo se buscan los usuarios si hace falta.
  const conAutor = conLoNuestro(mensajes, nuestros);
  const hayDeIcomfly = conAutor.some((m) => (m.de === "equipo" || (m.de === "bot" && esPlantilla(m))) && !m.autor && m.remitente);
  const conNombres = conRemitentes(conAutor, hayDeIcomfly ? await personasDelSistema(supabase) : []);
  return {
    conversacionId,
    telefonoContacto: typeof contacto === "string" ? contacto : null,
    mensajes: await conMotivos(supabase, tiendaId, conversacionId, await conOrigen(supabase, tiendaId, conNombres)),
    botPausado,
    pausadoPor,
    flujosPausados,
  };
}

// Los textos de los flujos de cada tienda, para saber si un mensaje del equipo sin nombre lo mandó un flujo o una persona (18 dic 2026). Se leen de iComfly cada 30 minutos, en segundo
// plano (el chat no espera), y se comparten por la base entre las copias del servidor (`flujos-compartidos.ts`): solo mientras nadie los haya leído el mensaje dice «Equipo o flujo de
// iComfly». Son de la tienda, no de una persona.
const claveFlujos = (tiendaId: string) => `flujos_icomfly|${tiendaId}`;

const reconocedoresDeFlujos = memoriaDeFlujos<SupabaseClient>({
  leerBase: (tiendaId, supabase) => leerDeLaBase<FlujosGuardados>(supabase, claveFlujos(tiendaId), VIGENCIA_GUARDADA_MS),
  guardarBase: (tiendaId, datos, supabase) => guardarEnLaBase(supabase, claveFlujos(tiendaId), datos),
  leerIcomfly: async (tiendaId, supabase) => (await textosDeFlujosDeIcomfly(supabase, tiendaId)).textos,
  enSegundoPlano: (tarea) => {
    try {
      after(() => tarea);
    } catch {
      // Fuera de una petición (un script) la lectura sigue sola.
    }
  },
});

/** A cada mensaje del equipo sin nombre, de texto, le dice si es de un flujo o lo escribió una persona; si todavía no se leyeron los flujos, no dice nada. */
async function conOrigen(supabase: SupabaseClient, tiendaId: string, mensajes: MensajeChat[]): Promise<MensajeChat[]> {
  if (!mensajes.some((m) => m.de === "equipo" && !m.autor && m.tipo === "text" && m.texto)) return mensajes;
  const flujos = await reconocedoresDeFlujos(tiendaId, supabase);
  if (!flujos) return mensajes;
  return mensajes.map((m) => (m.de === "equipo" && !m.autor && m.tipo === "text" && m.texto ? { ...m, origenSinNombre: esDeUnFlujo(m.texto, flujos) ? ("flujo" as const) : ("persona" as const) } : m));
}

/** Pausa o reanuda el bot de iComfly en el chat de ese teléfono, y lo anota (iComfly no dice si está pausado). */
export async function pausarBot(
  supabase: SupabaseClient,
  tiendaId: string,
  telefono: string | null,
  conversacionId: number | null,
  pausar: boolean,
  quien: string,
): Promise<{ error?: string }> {
  const r = await herramientaIcomfly(
    supabase,
    tiendaId,
    "pausar_bot_conversacion",
    {
      ...(conversacionId ? { conversation_id: conversacionId } : { telefono: telefono ?? "" }),
      pausar,
      motivo: `${pausar ? "Lo atiende" : "Lo devolvió al bot"} ${quien} desde el sistema de Ecomfive`,
    },
  );
  if ("error" in r) return r;
  if (conversacionId !== null)
    await supabase
      .from("tienda_chat_conversaciones")
      .upsert(
        {
          tienda_id: tiendaId,
          conversacion_id: conversacionId,
          ...(telefono ? { telefono } : {}),
          bot_pausado: pausar,
          pausado_por: pausar ? quien : null,
          pausado_en: pausar ? new Date().toISOString() : null,
          actualizado_en: new Date().toISOString(),
        },
        { onConflict: "tienda_id,conversacion_id" },
      );
  return {};
}

const cacheHerramientas = new Map<string, { vence: number; herramientas: HerramientaConEsquema[] }>();

/** Las funciones que el conector de la tienda permite (guardadas 10 minutos: no cambian y preguntarlas en cada lectura del chat sobraría). */
async function herramientasDeLaTienda(supabase: SupabaseClient, tiendaId: string): Promise<HerramientaConEsquema[]> {
  const c = cacheHerramientas.get(`${await prefijoDelEspacio()}${tiendaId}`);
  if (c && c.vence > Date.now()) return c.herramientas;
  const r = await herramientasIcomfly(supabase, tiendaId);
  if ("error" in r) return [];
  cacheHerramientas.set(`${await prefijoDelEspacio()}${tiendaId}`, { vence: Date.now() + 10 * 60_000, herramientas: r.herramientas });
  return r.herramientas;
}

/** El conector de la tienda deja pausar los flujos de un chat (si no, el interruptor de «Los flujos» se ve apagado). */
export async function puedePausarFlujos(supabase: SupabaseClient, tiendaId: string): Promise<boolean> {
  return herramientaDeFlujos(await herramientasDeLaTienda(supabase, tiendaId)) !== null;
}

/** Pausa o reanuda los flujos de iComfly en el chat de ese teléfono, y lo anota (iComfly no dice si están en pausa). */
export async function pausarFlujos(
  supabase: SupabaseClient,
  tiendaId: string,
  telefono: string | null,
  conversacionId: number | null,
  pausar: boolean,
  quien: string,
): Promise<{ error?: string }> {
  if (conversacionId === null) return { error: "El cliente todavía no tiene conversación en iComfly." };
  const columna = await supabase.from("tienda_chat_conversaciones").select("flujos_pausados").limit(1);
  if (columna.error) return { error: /flujos_pausados|schema cache/i.test(columna.error.message) ? SIN_MIGRACION_FLUJOS : "No se pudo leer el estado de los flujos." };
  const herramienta = herramientaDeFlujos(await herramientasDeLaTienda(supabase, tiendaId));
  if (!herramienta) return { error: "iComfly no deja pausar los flujos desde el conector de esta tienda." };
  const llamada = armarLlamadaFlujos(herramienta, {
    conversacionId,
    telefono: telefono ?? "",
    pausar,
    motivo: `${pausar ? "Pausó los flujos" : "Reanudó los flujos"} ${quien} desde el sistema de Ecomfive`,
  });
  if ("error" in llamada) return llamada;
  const r = await herramientaIcomfly(supabase, tiendaId, herramienta.name, llamada.args);
  if ("error" in r) return r;
  const { error } = await supabase.from("tienda_chat_conversaciones").upsert(
    {
      tienda_id: tiendaId,
      conversacion_id: conversacionId,
      ...(telefono ? { telefono } : {}),
      flujos_pausados: pausar,
      flujos_pausado_por: pausar ? quien : null,
      flujos_pausado_en: pausar ? new Date().toISOString() : null,
      actualizado_en: new Date().toISOString(),
    },
    { onConflict: "tienda_id,conversacion_id" },
  );
  return error ? { error: "Se cambió en iComfly pero no se pudo anotar aquí." } : {};
}

/** Cuánto vale «recién visto» para quitarle la carrera a otra lectura del chat (ver `anotarAutor`). */
const RECIEN_VISTO_MS = 45_000;

/**
 * Después de mandar: el mensaje nuevo que salió queda con su autor y su hora. Es el más reciente que no es del cliente y que el sistema no tenía o, si otra lectura del chat (el refresco de
 * 8 segundos de otra asesora) lo anotó antes, que una persona escribió, está sin autor y se vio hace menos de 45 segundos: antes ese mensaje se quedaba como «Equipo» para siempre.
 */
export async function anotarAutor(
  supabase: SupabaseClient,
  tiendaId: string,
  telefono: string,
  persona: { id: string | null; nombre: string },
) {
  const r = await herramientaIcomfly(
    supabase,
    tiendaId,
    "ver_conversacion_whatsapp",
    { telefono, limite: 5 },
  );
  if ("error" in r) return;
  const mensajes = mensajesDeIcomfly(r.datos);
  const { data } = await supabase
    .from("tienda_chat_mensajes")
    .select("mensaje_id, autor_nombre, visto_en")
    .eq("tienda_id", tiendaId)
    .in(
      "mensaje_id",
      mensajes.map((m) => m.id),
    );
  const filas = new Map((data ?? []).map((f) => [Number(f.mensaje_id), f as { autor_nombre?: string | null; visto_en?: string | null }]));
  const desde = Date.now() - RECIEN_VISTO_MS;
  const nuevo = [...mensajes].reverse().find((m) => {
    if (m.de === "cliente") return false;
    const fila = filas.get(m.id);
    if (!fila) return true;
    // Una plantilla también: iComfly la marca como del bot aunque la mande una persona, y si otra lectura del chat la vio antes que este envío se quedaba sin su autor.
    return (m.de === "equipo" || esPlantilla(m)) && !fila.autor_nombre && !!fila.visto_en && Date.parse(fila.visto_en) >= desde;
  });
  if (!nuevo) return;
  await supabase
    .from("tienda_chat_mensajes")
    .upsert(
      {
        tienda_id: tiendaId,
        mensaje_id: nuevo.id,
        conversacion_id: nuevo.conversacionId,
        visto_en: new Date().toISOString(),
        autor_id: persona.id,
        autor_nombre: persona.nombre,
      },
      { onConflict: "tienda_id,mensaje_id" },
    );
}

/**
 * Lo que va después de mandar (anotar el autor del mensaje) no hace esperar a la asesora (21 dic 2026, «se queda pegado al enviar»): corre cuando la respuesta ya salió.
 * Fuera de una petición (pruebas, tareas) se hace en el momento.
 */
function despues(tarea: () => Promise<unknown>) {
  try {
    after(() => tarea().catch(() => undefined));
  } catch {
    void tarea().catch(() => undefined);
  }
}

/** Manda un texto al cliente. Ya no apaga la IA del chat (23 dic 2026): la asesora decide si la apaga (se le pregunta al escribir). */
export async function enviarTexto(
  supabase: SupabaseClient,
  tiendaId: string,
  telefono: string,
  texto: string,
  persona: { id: string; nombre: string },
): Promise<{ error?: string; botPausado?: boolean }> {
  const r = await herramientaIcomfly(supabase, tiendaId, "enviar_mensaje_whatsapp", { telefono, mensaje: texto });
  if ("error" in r) return { error: r.error };
  despues(() => anotarAutor(supabase, tiendaId, telefono, persona));
  return {};
}

/** Manda una imagen, video, audio o documento al cliente por iComfly usando una URL http(s) accesible. Pausa el bot si estaba activo. */
export async function enviarMedia(
  supabase: SupabaseClient,
  tiendaId: string,
  telefono: string,
  media: { url: string; tipo: TipoEnvio; mime: string; nombre: string; pie: string },
  persona: { id: string; nombre: string },
): Promise<{ error?: string; botPausado?: boolean }> {
  const herramienta = herramientaDeMedia(await herramientasDeLaTienda(supabase, tiendaId));
  if (!herramienta) return { error: "iComfly no tiene habilitado el envío de archivos multimedia en el conector de esta tienda." };
  const llamada = armarLlamadaMedia(herramienta, { telefono, ...media });
  if ("error" in llamada) return { error: llamada.error };
  const r = await herramientaIcomfly(supabase, tiendaId, herramienta.name, llamada.args);
  if ("error" in r) return { error: r.error };
  // Lo que contestó iComfly queda en el registro del servidor (sin teléfonos) y, si trae un fallo aunque no lo marcó como error, se dice: antes el archivo se daba por enviado (28 dic 2026).
  console.info(`[envio-media] ${media.tipo} ${media.mime}: ${resumenDeRespuestaMedia(r.datos)}`);
  const falla = fallaDeRespuestaMedia(r.datos);
  if (falla) return { error: `iComfly no pudo enviar el archivo: ${falla}` };
  despues(() => anotarAutor(supabase, tiendaId, telefono, persona));
  return {};
}

/**
 * Un aviso automático del sistema (por ejemplo, la guía cuando el cliente no tiene correo). A diferencia de `enviarTexto`, no pausa el bot: no es una
 * persona que toma la conversación. Queda anotado con quién lo originó.
 */
export async function enviarAviso(
  supabase: SupabaseClient,
  tiendaId: string,
  telefono: string,
  texto: string,
  persona: { id: string | null; nombre: string },
): Promise<{ error?: string }> {
  const r = await herramientaIcomfly(supabase, tiendaId, "enviar_mensaje_whatsapp", { telefono, mensaje: texto });
  if ("error" in r) return { error: r.error };
  await anotarAutor(supabase, tiendaId, telefono, persona).catch(() => undefined);
  return {};
}

export interface PlantillaChat {
  nombre: string;
  idioma: string;
  categoria: string;
  cuerpo: string;
  variables: number[];
  /** Qué es cada variable, como lo dice iComfly («{{first_name}}», «pedido»…), en el orden de `variables`. */
  etiquetas: string[];
}

const cachePlantillas = new Map<
  string,
  { vence: number; plantillas: PlantillaChat[] }
>();

/** Las plantillas guardadas en la base (`ven_config`), para todas las copias del servidor: así abrir las plantillas no espera a iComfly (21 dic 2026). */
const clavePlantillas = (tiendaId: string) => `plantillas-icomfly|${tiendaId}`;
/** Pasado esto, lo guardado se muestra igual pero se vuelve a leer de iComfly por detrás. */
const PLANTILLAS_FRESCAS_MS = 10 * 60_000;
/** Pasado esto, lo guardado ya no se usa: se espera a iComfly. */
const PLANTILLAS_VIEJAS_MS = 7 * 24 * 3600_000;
const refrescandoPlantillas = new Set<string>();

async function plantillasGuardadas(supabase: SupabaseClient, tiendaId: string): Promise<{ plantillas: PlantillaChat[]; en: number } | null> {
  try {
    const { data } = await supabase.from("ven_config").select("valor, actualizado_en").eq("clave", clavePlantillas(tiendaId)).maybeSingle();
    const lista = (data?.valor as { plantillas?: PlantillaChat[] } | null)?.plantillas;
    const en = Date.parse(String(data?.actualizado_en ?? ""));
    return Array.isArray(lista) && Number.isFinite(en) ? { plantillas: lista, en } : null;
  } catch {
    return null;
  }
}

/**
 * Las plantillas aprobadas de la tienda, con su texto. Rápido (21 dic 2026, las asesoras: «tarda en cargar las plantillas»): primero lo de la memoria, luego lo
 * guardado en la base; si tiene más de 10 minutos se muestra igual y se actualiza por detrás. `forzar` (el botón «Actualizar») lee de iComfly en el momento.
 */
export async function plantillasAprobadas(
  supabase: SupabaseClient,
  tiendaId: string,
  forzar = false,
): Promise<PlantillaChat[] | { error: string }> {
  if (!forzar) {
    const c = cachePlantillas.get(`${await prefijoDelEspacio()}${tiendaId}`);
    if (c && c.vence > Date.now()) return c.plantillas;
    const g = await plantillasGuardadas(supabase, tiendaId);
    const edad = g ? Date.now() - g.en : Infinity;
    if (g && edad < PLANTILLAS_VIEJAS_MS) {
      cachePlantillas.set(`${await prefijoDelEspacio()}${tiendaId}`, { vence: Date.now() + Math.max(60_000, PLANTILLAS_FRESCAS_MS - edad), plantillas: g.plantillas });
      if (edad > PLANTILLAS_FRESCAS_MS && !refrescandoPlantillas.has(tiendaId)) {
        refrescandoPlantillas.add(tiendaId);
        despues(() => plantillasDeIcomfly(supabase, tiendaId).finally(() => refrescandoPlantillas.delete(tiendaId)));
      }
      return g.plantillas;
    }
  }
  return plantillasDeIcomfly(supabase, tiendaId);
}

async function plantillasDeIcomfly(supabase: SupabaseClient, tiendaId: string): Promise<PlantillaChat[] | { error: string }> {
  const r = await herramientaIcomfly(
    supabase,
    tiendaId,
    "listar_plantillas_whatsapp",
    { solo_aprobadas: true, limite: 200 },
  );
  if ("error" in r) return r;
  const lista = (
    (r.datos as { plantillas?: Record<string, unknown>[] })?.plantillas ?? []
  ).filter((p) => String(p.status ?? "").toUpperCase() === "APPROVED");
  // El texto de cada una, de 8 en 8 sin esperar a que termine el grupo (antes iban en grupos de 6, uno tras otro).
  const plantillas: PlantillaChat[] = [];
  let siguiente = 0;
  let incompleta = false;
  const leerUna = async (p: Record<string, unknown>): Promise<PlantillaChat> => {
        const v = await herramientaIcomfly(
          supabase,
          tiendaId,
          "ver_plantilla_whatsapp",
          { nombre: String(p.name), idioma: String(p.language ?? "es") },
        );
        if ("error" in v) incompleta = true;
        const d = "datos" in v ? (v.datos as Record<string, unknown>) : {};
        const fuente = (d.plantilla ?? d) as Record<string, unknown>;
        const componentes = Array.isArray(fuente.components)
          ? (fuente.components as Record<string, unknown>[])
          : [];
        const cuerpo = String(
          fuente.cuerpo ??
            fuente.body ??
            componentes.find((x) => String(x.type).toUpperCase() === "BODY")
              ?.text ??
            "",
        );
        const variables = variablesDePlantilla(cuerpo);
        const ejemplos = new Map(
          (Array.isArray(fuente.variables)
            ? (fuente.variables as Record<string, unknown>[])
            : []
          ).map((x) => [
            Number(x.n),
            String(x.ejemplo ?? "")
              .replace(/[{}]/g, "")
              .replace(/_/g, " ")
              .trim(),
          ]),
        );
        return {
          nombre: String(p.name),
          idioma: String(p.language ?? "es"),
          categoria: String(p.category ?? ""),
          cuerpo,
          variables,
          etiquetas: variables.map((n) => ejemplos.get(n) || `variable ${n}`),
        };
  };
  await Promise.all(
    Array.from({ length: Math.min(8, lista.length) }, async () => {
      while (siguiente < lista.length) {
        const p = lista[siguiente++];
        plantillas.push(await leerUna(p));
      }
    }),
  );
  plantillas.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  cachePlantillas.set(`${await prefijoDelEspacio()}${tiendaId}`, {
    vence: Date.now() + (incompleta ? 60_000 : PLANTILLAS_FRESCAS_MS),
    plantillas,
  });
  // Se guarda para las demás copias del servidor solo si llegó el texto de todas (una a medias no se queda una semana).
  if (!incompleta)
    despues(() =>
      Promise.resolve(
        supabase.from("ven_config").upsert({ clave: clavePlantillas(tiendaId), valor: { plantillas }, actualizado_en: new Date().toISOString() }, { onConflict: "clave" }),
      ),
    );
  return plantillas;
}

/** Manda una plantilla aprobada (sirve fuera de las 24 h). */
export async function enviarPlantilla(
  supabase: SupabaseClient,
  tiendaId: string,
  telefono: string,
  plantilla: {
    nombre: string;
    idioma: string;
    valores: string[];
    cuerpo: string;
  },
  persona: { id: string | null; nombre: string },
): Promise<{ error?: string; texto?: string }> {
  const r = await herramientaIcomfly(
    supabase,
    tiendaId,
    "enviar_template_whatsapp",
    {
      telefono,
      template_name: plantilla.nombre,
      idioma: plantilla.idioma,
      parametros_body: plantilla.valores,
    },
  );
  if ("error" in r) return { error: r.error };
  despues(() => anotarAutor(supabase, tiendaId, telefono, persona));
  return { texto: rellenarPlantilla(plantilla.cuerpo, plantilla.valores) };
}

/** Una nota interna en la conversación (el cliente no la ve y la IA de iComfly no la lee). */
export async function notaInterna(
  supabase: SupabaseClient,
  tiendaId: string,
  conversacionId: number,
  texto: string,
  quien: string,
): Promise<{ error?: string }> {
  const r = await herramientaIcomfly(supabase, tiendaId, "agregar_nota_chat", {
    conversation_id: conversacionId,
    note: `${texto} — ${quien}`,
  });
  return "error" in r ? r : {};
}

const etiquetaRequerimiento = new Map<string, { vence: number; etiqueta: { id: number; nombre: string } | null }>();

/**
 * Le quita al chat la etiqueta «REQUERIMIENTO HUMANO» de iComfly (26 dic 2026, aviso de las asesoras: contestaban desde el sistema y en iComfly el chat seguía con
 * esa etiqueta roja, porque la pone la IA al pasarle el chat al equipo y nadie la quitaba). Solo esa etiqueta y solo cuando una persona contesta o marca el chat
 * como leído. Nunca lanza: si iComfly no tiene la herramienta o la rechaza, queda una línea en el registro y el chat sigue como estaba.
 */
export async function quitarRequerimientoHumano(supabase: SupabaseClient, tiendaId: string, conversacionId: number | null): Promise<void> {
  if (conversacionId === null) return;
  try {
    const herramientas = await herramientasDeLaTienda(supabase, tiendaId);
    const herramienta = herramientaQuitarEtiquetaChat(herramientas);
    if (!herramienta) return;
    const llave = `${await prefijoDelEspacio()}${tiendaId}`;
    let guardada = etiquetaRequerimiento.get(llave);
    if (!guardada || guardada.vence < Date.now()) {
      const lista = await herramientaIcomfly(supabase, tiendaId, "listar_etiquetas_chat", {});
      if ("error" in lista) return;
      guardada = { vence: Date.now() + 10 * 60_000, etiqueta: etiquetaDeRequerimiento(lista.datos) };
      etiquetaRequerimiento.set(llave, guardada);
    }
    if (!guardada.etiqueta) return;
    const llamada = armarQuitarEtiquetaChat(herramienta, { conversacionId, etiquetaId: guardada.etiqueta.id, etiqueta: guardada.etiqueta.nombre });
    if ("error" in llamada) {
      console.info(`[icomfly] no se pudo quitar «requerimiento humano»: ${llamada.error}`);
      return;
    }
    const r = await herramientaIcomfly(supabase, tiendaId, herramienta.name, llamada.args);
    if ("error" in r) console.info(`[icomfly] «requerimiento humano» no se quitó del chat ${conversacionId}: ${String(r.error).slice(0, 160)}`);
  } catch (e) {
    console.info(`[icomfly] quitar «requerimiento humano» falló: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/**
 * Marca el chat como leído o no leído en iComfly (lo pide una persona, o el sistema al contestar). Los argumentos salen del esquema de la herramienta del conector y el
 * resultado ya no se ignora (28 dic 2026): si iComfly lo rechaza, queda una línea `[icomfly]` en el registro. Nunca lanza.
 */
export async function marcarLeido(
  supabase: SupabaseClient,
  tiendaId: string,
  conversacionId: number,
  leido = true,
): Promise<void> {
  try {
    const herramienta = herramientaMarcarLeido(await herramientasDeLaTienda(supabase, tiendaId).catch(() => []), leido);
    const llamada = armarMarcarLeido(herramienta, { conversacionId, leido });
    if ("error" in llamada) {
      console.info(`[icomfly] no se pudo marcar el chat ${conversacionId}: ${llamada.error}`);
      return;
    }
    const r = await herramientaIcomfly(supabase, tiendaId, herramienta?.name ?? "marcar_chat_leido", llamada.args);
    if ("error" in r) console.info(`[icomfly] el chat ${conversacionId} no se marcó ${leido ? "leído" : "no leído"}: ${String(r.error).slice(0, 200)}`);
    // En el respaldo de los chats deja de salir sin leer (28 dic 2026).
    else if (leido) await anotarLeidoEnRespaldo(supabase, tiendaId, conversacionId);
  } catch (e) {
    console.info(`[icomfly] marcar ${leido ? "leído" : "no leído"} el chat ${conversacionId} falló: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Después de contestar desde el sistema: el chat queda leído en iComfly y sin la etiqueta de «requerimiento humano» (28 dic 2026). */
export async function alResponderEnIcomfly(supabase: SupabaseClient, tiendaId: string, conversacionId: number | null): Promise<void> {
  if (conversacionId === null) return;
  await Promise.all([marcarLeido(supabase, tiendaId, conversacionId, true), quitarRequerimientoHumano(supabase, tiendaId, conversacionId)]);
}

/** Lista los borradores locales y el estado en Meta de las plantillas enviadas desde iComfly. */
export async function listarBorradoresYEstadosPlantillas(
  supabase: SupabaseClient,
  tiendaId: string,
): Promise<{ borradores: BorradorPlantilla[]; estados: BorradorPlantilla[] } | { error: string }> {
  const hs = await herramientasDeLaTienda(supabase, tiendaId);
  const hBorr = herramientaPlantilla(hs, "listar_borradores_plantilla");
  const hEst = herramientaPlantilla(hs, "estado_plantillas_enviadas");
  const [rBorr, rEst] = await Promise.all([
    hBorr ? herramientaIcomfly(supabase, tiendaId, hBorr.name, {}) : Promise.resolve({ datos: [] }),
    hEst ? herramientaIcomfly(supabase, tiendaId, hEst.name, {}) : Promise.resolve({ datos: [] }),
  ]);
  const borradores = "datos" in rBorr ? normalizarListaPlantillasEstado(rBorr.datos) : [];
  const estados = "datos" in rEst ? normalizarListaPlantillasEstado(rEst.datos) : [];
  return { borradores, estados };
}

function requiereConfirmacion(datos: unknown): boolean {
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) return false;
  const o = datos as Record<string, unknown>;
  if (o.pending_confirm === true) return true;
  const live = o.live as Record<string, unknown> | undefined;
  return live?.pending_confirm === true;
}

/**
 * Algunas herramientas sensibles de iComfly devuelven `pending_confirm: true` en la primera llamada como confirmación de seguridad. Como aquí la persona
 * ya pulsó el botón en la interfaz, confirmamos automáticamente con una segunda llamada idéntica.
 */
async function llamarConfirmandoIcomfly(
  supabase: SupabaseClient,
  tiendaId: string,
  nombre: string,
  args: Record<string, unknown>,
): Promise<{ datos: unknown } | { error: string }> {
  const r = await herramientaIcomfly(supabase, tiendaId, nombre, args);
  if ("error" in r) return r;
  if (!requiereConfirmacion(r.datos)) return r;
  return herramientaIcomfly(supabase, tiendaId, nombre, args);
}

/** Crea un borrador de plantilla en iComfly (y opcionalmente lo envía a aprobación de Meta si es solo texto). */
export async function crearPlantillaEnIcomfly(
  supabase: SupabaseClient,
  tiendaId: string,
  datos: DatosNuevaPlantilla,
  enviarAMeta: boolean,
): Promise<{ ok: true; enviadaAMeta: boolean; aviso?: string } | { error: string }> {
  const hs = await herramientasDeLaTienda(supabase, tiendaId);
  const hCrear = herramientaPlantilla(hs, "crear_borrador_plantilla_whatsapp");
  if (!hCrear) {
    return { error: "iComfly no tiene habilitada la creación de plantillas en el conector de esta tienda." };
  }
  const llamada = armarLlamadaCrearPlantilla(hCrear, datos);
  if ("error" in llamada) return llamada;
  const r = await llamarConfirmandoIcomfly(supabase, tiendaId, hCrear.name, llamada.args);
  if ("error" in r) return { error: r.error };
  const errCrear = extraerErrorHerramienta(r.datos);
  if (errCrear) return { error: errCrear };
  cachePlantillas.delete(`${await prefijoDelEspacio()}${tiendaId}`);

  let id = extraerIdPlantilla(r.datos);
  if (!id) {
    const hBorr = herramientaPlantilla(hs, "listar_borradores_plantilla");
    if (hBorr) {
      const rBorr = await herramientaIcomfly(supabase, tiendaId, hBorr.name, { incluir_enviados: true });
      if (!("error" in rBorr)) {
        const nombreBuscado = datos.nombre.trim().toLowerCase();
        const encontrada = normalizarListaPlantillasEstado(rBorr.datos).find(
          (b) => b.nombre.trim().toLowerCase() === nombreBuscado && b.id,
        );
        if (encontrada?.id) id = encontrada.id;
      }
    }
  }
  if (!id) {
    const o = r.datos && typeof r.datos === "object" ? (r.datos as Record<string, unknown>) : null;
    const nota = typeof o?.nota === "string" ? o.nota : null;
    const confirms = hs.filter((h) => /confirm|aprob/i.test(h.name)).map((h) => h.name).join(", ");
    if (nota) {
      return { error: `${nota} [tools: ${confirms || "ninguna"}]` };
    }
    const detalle = typeof r.datos === "string" ? r.datos : JSON.stringify(r.datos ?? null);
    return {
      error: `iComfly no devolvió el borrador creado (${detalle.slice(0, 1200)}).`,
    };
  }

  const esMultimedia =
    datos.encabezadoTipo === "imagen" ||
    datos.encabezadoTipo === "video" ||
    datos.encabezadoTipo === "documento";
  if (!enviarAMeta) return { ok: true, enviadaAMeta: false };
  if (esMultimedia) {
    return {
      ok: true,
      enviadaAMeta: false,
      aviso: "Guardada como borrador en iComfly. Por regla de iComfly, las plantillas con imagen, video o PDF se envían a Meta desde el panel de iComfly.",
    };
  }

  const hEnviar = herramientaPlantilla(hs, "enviar_plantilla_a_aprobacion");
  if (!hEnviar) {
    return {
      ok: true,
      enviadaAMeta: false,
      aviso: "Borrador guardado en iComfly, pero el conector no expone «enviar_plantilla_a_aprobacion».",
    };
  }
  const llamadaEnv = armarLlamadaEnviarAprobacion(hEnviar, { id, nombre: datos.nombre.trim(), idioma: datos.idioma });
  if ("error" in llamadaEnv) {
    return { ok: true, enviadaAMeta: false, aviso: llamadaEnv.error };
  }
  const rEnv = await llamarConfirmandoIcomfly(supabase, tiendaId, hEnviar.name, llamadaEnv.args);
  if ("error" in rEnv) {
    return {
      ok: true,
      enviadaAMeta: false,
      aviso: `Borrador creado en iComfly, pero no se pudo enviar directo a Meta (${rEnv.error}). Puedes enviarlo desde iComfly.`,
    };
  }
  const errEnv = extraerErrorHerramienta(rEnv.datos);
  if (errEnv) {
    return {
      ok: true,
      enviadaAMeta: false,
      aviso: `Borrador creado en iComfly, pero Meta/iComfly respondió: ${errEnv}`,
    };
  }
  return { ok: true, enviadaAMeta: true };
}

/** Envía un borrador existente en iComfly a aprobación de Meta. */
export async function enviarBorradorAMetaEnIcomfly(
  supabase: SupabaseClient,
  tiendaId: string,
  p: { id?: string | null; nombre: string; idioma: string },
): Promise<{ ok: true } | { error: string }> {
  const hs = await herramientasDeLaTienda(supabase, tiendaId);
  const hEnviar = herramientaPlantilla(hs, "enviar_plantilla_a_aprobacion");
  if (!hEnviar) {
    return { error: "iComfly no tiene habilitado el envío a aprobación desde el conector de esta tienda." };
  }
  const llamada = armarLlamadaEnviarAprobacion(hEnviar, p);
  if ("error" in llamada) return llamada;
  const r = await llamarConfirmandoIcomfly(supabase, tiendaId, hEnviar.name, llamada.args);
  if ("error" in r) return { error: r.error };
  const errEnv = extraerErrorHerramienta(r.datos);
  if (errEnv) return { error: errEnv };
  cachePlantillas.delete(`${await prefijoDelEspacio()}${tiendaId}`);
  return { ok: true };
}
