// La lectura de los chats para crear las tareas que quedaron pendientes (3 dic 2026). La corre `/api/cron/tareas-ia` (los chats que se quedaron quietos) y el
// botón «Resolver» (ese chat, al cerrarlo). Cada lectura es un pedido a la IA («crm»: Claude si hay clave), anotado en Consumo de IA. Solo servidor.

import { registrarAuditoria } from "@/lib/auditoria";
import { esTelefonoInterno } from "@/lib/crm/chat-interno";
import { hoyPanama } from "@/lib/proveedor/fechas";
import { pedirIA, proveedorTexto } from "@/lib/publicaciones/ia/proveedor";
import type { createServiceClient } from "@/lib/supabase/server";
import type { MensajeActividad } from "@/lib/whatsapp/actividad";
import { mensajesOcultos } from "@/lib/whatsapp/ocultos";
import { MENSAJES_PARA_TAREAS, esTareaRepetida, leerTareasIA, pedidoTareas } from "./tareas-ia";

type Supabase = ReturnType<typeof createServiceClient>;

/** Cuánto tiene que llevar quieto un chat para leerlo (si el equipo está contestando, todavía no queda nada «pendiente»). */
const MINUTOS_QUIETO = 20;
/** Hasta cuándo atrás se miran chats con mensajes. */
const HORAS_ATRAS = 36;
/** Una tarea hecha hace menos de esto no se vuelve a crear. */
const DIAS_HECHAS = 14;
/** Chats por pasada del cron, de a pocos a la vez. */
const MAX_POR_PASADA = 24;
const A_LA_VEZ = 4;

export interface ChatParaTareas {
  id: string;
  dropshipper_id: string | null;
  asignada_a: string | null;
}

/** Lee un chat y crea las tareas que falten. Devuelve cuántas creó. No lanza. */
export async function crearTareasDeChat(supabase: Supabase, chat: ChatParaTareas): Promise<number> {
  try {
    const desde = new Date(Date.now() - DIAS_HECHAS * 864e5).toISOString();
    const filtro = chat.dropshipper_id ? `conversacion_id.eq.${chat.id},dropshipper_id.eq.${chat.dropshipper_id}` : `conversacion_id.eq.${chat.id}`;
    const [ocultos, mensajesR, anotadasR] = await Promise.all([
      mensajesOcultos(supabase, chat.id),
      supabase.from("whatsapp_mensajes").select("id, direccion, tipo, texto, momento, autor_id").eq("conversacion_id", chat.id).neq("direccion", "nota").neq("tipo", "reaccion").order("momento", { ascending: false }).limit(MENSAJES_PARA_TAREAS),
      supabase.from("tareas_dropshipper").select("titulo, estado, hecha_en").or(filtro).or(`estado.neq.hecha,hecha_en.gte."${desde}"`).limit(100),
    ]);
    if (mensajesR.error || anotadasR.error) return 0;
    const mensajes = ((mensajesR.data ?? []) as (MensajeActividad & { autor_id: string | null })[]).filter((m) => !ocultos.has(m.id)).reverse();
    if (!mensajes.some((m) => m.direccion === "entrante")) return 0;
    const anotadas = (anotadasR.data ?? []).map((t) => String(t.titulo));
    const pedido = pedidoTareas(mensajes, anotadas);
    const r = await pedirIA({ instrucciones: pedido.instrucciones, texto: pedido.texto, imagenes: [] }, false, { operacion: "tareas_chat_whatsapp", modulo: "crm-dropshippers", usuario: null, referencia: chat.id }, "crm");
    if ("error" in r) {
      console.error("CRM: la IA no pudo leer las tareas de un chat", chat.id, r.error);
      return 0;
    }
    const nuevas = leerTareasIA(r.texto).filter((t, i, todas) => !esTareaRepetida(t.titulo, [...anotadas, ...todas.slice(0, i).map((x) => x.titulo)]));
    if (!nuevas.length) return 0;
    // A cargo de quien lleva el chat; si nadie, de quien contestó de último. Vence mañana, para que la campana avise y no se quede olvidada.
    const responsable = chat.asignada_a ?? [...mensajes].reverse().find((m) => m.autor_id)?.autor_id ?? null;
    const manana = new Date(Date.parse(`${hoyPanama()}T00:00:00Z`) + 864e5).toISOString().slice(0, 10);
    const { error } = await supabase.from("tareas_dropshipper").insert(
      nuevas.map((t) => ({ titulo: t.titulo, detalle: t.detalle, vence: manana, origen: "ia", conversacion_id: chat.id, dropshipper_id: chat.dropshipper_id, responsable_id: responsable })),
    );
    if (error) {
      console.error("CRM: no se pudo guardar la tarea de la IA (¿falta la migración 0999?)", error.message);
      return 0;
    }
    for (const t of nuevas) await registrarAuditoria({ accion: "crear_tarea_crm", entidad: "whatsapp_conversaciones", entidadId: chat.id, detalle: `${t.titulo} (la creó la IA)` });
    return nuevas.length;
  } catch (e) {
    console.error("CRM: tareas de la IA", chat.id, e instanceof Error ? e.message : e);
    return 0;
  }
}

