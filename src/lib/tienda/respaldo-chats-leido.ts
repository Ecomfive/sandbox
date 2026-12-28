import type { SupabaseClient } from "@supabase/supabase-js";

/** Un chat que se acaba de marcar como leído deja de salir sin leer en el respaldo (sin esperar a la próxima vuelta). Nunca lanza; sin la tabla no hay nada que poner al día. */
export async function anotarLeidoEnRespaldo(supabase: SupabaseClient, tiendaId: string, conversacion: number): Promise<void> {
  try {
    await supabase.from("tienda_chats_icomfly").update({ sin_leer: 0 }).eq("tienda_id", tiendaId).eq("conversacion", conversacion).gt("sin_leer", 0);
  } catch {
    // Sin la tabla, no hay nada que poner al día.
  }
}
