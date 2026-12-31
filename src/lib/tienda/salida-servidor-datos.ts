import type { SupabaseClient } from "@supabase/supabase-js";
import { rutaEnCarpeta } from "@/lib/seguridad/ruta-almacen";
import { detectarArchivoWhatsapp, MAX_BYTES_ENVIO } from "@/lib/whatsapp/archivos";
import { esErrorDeVentana, yaSalioElMensaje } from "./chat-tienda";
import { alResponderEnIcomfly, enviarMedia, enviarPlantilla, enviarTexto, leerChat, plantillasAprobadas } from "./chat-tienda-datos";
import { decidirReintentoDelServidor, haySalidaNuestraSinTexto, type SalidaPendienteVista } from "./salida-servidor";

/**
 * Los mensajes del chat que no salieron, guardados para que el servidor los siga reintentando aunque nadie tenga el chat abierto (31 dic 2026, pedido de Jhokser). Textos, archivos y
 * plantillas. Va con los datos de la tabla \`tienda_chat_salida\` (migraciones 1268 y 1269); sin ellas, nada de esto hace efecto y el envío sigue como siempre. Aquí no se revisa ningún permiso:
 * quien llama lo hace antes.
 */

export type TipoDeSalida = "texto" | "archivo" | "plantilla";
export const BUCKET_DE_ADJUNTOS = "whatsapp-importados";

export interface SalidaAGuardar {
  clave: string;
  tiendaId: string;
  pedidoId: string | null;
  conversacion: number | null;
  telefono: string;
  /** El texto, el pie del archivo o la plantilla ya rellenada (para verla y para comparar con el chat). */
  texto: string;
  cliente: string | null;
  usuarioId: string | null;
  usuarioNombre: string | null;
  /** `fallido`: una persona tiene que verlo (p. ej. hace falta una plantilla). */
  estado: "pendiente" | "fallido";
  error: string | null;
  /** Dentro de cuántos segundos lo reintenta el servidor. */
  enSegundos: number;
  tipo?: TipoDeSalida;
  /** De un archivo: dónde quedó guardado (en la carpeta de la tienda) y su nombre. */
  ruta?: string | null;
  nombreArchivo?: string | null;
  plantilla?: { nombre: string; idioma: string; valores: string[] } | null;
  /** El error no dice si salió: antes de reintentar un archivo o plantilla se mira el chat. */
  incierto?: boolean;
}

const cortar = (t: string | null, n: number) => (t ? t.replace(/\s+/g, " ").trim().slice(0, n) : null);

/** Guarda un envío sin terminar. Si ya estaba guardado (o ya terminó) no hace nada. Nunca lanza: sin la migración devuelve false. */
export async function guardarSalida(supabase: SupabaseClient, s: SalidaAGuardar): Promise<boolean> {
  const tipo = s.tipo ?? "texto";
  const { error } = await supabase.from("tienda_chat_salida").insert({
    clave: s.clave,
    tienda_id: s.tiendaId,
    pedido_id: s.pedidoId,
    conversacion: s.conversacion,
    telefono: s.telefono,
    texto: s.texto,
    cliente: cortar(s.cliente, 80),
    creado_por: s.usuarioId,
    creado_por_nombre: cortar(s.usuarioNombre, 120),
    estado: s.estado,
    ultimo_error: cortar(s.error, 400),
    proximo_intento: new Date(Date.now() + s.enSegundos * 1000).toISOString(),
    // Los de archivos y plantillas (migración 1269): solo se mandan si no es un texto, para que un texto siga guardándose sin la 1269.
    ...(tipo === "texto" ? {} : { tipo, ruta: s.ruta ?? null, nombre_archivo: cortar(s.nombreArchivo ?? null, 160), plantilla: s.plantilla ?? null, incierto: s.incierto === true }),
  });
  return !error;
}

/** Borra el archivo guardado de un envío (el que se descartó o ya no se va a mandar). */
async function borrarArchivo(supabase: SupabaseClient, ruta: string | null | undefined): Promise<void> {
  if (ruta) await supabase.storage.from(BUCKET_DE_ADJUNTOS).remove([ruta]).catch(() => undefined);
}

/** Da por terminado un envío (salió, o una persona lo descartó). Borra el teléfono; un archivo descartado se borra también. Si ya no estaba abierto, no hace nada. */
export async function cerrarSalida(supabase: SupabaseClient, clave: string, estado: "enviado" | "descartado"): Promise<void> {
  const ahora = new Date().toISOString();
  const { data } = await supabase
    .from("tienda_chat_salida")
    .update({ estado, telefono: null, terminado_en: ahora, actualizado_en: ahora })
    .eq("clave", clave)
    .in("estado", ["pendiente", "fallido"])
    .select("ruta");
  // Un archivo enviado se deja: iComfly puede estar bajándolo todavía por su enlace.
  if (estado === "descartado") for (const f of (data ?? []) as { ruta?: string | null }[]) await borrarArchivo(supabase, f.ruta);
}

