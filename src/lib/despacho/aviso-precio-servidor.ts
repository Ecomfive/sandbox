import "server-only";
// El aviso urgente de «el cliente dice otro precio» (31 dic 2026, pedido de María José): el delivery está en la puerta esperando, así que al asesor
// de esa tienda (edición en Pedidos de tienda) le llega en «Para ti» y se le pone en rojo Pedidos de tienda. Se quita solo cuando
// alguien responde o el delivery marca el pedido, no al entrar a la pantalla. Si el aviso falla, lo pedido sigue igual.

import type { SupabaseClient } from "@supabase/supabase-js";
import { PREFIJO_PRECIO } from "@/lib/avisos-urgentes";
import { leerTiendasPermitidas } from "@/lib/finanzas/tiendas-permitidas";
import { aQuienAvisarPrecio } from "./otro-precio";
import { personasConModulos } from "@/lib/whatsapp/personas-crm";

const hrefDe = (itemId: string) => `/tienda-pedidos?precio=${itemId}`;
const plata = (n: number) => `$${n.toFixed(2)}`;

export async function avisarPrecio(
  supabase: SupabaseClient,
  p: { itemId: string; unidadId: string | null; numero: string; tienda: string | null; delivery: string; original: number; cliente: number },
): Promise<void> {
  // Sin tienda (el usuario de prueba) no hay a quién avisar.
  if (!p.unidadId) return;
  try {
    const personas = (await personasConModulos(supabase, ["tienda-pedidos"])).filter((x) => !x.soloLectura);
    if (!personas.length) return;
    const { data, error } = await supabase
      .from("perfiles")
      .select("id, tiendas_permitidas")
      .in("id", personas.map((x) => x.id));
    if (error) return;
    const suyas = aQuienAvisarPrecio((data ?? []).map((x) => ({ id: x.id as string, tiendas: leerTiendasPermitidas(x.tiendas_permitidas) })), p.unidadId);
    if (!suyas.length) return;
    await supabase.from("notificaciones_usuario").insert(
      suyas.map((id) => ({
        usuario_id: id,
        tipo: "tarea",
        titulo: `${PREFIJO_PRECIO}: #${p.numero}${p.tienda ? ` (${p.tienda})` : ""}`,
        texto: `${p.delivery} está con el cliente. En el sistema ${plata(p.original)}; el cliente muestra ${plata(p.cliente)}. Responde arriba en Pedidos de tienda.`,
        href: hrefDe(p.itemId),
        autor_id: null,
        autor_nombre: p.delivery,
      })),
    );
  } catch {
    // El pedido de precio ya quedó guardado y sale en Pedidos de tienda.
  }
}

/** Ya se respondió (o el delivery marcó el pedido): se quita el rojo a todos. */
export async function quitarAvisoPrecio(supabase: SupabaseClient, itemId: string): Promise<void> {
  try {
    await supabase.from("notificaciones_usuario").update({ leida_en: new Date().toISOString() }).eq("href", hrefDe(itemId)).is("leida_en", null);
  } catch {
    // Queda como aviso sin leer: la persona lo marca.
  }
}
