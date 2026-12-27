import type { SupabaseClient } from "@supabase/supabase-js";
import { comoTexto } from "./editables";

/** Un cambio a mano de un pedido, con el antes y el después: sale en «Cambios a mano» de su ficha en la Reportería. Quien llama ya revisó el permiso. */
export async function anotarCambio(supabase: SupabaseClient, usuario: { id: string | null; nombre: string | null }, ordenId: string, campo: string, antes: unknown, despues: unknown, motivo: string | null, autorizo: string | null = null) {
  await supabase.from("ven_orden_ediciones").insert({
    orden_id: ordenId,
    campo,
    antes: comoTexto(antes)?.slice(0, 300) ?? null,
    despues: comoTexto(despues)?.slice(0, 300) ?? null,
    motivo,
    autorizado_por: autorizo,
    usuario_id: usuario.id,
    usuario_nombre: usuario.nombre,
  });
}
