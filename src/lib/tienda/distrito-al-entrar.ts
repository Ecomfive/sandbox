// El «Distrito» de los pedidos que entran (5 dic 2026, pedido de Jhokser): Shopify lo exige al editar a mano la dirección de un pedido de Panamá y el formulario de la
// tienda no lo pide. Lo llama el aviso de un pedido nuevo (`orders/create`), después de responderle a Shopify. Solo en las tiendas conectadas y con «Escribir en
// Shopify» encendido (ClickSi no). Si Shopify no deja, el pedido queda como llegó. Solo servidor; nunca lanza.

import type { SupabaseClient } from "@supabase/supabase-js";
import { agregarDistrito } from "../ventas/direccion-shopify";
import { idDeOrden, llenarDistritoEnShopify } from "./escribir-shopify";
import { appDeDominio } from "./shopify-app";

export async function llenarDistritoAlEntrar(supabase: SupabaseClient, d: { dominio: string; orden: Record<string, unknown> }): Promise<"nada" | "puesto" | "error"> {
  try {
    const dir = (d.orden.shipping_address ?? null) as { country_code?: string | null; address2?: string | null; city?: string | null } | null;
    // Con lo que trae el aviso se descarta sin llamar a nadie lo que no es de Panamá o ya trae distrito.
    if (!dir || d.orden.cancelled_at || !agregarDistrito(dir.country_code, dir.address2, dir.city)) return "nada";
    const dominio = d.dominio.toLowerCase();
    const { data: tienda } = await supabase.from("tiendas").select("estado, escribe_shopify").eq("dominio", dominio).maybeSingle();
    if (!tienda || tienda.estado !== "conectada" || !tienda.escribe_shopify) return "nada";
    const app = appDeDominio(dominio);
    const id = idDeOrden(d.orden);
    if (!app || !id) return "nada";
    return (await llenarDistritoEnShopify(app, id)) ? "puesto" : "nada";
  } catch (e) {
    console.warn(`[distrito] ${d.dominio}: ${e instanceof Error ? e.message : "Shopify no respondió."}`);
    return "error";
  }
}