type Fila = {
  id: string;
  clave: string;
  tienda_id: string;
  pedido_id: string | null;
  conversacion: number | null;
  telefono: string | null;
  texto: string;
  cliente: string | null;
  creado_por: string | null;
  creado_por_nombre: string | null;
  estado: "pendiente" | "fallido";
  intentos: number;
  ultimo_error: string | null;
  creado_en: string;
  proximo_intento: string;
  tipo?: TipoDeSalida;
  ruta?: string | null;
  nombre_archivo?: string | null;
  plantilla?: { nombre: string; idioma: string; valores: string[] } | null;
  incierto?: boolean;
};
const COLUMNAS_BASE = "id, clave, tienda_id, pedido_id, conversacion, telefono, texto, cliente, creado_por, creado_por_nombre, estado, intentos, ultimo_error, creado_en, proximo_intento";
const COLUMNAS = `${COLUMNAS_BASE}, tipo, ruta, nombre_archivo, plantilla, incierto`;

/** Lo que se ve de un envío: el texto, o el nombre del archivo con su pie, o la plantilla. */
function textoParaVer(f: Fila): string {
  const base = f.tipo === "archivo" ? `📎 ${f.nombre_archivo || "archivo"}${f.texto ? ` · ${f.texto}` : ""}` : f.tipo === "plantilla" ? `📋 ${f.texto || f.plantilla?.nombre || "plantilla"}` : f.texto;
  return base.length > 120 ? `${base.slice(0, 117)}…` : base;
}

/** Lee los envíos abiertos con las columnas nuevas; sin la migración 1269 vuelve a pedirlos sin ellas (solo textos). */
async function leerAbiertas(supabase: SupabaseClient, armar: (columnas: string) => PromiseLike<{ data: unknown; error: unknown }>): Promise<Fila[]> {
  const r = await armar(COLUMNAS);
  if (!r.error) return (r.data ?? []) as Fila[];
  const sin = await armar(COLUMNAS_BASE);
  return sin.error ? [] : ((sin.data ?? []) as Fila[]);
}

/** Los mensajes sin enviar (los que se reintentan y los que una persona tiene que ver) de esas tiendas. */
export async function salidasAbiertas(supabase: SupabaseClient, tiendaIds: string[]): Promise<SalidaPendienteVista[]> {
  if (!tiendaIds.length) return [];
  const filas = await leerAbiertas(supabase, (columnas) => supabase.from("tienda_chat_salida").select(columnas).in("tienda_id", tiendaIds).in("estado", ["pendiente", "fallido"]).order("creado_en", { ascending: false }).limit(200));
  return filas.map((f) => ({
    id: f.id,
    clave: f.clave,
    tipo: f.tipo ?? "texto",
    tiendaId: f.tienda_id,
    pedidoId: f.pedido_id,
    conversacion: f.conversacion,
    estado: f.estado,
    intentos: f.intentos,
    error: f.ultimo_error,
    creadoEn: f.creado_en,
    proximoIntento: f.proximo_intento,
    texto: textoParaVer(f),
    cliente: f.cliente,
    por: f.creado_por_nombre,
  }));
}

/** La tienda de un envío abierto, para comprobar que quien actúa sobre él ve esa tienda. */
export async function tiendaDeSalida(supabase: SupabaseClient, clave: string): Promise<string | null> {
  const { data } = await supabase.from("tienda_chat_salida").select("tienda_id").eq("clave", clave).in("estado", ["pendiente", "fallido"]).maybeSingle();
  return data ? (data.tienda_id as string) : null;
}

/** Pone un envío para reintentarse ya (lo que pide una persona con «Reintentar ahora»). */
export async function adelantarSalida(supabase: SupabaseClient, clave: string): Promise<void> {
  const ahora = new Date().toISOString();
  await supabase.from("tienda_chat_salida").update({ estado: "pendiente", proximo_intento: ahora, actualizado_en: ahora }).eq("clave", clave).in("estado", ["pendiente", "fallido"]);
}

async function marcar(supabase: SupabaseClient, f: Fila, cambios: Record<string, unknown>): Promise<void> {
  await supabase.from("tienda_chat_salida").update({ ...cambios, actualizado_en: new Date().toISOString() }).eq("id", f.id).in("estado", ["pendiente", "fallido"]);
}

