// Pedidos nuevos «En espera» (26 nov 2026, aviso de atención al cliente: «los pedidos aún no se marcan como en espera»). El manual ATC dice que al
// entrar el pedido queda «En espera» y con la etiqueta «por confirmar datos», y que despacho no lo prepara hasta que la asesora lo confirma (Confirmar en
// la ficha levanta la espera). Lo llama el aviso de Shopify de un pedido nuevo (`orders/create`), después de responderle a Shopify. Solo con la tienda
// conectada, con «Escribir en Shopify» y con «Pedidos nuevos en espera» encendidos (`tiendas.pone_en_espera`, migración 0369). Deja su línea en la
// cronología del pedido (Notas del equipo), también si no se pudo. Solo servidor; nunca lanza.

import type { SupabaseClient } from "@supabase/supabase-js";
import { cambiarEtiquetasEnShopify, idDeOrden, ponerEnEsperaEnShopify } from "./escribir-shopify";
import { ETIQUETA_POR_CONFIRMAR, entraEnEspera, porConfirmar, sigueSinConfirmar } from "./gestion-atc";
import { etiquetasDe, mismaTiendaUnidad } from "./ordenes-finanzas";
import { appDeDominio, appDeTienda } from "./shopify-app";

const AUTOR = "Sistema (pedido nuevo)";

export type ResultadoEspera = "nada" | "en_espera" | "error";

export async function ponerEnEsperaAlEntrar(supabase: SupabaseClient, d: { dominio: string; orden: Record<string, unknown>; origenClave: string | null }): Promise<ResultadoEspera> {
  try {
    const dominio = d.dominio.toLowerCase();
    const { data: tienda, error } = await supabase.from("tiendas").select("id, nombre, estado, escribe_shopify, pone_en_espera").eq("dominio", dominio).maybeSingle();
    // Sin la migración 0369 (`pone_en_espera`) o con la tienda apagada, nada.
    if (error || !tienda || tienda.estado !== "conectada" || !tienda.escribe_shopify || tienda.pone_en_espera !== true) return "nada";
    const numero = typeof d.orden.name === "string" ? d.orden.name : "";
    if (!numero || d.orden.cancelled_at || d.orden.fulfillment_status) return "nada";
    const etiquetas = String(d.orden.tags ?? "")
      .split(",")
      .map((e) => e.trim())
      .filter(Boolean);
    if (!entraEnEspera(etiquetas)) return "nada";
    const app = await appDeDominio(dominio);
    if (!app) return "nada";

    const nota = async (texto: string) => {
      if (!d.origenClave) return;
      const { data: o } = await supabase.from("ven_ordenes").select("id").eq("origen_clave", d.origenClave).maybeSingle();
      if (o) await supabase.from("ven_orden_notas").insert({ orden_id: o.id, texto, autor: AUTOR });
    };
    try {
      // Con el id del aviso: el buscador por número todavía no ve un pedido recién creado.
      const id = idDeOrden(d.orden);
      const puestas = await ponerEnEsperaEnShopify(app, numero, id);
      if (!porConfirmar(etiquetas)) {
        const r = await cambiarEtiquetasEnShopify(app, numero, [ETIQUETA_POR_CONFIRMAR], [], id);
        if (r.error) throw new Error(r.error);
      }
      await nota(puestas ? "Entró «En espera» y con «por confirmar datos»: despacho lo prepara cuando la asesora lo confirme." : "Entró con «por confirmar datos» (Shopify no tenía envíos abiertos para dejar en espera).");
      return "en_espera";
    } catch (e) {
      await nota(`No se pudo dejar en espera al entrar: ${e instanceof Error ? e.message : "Shopify no respondió."} Hay que confirmarlo o dejarlo en espera a mano.`.slice(0, 500));
      return "error";
    }
  } catch {
    return "error";
  }
}

