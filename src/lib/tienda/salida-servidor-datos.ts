import type { SupabaseClient } from "@supabase/supabase-js";
import { esErrorDeVentana, yaSalioElMensaje } from "./chat-tienda";
import { alResponderEnIcomfly, enviarTexto, leerChat } from "./chat-tienda-datos";
import { decidirReintentoDelServidor, type SalidaPendienteVista } from "./salida-servidor";

/**
 * Los mensajes del chat que no salieron, guardados para que el servidor los siga reintentando aunque nadie tenga el chat abierto (31 dic 2026, pedido de Jhokser). Va con los datos de la
 * tabla `tienda_chat_salida` (migración 1268); sin ella, nada de esto hace efecto y el envío sigue como siempre. Aquí no se revisa ningún permiso: quien llama lo hace antes.
 */

export interface SalidaAGuardar {
  clave: string;
  tiendaId: string;
  pedidoId: string | null;
  conversacion: number | null;
  telefono: string;
  texto: string;
  cliente: string | null;
  usuarioId: string | null;
  usuarioNombre: string | null;
  /** `fallido`: una persona tiene que verlo (p. ej. hace falta una plantilla). */
  estado: "pendiente" | "fallido";
  error: string | null;
  /** Dentro de cuántos segundos lo reintenta el servidor. */
  enSegundos: number;
}

const cortar = (t: string | null, n: number) => (t ? t.replace(/\s+/g, " ").trim().slice(0, n) : null);

/** Guarda un envío sin terminar. Si ya estaba guardado (o ya terminó) no hace nada. Nunca lanza: sin la migración devuelve false. */
export async function guardarSalida(supabase: SupabaseClient, s: SalidaAGuardar): Promise<boolean> {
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
  });
  return !error;
}

/** Da por terminado un envío (salió, o una persona lo descartó). Borra el teléfono. Si ya no estaba abierto, no hace nada. */
export async function cerrarSalida(supabase: SupabaseClient, clave: string, estado: "enviado" | "descartado"): Promise<void> {
  const ahora = new Date().toISOString();
  await supabase
    .from("tienda_chat_salida")
    .update({ estado, telefono: null, terminado_en: ahora, actualizado_en: ahora })
    .eq("clave", clave)
    .in("estado", ["pendiente", "fallido"]);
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
};
const COLUMNAS = "id, clave, tienda_id, pedido_id, conversacion, telefono, texto, cliente, creado_por, creado_por_nombre, estado, intentos, ultimo_error, creado_en, proximo_intento";