/** Manda un archivo guardado: lo baja, lo revisa por su contenido y lo manda con un enlace temporal. */
async function mandarArchivo(supabase: SupabaseClient, f: Fila, telefono: string): Promise<{ error?: string }> {
  // Aunque la ruta salió de nuestra propia tabla, solo se baja de la carpeta de esa tienda.
  if (!f.ruta || !rutaEnCarpeta(f.ruta, `tienda-chat/${f.tienda_id}/`)) return { error: "El archivo ya no está guardado: vuelve a mandarlo." };
  const { data: archivo, error: errorBajada } = await supabase.storage.from(BUCKET_DE_ADJUNTOS).download(f.ruta);
  if (errorBajada || !archivo) return { error: "El archivo ya no está guardado: vuelve a mandarlo." };
  if (archivo.size > MAX_BYTES_ENVIO) return { error: `El archivo pesa más de ${MAX_BYTES_ENVIO / 1024 / 1024} MB.` };
  const nombre = (f.nombre_archivo ?? "archivo").replace(/[\\/\u0000-\u001f]/g, "").trim().slice(-120) || "archivo";
  const clase = detectarArchivoWhatsapp(new Uint8Array(await archivo.arrayBuffer()), nombre);
  if ("error" in clase) return { error: clase.error };
  const { data: firmada, error: errorUrl } = await supabase.storage.from(BUCKET_DE_ADJUNTOS).createSignedUrl(f.ruta, 3600);
  if (errorUrl || !firmada?.signedUrl) return { error: "No se pudo generar el enlace temporal para enviar el archivo." };
  return enviarMedia(supabase, f.tienda_id, telefono, { url: firmada.signedUrl, tipo: clase.tipo, mime: clase.mime, nombre, pie: f.texto.slice(0, 1024) }, { id: f.creado_por ?? "", nombre: f.creado_por_nombre ?? "" });
}

/** Manda una plantilla guardada, con sus datos y el mismo repaso de siempre (aprobada en la tienda, todas las variables). */
async function mandarPlantilla(supabase: SupabaseClient, f: Fila, telefono: string): Promise<{ error?: string }> {
  const pl = f.plantilla;
  if (!pl || typeof pl.nombre !== "string") return { error: "Faltan los datos de la plantilla: vuelve a mandarla." };
  const lista = await plantillasAprobadas(supabase, f.tienda_id);
  if (!Array.isArray(lista)) return { error: lista.error };
  const p = lista.find((x) => x.nombre === pl.nombre && x.idioma === pl.idioma);
  if (!p) return { error: "Esa plantilla ya no está aprobada en la tienda." };
  const valores = (Array.isArray(pl.valores) ? pl.valores : []).slice(0, p.variables.length).map((v) => String(v ?? "").trim().slice(0, 1000));
  if (valores.length < p.variables.length || valores.some((v) => !v)) return { error: "Completa todas las variables de la plantilla." };
  return enviarPlantilla(supabase, f.tienda_id, telefono, { nombre: p.nombre, idioma: p.idioma, valores, cuerpo: p.cuerpo }, { id: f.creado_por ?? "", nombre: f.creado_por_nombre ?? "" });
}