/** Hasta cuántos días atrás se reintenta dejar en espera un pedido que falló al entrar. */
const DIAS_REINTENTO = 7;
/** Cómo empiezan las notas que dicen que un pedido ya quedó resuelto: con ellas no se vuelve a intentar. */
const RESUELTO = /^(Entr\u00f3 |Qued\u00f3 )/;

/**
 * Los pedidos que no se pudieron dejar «En espera» al entrar y siguen sin confirmar ni preparar (1 dic 2026, pedido de Jhokser): se vuelve a intentar, ya
 * con el pedido visible en Shopify. Solo en las tiendas con «Pedidos nuevos en espera». Lo corre la carga programada; si vuelve a fallar, no deja otra nota.
 */
export async function reintentarEsperas(supabase: SupabaseClient, hasta: number): Promise<{ puestas: number; sinPoner: number; quedan: number }> {
  const r = { puestas: 0, sinPoner: 0, quedan: 0 };
  const desde = new Date(Date.now() - DIAS_REINTENTO * 86_400_000).toISOString();
  const { data: fallidas, error } = await supabase.from("ven_orden_notas").select("orden_id").eq("autor", AUTOR).like("texto", "No se pudo dejar en espera al entrar%").gte("creado_en", desde).order("creado_en", { ascending: false }).limit(1000);
  if (error || !fallidas?.length) return r;
  const ids = [...new Set(fallidas.map((n) => n.orden_id as string))];
  const [{ data: tiendas }, { data: unidades }] = await Promise.all([
    supabase.from("tiendas").select("id, nombre, estado, escribe_shopify, pone_en_espera"),
    supabase.from("fin_unidades").select("id, nombre").eq("clase", "tienda"),
  ]);
  for (let i = 0; i < ids.length; i += 200) {
    const parte = ids.slice(i, i + 200);
    const [{ data: notas, error: eN }, { data: ordenes, error: eO }] = await Promise.all([
      supabase.from("ven_orden_notas").select("orden_id, texto").eq("autor", AUTOR).in("orden_id", parte),
      supabase.from("ven_ordenes").select("id, numero, unidad_id, etiquetas, estado_entrega").in("id", parte).eq("estado_entrega", "pendiente"),
    ]);
    if (eN || eO) continue;
    const resueltos = new Set((notas ?? []).filter((n) => RESUELTO.test(String(n.texto))).map((n) => n.orden_id as string));
    for (const o of ordenes ?? []) {
      const etiquetas = etiquetasDe((o.etiquetas as string | null) ?? null);
      if (resueltos.has(o.id as string) || !sigueSinConfirmar(etiquetas)) continue;
      const unidad = (unidades ?? []).find((u) => u.id === o.unidad_id);
      const tienda = (tiendas ?? []).find((t) => t.estado === "conectada" && t.escribe_shopify && t.pone_en_espera === true && unidad && mismaTiendaUnidad(t.nombre as string, unidad.nombre as string));
      const app = tienda ? (await appDeTienda(tienda.nombre as string)) : null;
      if (!app || !o.numero) continue;
      if (Date.now() > hasta) {
        r.quedan++;
        continue;
      }
      try {
        const puestas = await ponerEnEsperaEnShopify(app, String(o.numero));
        let texto = "Qued\u00f3 sin poner en espera: Shopify no tiene envíos abiertos (ya preparado o anulado).";
        if (puestas) {
          const c = porConfirmar(etiquetas) ? null : await cambiarEtiquetasEnShopify(app, String(o.numero), [ETIQUETA_POR_CONFIRMAR], []);
          if (c?.error) throw new Error(c.error);
          if (c) await supabase.from("ven_ordenes").update({ etiquetas: c.etiquetas.join(", ") }).eq("id", o.id as string);
          texto = "Qued\u00f3 «En espera» y con «por confirmar datos» (se reintentó): despacho lo prepara cuando la asesora lo confirme.";
          r.puestas++;
        }
        await supabase.from("ven_orden_notas").insert({ orden_id: o.id as string, texto, autor: AUTOR });
      } catch {
        r.sinPoner++;
      }
    }
  }
  return r;
}
