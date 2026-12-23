import type { SupabaseClient } from "@supabase/supabase-js";

// Los chats de WhatsApp que nombran un pedido pero son de otro número (17 dic 2026). Solo servidor; quien llama revisa antes los permisos y la tienda.

const falta = (m: string) => /pedidos_descartados|descartados_en|column|schema cache/i.test(m);

export interface ChatQueNombra {
  conversacion: number;
  cola: string | null;
  telefono: string | null;
  /** Una asesora lo quitó de arriba del chat de este pedido. */
  descartado: boolean;
  /** Cuándo lo quitó (null: se quitó antes de guardar la fecha, o sin la migración 1076). */
  descartadoEn: string | null;
}

type Fila = { conversacion_id: number; cola: string | null; telefono: string | null; pedidos_descartados?: string[] | null; descartados_en?: Record<string, string> | null };

/**
 * Los chats (de esa tienda) que nombran ese pedido. Sin `conDescartados`, solo los que nadie quitó (lo que se muestra arriba del chat); con él, también los quitados, marcados
 * (22 dic 2026: un chat quitado vuelve a mostrarse si el cliente escribe de nuevo, y se puede volver a poner). Sin la migración 1040 no hay quitados; sin la 1076, no hay fecha.
 */
export async function chatsQueNombran(supabase: SupabaseClient, tiendaId: string, numero: string, limite = 5, opciones: { conDescartados?: boolean } = {}): Promise<ChatQueNombra[]> {
  let data: unknown[] | null;
  let error: { message: string } | null;
  ({ data, error } = await supabase.from("tienda_chat_conversaciones").select("conversacion_id, cola, telefono, pedidos_descartados, descartados_en").eq("tienda_id", tiendaId).eq("pedido_citado", numero).limit(limite + 10));
  if (error && falta(error.message)) ({ data, error } = await supabase.from("tienda_chat_conversaciones").select("conversacion_id, cola, telefono, pedidos_descartados").eq("tienda_id", tiendaId).eq("pedido_citado", numero).limit(limite + 10));
  if (error && falta(error.message)) ({ data, error } = await supabase.from("tienda_chat_conversaciones").select("conversacion_id, cola, telefono").eq("tienda_id", tiendaId).eq("pedido_citado", numero).limit(limite + 10));
  return ((data ?? []) as Fila[])
    .map((c) => {
      const descartado = (c.pedidos_descartados ?? []).includes(numero);
      const en = c.descartados_en && typeof c.descartados_en === "object" ? c.descartados_en[numero] : null;
      return { conversacion: Number(c.conversacion_id), cola: c.cola, telefono: c.telefono, descartado, descartadoEn: descartado && typeof en === "string" && !Number.isNaN(Date.parse(en)) ? en : null };
    })
    .filter((c) => opciones.conDescartados || !c.descartado)
    .slice(0, limite);
}

/**
 * Marca esas conversaciones como «no son de este pedido»: dejan de salir como otro número, y vuelven a salir si el cliente escribe después. Guarda cuándo se quitaron.
 * Devuelve cuántas quedaron marcadas (0 sin la migración 1040).
 */
export async function descartarChats(supabase: SupabaseClient, tiendaId: string, numero: string, conversaciones: number[]): Promise<number> {
  let hechos = 0;
  const ahora = new Date().toISOString();
  for (const c of conversaciones) {
    let leido = await supabase.from("tienda_chat_conversaciones").select("pedidos_descartados, descartados_en").eq("tienda_id", tiendaId).eq("conversacion_id", c).maybeSingle();
    if (leido.error && falta(leido.error.message)) leido = (await supabase.from("tienda_chat_conversaciones").select("pedidos_descartados").eq("tienda_id", tiendaId).eq("conversacion_id", c).maybeSingle()) as typeof leido;
    const data = leido.data as { pedidos_descartados?: string[] | null; descartados_en?: Record<string, string> | null } | null;
    if (leido.error || !data) continue;
    const ya = (data.pedidos_descartados ?? []).filter((x) => typeof x === "string");
    const lista = (ya.includes(numero) ? ya : [...ya, numero]).slice(-50);
    // Quitarlo otra vez renueva la fecha: lo que el cliente escribió antes ya se vio.
    const fechas: Record<string, string> = {};
    for (const n of lista) {
      const f = data.descartados_en?.[n];
      if (n !== numero && typeof f === "string") fechas[n] = f;
    }
    fechas[numero] = ahora;
    let r = await supabase.from("tienda_chat_conversaciones").update({ pedidos_descartados: lista, descartados_en: fechas }).eq("tienda_id", tiendaId).eq("conversacion_id", c);
    // Sin la migración 1076 no hay dónde guardar la fecha: se quita igual.
    if (r.error && falta(r.error.message)) r = await supabase.from("tienda_chat_conversaciones").update({ pedidos_descartados: lista }).eq("tienda_id", tiendaId).eq("conversacion_id", c);
    if (!r.error) hechos++;
  }
  return hechos;
}

/** «Volver a ponerlo arriba»: esas conversaciones vuelven a salir como otro número de ese pedido. Devuelve cuántas quedaron. */
export async function restaurarChats(supabase: SupabaseClient, tiendaId: string, numero: string, conversaciones: number[]): Promise<number> {
  let hechos = 0;
  for (const c of conversaciones) {
    let leido = await supabase.from("tienda_chat_conversaciones").select("pedidos_descartados, descartados_en").eq("tienda_id", tiendaId).eq("conversacion_id", c).maybeSingle();
    if (leido.error && falta(leido.error.message)) leido = (await supabase.from("tienda_chat_conversaciones").select("pedidos_descartados").eq("tienda_id", tiendaId).eq("conversacion_id", c).maybeSingle()) as typeof leido;
    const data = leido.data as { pedidos_descartados?: string[] | null; descartados_en?: Record<string, string> | null } | null;
    if (leido.error || !data) continue;
    const lista = (data.pedidos_descartados ?? []).filter((x) => typeof x === "string" && x !== numero);
    const fechas: Record<string, string> = {};
    for (const n of lista) {
      const f = data.descartados_en?.[n];
      if (typeof f === "string") fechas[n] = f;
    }
    let r = await supabase.from("tienda_chat_conversaciones").update({ pedidos_descartados: lista, descartados_en: fechas }).eq("tienda_id", tiendaId).eq("conversacion_id", c);
    if (r.error && falta(r.error.message)) r = await supabase.from("tienda_chat_conversaciones").update({ pedidos_descartados: lista }).eq("tienda_id", tiendaId).eq("conversacion_id", c);
    if (!r.error) hechos++;
  }
  return hechos;
}