/** Los mensajes sin enviar (los que se reintentan y los que una persona tiene que ver) de esas tiendas. */
export async function salidasAbiertas(supabase: SupabaseClient, tiendaIds: string[]): Promise<SalidaPendienteVista[]> {
  if (!tiendaIds.length) return [];
  const { data, error } = await supabase.from("tienda_chat_salida").select(COLUMNAS).in("tienda_id", tiendaIds).in("estado", ["pendiente", "fallido"]).order("creado_en", { ascending: false }).limit(200);
  if (error) return [];
  return ((data ?? []) as Fila[]).map((f) => ({
    id: f.id,
    clave: f.clave,
    tiendaId: f.tienda_id,
    pedidoId: f.pedido_id,
    conversacion: f.conversacion,
    estado: f.estado,
    intentos: f.intentos,
    error: f.ultimo_error,
    creadoEn: f.creado_en,
    proximoIntento: f.proximo_intento,
    texto: f.texto.length > 120 ? `${f.texto.slice(0, 117)}…` : f.texto,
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

/** Intenta mandar un envío que ya se tomó. Primero mira que no haya salido ya: mandarlo dos veces es peor que esperar. */
async function intentar(supabase: SupabaseClient, f: Fila): Promise<void> {
  const ahora = Date.now();
  const creado = Date.parse(f.creado_en);
  const quien = f.telefono ?? (f.conversacion !== null ? { conversacion: f.conversacion } : null);
  const terminar = (estado: "enviado") => cerrarSalida(supabase, f.clave, estado);
  if (!quien) return void (await marcar(supabase, f, { estado: "fallido", ultimo_error: "No se sabe a qué número escribirle: respóndelo desde el chat." }));
  const chat = await leerChat(supabase, f.tienda_id, quien).catch(() => null);
  if (chat && !("error" in chat) && yaSalioElMensaje(chat.mensajes, f.texto, creado - 5_000)) return void (await terminar("enviado"));
  const telefono = f.telefono;
  const r = telefono ? await enviarTexto(supabase, f.tienda_id, telefono, f.texto, { id: f.creado_por ?? "", nombre: f.creado_por_nombre ?? "" }).catch(() => ({ error: "No se pudo comunicar con iComfly." })) : { error: "Falta el teléfono: respóndelo desde el chat." };
  if (!r.error) {
    await terminar("enviado");
    if (f.conversacion !== null) await alResponderEnIcomfly(supabase, f.tienda_id, f.conversacion).catch(() => undefined);
    return;
  }
  const d = decidirReintentoDelServidor(r.error, esErrorDeVentana(r.error), f.intentos, creado, ahora);
  if (d.accion === "fallar") return void (await marcar(supabase, f, { estado: "fallido", intentos: f.intentos + 1, ultimo_error: d.motivo.slice(0, 400) }));
  await marcar(supabase, f, { estado: "pendiente", intentos: f.intentos + 1, ultimo_error: r.error.slice(0, 400), proximo_intento: new Date(ahora + d.enSegundos * 1000).toISOString() });
}

async function marcar(supabase: SupabaseClient, f: Fila, cambios: Record<string, unknown>): Promise<void> {
  await supabase.from("tienda_chat_salida").update({ ...cambios, actualizado_en: new Date().toISOString() }).eq("id", f.id).in("estado", ["pendiente", "fallido"]);
}

/** Cuánto se reserva un envío mientras se intenta, para que dos procesos no lo manden a la vez. */
const RESERVA_S = 180;

/**
 * Reintenta los envíos que ya les toca. Cada uno se reserva antes de mandarse (así dos cron o dos personas a la vez no lo duplican) y, si el proceso se corta, vuelve a tocarle a los
 * 3 minutos. Para cuando se acaba `hastaMs` o pasan `limite` envíos. Devuelve cuántos intentó. Nunca lanza.
 */
export async function reintentarDebidas(supabase: SupabaseClient, opciones: { hastaMs?: number; limite?: number; tiendaIds?: string[] } = {}): Promise<number> {
  const fin = opciones.hastaMs ?? Date.now() + 40_000;
  const limite = opciones.limite ?? 10;
  let hechos = 0;
  try {
    let consulta = supabase.from("tienda_chat_salida").select("id").eq("estado", "pendiente").lte("proximo_intento", new Date().toISOString()).order("proximo_intento").limit(limite);
    if (opciones.tiendaIds?.length) consulta = consulta.in("tienda_id", opciones.tiendaIds);
    const { data } = await consulta;
    for (const { id } of (data ?? []) as { id: string }[]) {
      if (Date.now() > fin) break;
      // Reservarlo: solo si sigue pendiente y ya le tocaba.
      const { data: tomadas } = await supabase
        .from("tienda_chat_salida")
        .update({ proximo_intento: new Date(Date.now() + RESERVA_S * 1000).toISOString() })
        .eq("id", id)
        .eq("estado", "pendiente")
        .lte("proximo_intento", new Date().toISOString())
        .select(COLUMNAS);
      const f = (tomadas ?? [])[0] as Fila | undefined;
      if (!f) continue;
      await intentar(supabase, f).catch((e: unknown) => marcar(supabase, f, { ultimo_error: (e instanceof Error ? e.message : "Error").slice(0, 400) }));
      hechos++;
    }
  } catch {
    // Sin la tabla (migración 1268) o sin conexión: no se hace nada.
  }
  return hechos;
}