/** Intenta mandar un envío que ya se tomó. Primero mira que no haya salido ya: mandarlo dos veces es peor que esperar. */
async function intentar(supabase: SupabaseClient, f: Fila): Promise<void> {
  const ahora = Date.now();
  const creado = Date.parse(f.creado_en);
  const tipo = f.tipo ?? "texto";
  const quien = f.telefono ?? (f.conversacion !== null ? { conversacion: f.conversacion } : null);
  if (!quien) return void (await marcar(supabase, f, { estado: "fallido", ultimo_error: "No se sabe a qué número escribirle: respóndelo desde el chat." }));
  const chat = await leerChat(supabase, f.tienda_id, quien).catch(() => null);
  const chatOk = chat && !("error" in chat) ? chat : null;
  if (tipo === "texto") {
    if (chatOk && yaSalioElMensaje(chatOk.mensajes, f.texto, creado - 5_000)) return void (await cerrarSalida(supabase, f.clave, "enviado"));
  } else if (f.incierto || f.intentos > 0) {
    // Un archivo o una plantilla no se puede reconocer por su texto: si el error no aseguraba que no salió y ya hay algo nuestro en el chat desde entonces, no se manda otra vez a ciegas.
    if (!chatOk) return void (await marcar(supabase, f, { proximo_intento: new Date(ahora + 120_000).toISOString() }));
    if (haySalidaNuestraSinTexto(chatOk.mensajes, creado - 5_000))
      return void (await marcar(supabase, f, { estado: "fallido", ultimo_error: "No se sabe si salió: ya hay un archivo o una plantilla nuestra en el chat. Míralo y, si no está, vuelve a mandarlo." }));
  }
  const telefono = f.telefono;
  const caida = { error: "No se pudo comunicar con iComfly." };
  const r = !telefono
    ? { error: "Falta el teléfono: respóndelo desde el chat." }
    : tipo === "archivo"
      ? await mandarArchivo(supabase, f, telefono).catch(() => caida)
      : tipo === "plantilla"
        ? await mandarPlantilla(supabase, f, telefono).catch(() => caida)
        : await enviarTexto(supabase, f.tienda_id, telefono, f.texto, { id: f.creado_por ?? "", nombre: f.creado_por_nombre ?? "" }).catch(() => caida);
  if (!r.error) {
    await cerrarSalida(supabase, f.clave, "enviado");
    if (f.conversacion !== null) await alResponderEnIcomfly(supabase, f.tienda_id, f.conversacion).catch(() => undefined);
    return;
  }
  const d = decidirReintentoDelServidor(r.error, esErrorDeVentana(r.error), f.intentos, creado, ahora);
  if (d.accion === "fallar") return void (await marcar(supabase, f, { estado: "fallido", intentos: f.intentos + 1, ultimo_error: d.motivo.slice(0, 400) }));
  await marcar(supabase, f, { estado: "pendiente", intentos: f.intentos + 1, ultimo_error: r.error.slice(0, 400), proximo_intento: new Date(ahora + d.enSegundos * 1000).toISOString() });
}

/** Cuánto se reserva un envío mientras se intenta, para que dos procesos no lo manden a la vez. */
const RESERVA_S = 180;
/** Los que quedaron «no salió» y nadie atendió en tantos días se quitan (y su archivo se borra). */
const DIAS_PARA_LIMPIAR = 7;

/** Quita los envíos «fallidos» que llevan una semana sin que nadie los atienda y borra sus archivos. */
async function limpiarViejos(supabase: SupabaseClient): Promise<void> {
  const corte = new Date(Date.now() - DIAS_PARA_LIMPIAR * 86_400_000).toISOString();
  const { data } = await supabase.from("tienda_chat_salida").select("clave").eq("estado", "fallido").lt("actualizado_en", corte).limit(50);
  for (const { clave } of (data ?? []) as { clave: string }[]) await cerrarSalida(supabase, clave, "descartado");
}

/**
 * Reintenta los envíos que ya les toca. Cada uno se reserva antes de mandarse (así dos cron o dos personas a la vez no lo duplican) y, si el proceso se corta, vuelve a tocarle a los
 * 3 minutos. Para cuando se acaba `hastaMs` o pasan `limite` envíos. Devuelve cuántos intentó. Nunca lanza.
 */
export async function reintentarDebidas(supabase: SupabaseClient, opciones: { hastaMs?: number; limite?: number; tiendaIds?: string[] } = {}): Promise<number> {
  const fin = opciones.hastaMs ?? Date.now() + 40_000;
  const limite = opciones.limite ?? 10;
  let hechos = 0;
  try {
    if (!opciones.tiendaIds) await limpiarViejos(supabase);
    let consulta = supabase.from("tienda_chat_salida").select("id").eq("estado", "pendiente").lte("proximo_intento", new Date().toISOString()).order("proximo_intento").limit(limite);
    if (opciones.tiendaIds?.length) consulta = consulta.in("tienda_id", opciones.tiendaIds);
    const { data } = await consulta;
    for (const { id } of (data ?? []) as { id: string }[]) {
      if (Date.now() > fin) break;
      // Reservarlo: solo si sigue pendiente y ya le tocaba.
      const reservar = (columnas: string) =>
        supabase
          .from("tienda_chat_salida")
          .update({ proximo_intento: new Date(Date.now() + RESERVA_S * 1000).toISOString() })
          .eq("id", id)
          .eq("estado", "pendiente")
          .lte("proximo_intento", new Date().toISOString())
          .select(columnas);
      const tomadas = await leerAbiertas(supabase, reservar);
      const f = tomadas[0];
      if (!f) continue;
      await intentar(supabase, f).catch((e: unknown) => marcar(supabase, f, { ultimo_error: (e instanceof Error ? e.message : "Error").slice(0, 400) }));
      hechos++;
    }
  } catch {
    // Sin la tabla (migración 1268) o sin conexión: no se hace nada.
  }
  return hechos;
}