/**
 * Los chats que se quedaron quietos y no se han leído desde su último mensaje: se leen hasta `MAX_POR_PASADA` o hasta que se acabe el tiempo (lo que falte,
 * en la próxima). No lee los chats entre números de la empresa ni los de Dirección. Sin la migración 0999 o sin clave de IA, no hace nada.
 */
export async function crearTareasPendientes(supabase: Supabase, ms = 45_000): Promise<{ leidos: number; creadas: number } | { omitido: string }> {
  if ((await proveedorTexto("crm")) === null) return { omitido: "No hay IA configurada." };
  const limite = Date.now() + ms;
  const quieto = new Date(Date.now() - MINUTOS_QUIETO * 60_000).toISOString();
  const atras = new Date(Date.now() - HORAS_ATRAS * 3_600_000).toISOString();
  const [{ data, error }, numeros] = await Promise.all([
    supabase.from("whatsapp_conversaciones").select("id, dropshipper_id, asignada_a, telefono, area, ultimo_mensaje_en, tareas_ia_en").gte("ultimo_mensaje_en", atras).lte("ultimo_mensaje_en", quieto).neq("area", "direccion").is("oculta_en", null).order("ultimo_mensaje_en", { ascending: false }).limit(500),
    supabase.from("whatsapp_numeros").select("numero"),
  ]);
  if (error) return { omitido: /tareas_ia_en/.test(error.message) ? "Falta correr la migración 0999 en Supabase." : error.message };
  const digitos = (t: unknown) => String(t ?? "").replace(/\D/g, "");
  const empresa = new Set((numeros.data ?? []).map((n) => digitos(n.numero)).filter((d) => d.length >= 7));
  const pendientes = (data ?? [])
    .filter((c) => !esTelefonoInterno(c.telefono as string) && !empresa.has(digitos(c.telefono)))
    .filter((c) => !c.tareas_ia_en || Date.parse(c.tareas_ia_en as string) < Date.parse(c.ultimo_mensaje_en as string))
    .slice(0, MAX_POR_PASADA);
  let leidos = 0;
  let creadas = 0;
  for (let i = 0; i < pendientes.length && Date.now() < limite; i += A_LA_VEZ) {
    await Promise.all(
      pendientes.slice(i, i + A_LA_VEZ).map(async (c) => {
        // Se marca como leído antes: dos pasadas a la vez no lo pagan dos veces.
        await supabase.from("whatsapp_conversaciones").update({ tareas_ia_en: new Date().toISOString() }).eq("id", c.id);
        leidos++;
        creadas += await crearTareasDeChat(supabase, c as ChatParaTareas);
      }),
    );
  }
  return { leidos, creadas };
}
