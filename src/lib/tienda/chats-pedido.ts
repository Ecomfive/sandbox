import type { SupabaseClient } from "@supabase/supabase-js";

// Los chats de WhatsApp que nombran un pedido pero son de otro número (17 dic 2026). Solo servidor; quien llama revisa antes los permisos y la tienda.

const falta = (m: string) => /pedidos_descartados|column|schema cache/i.test(m);

/** Los chats (de esa tienda) que nombran ese pedido y no están descartados. Sin la migración 1040 no hay descartados: salen todos. */
export async function chatsQueNombran(supabase: SupabaseClient, tiendaId: string, numero: string, limite = 5): Promise<{ conversacion: number; cola: string | null; telefono: string | null }[]> {
  type Fila = { conversacion_id: number; cola: string | null; telefono: string | null; pedidos_descartados?: string[] | null };
  let data: unknown[] | null;
  let error: { message: string } | null;
  ({ data, error } = await supabase.from("tienda_chat_conversaciones").select("conversacion_id, cola, telefono, pedidos_descartados").eq("tienda_id", tiendaId).eq("pedido_citado", numero).limit(limite + 10));
  if (error && falta(error.message)) ({ data, error } = await supabase.from("tienda_chat_conversaciones").select("conversacion_id, cola, telefono").eq("tienda_id", tiendaId).eq("pedido_citado", numero).limit(limite + 10));
  return ((data ?? []) as Fila[])
    .filter((c) => !(c.pedidos_descartados ?? []).includes(numero))
    .slice(0, limite)
    .map((c) => ({ conversacion: Number(c.conversacion_id), cola: c.cola, telefono: c.telefono }));
}

/** Marca esas conversaciones como «no son de este pedido»: dejan de salir como otro número. Devuelve cuántas quedaron marcadas (0 sin la migración 1040). */
export async function descartarChats(supabase: SupabaseClient, tiendaId: string, numero: string, conversaciones: number[]): Promise<number> {
  let hechos = 0;
  for (const c of conversaciones) {
    const { data, error } = await supabase.from("tienda_chat_conversaciones").select("pedidos_descartados").eq("tienda_id", tiendaId).eq("conversacion_id", c).maybeSingle();
    if (error || !data) continue;
    const ya = ((data as { pedidos_descartados?: string[] | null }).pedidos_descartados ?? []).filter((x) => typeof x === "string");
    if (ya.includes(numero)) {
      hechos++;
      continue;
    }
    const { error: e2 } = await supabase.from("tienda_chat_conversaciones").update({ pedidos_descartados: [...ya, numero].slice(-50) }).eq("tienda_id", tiendaId).eq("conversacion_id", c);
    if (!e2) hechos++;
  }
  return hechos;
}
