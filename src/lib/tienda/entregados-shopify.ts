// «Entregado» en Shopify solo (28 nov 2026, pedido de Hernán por lo que vio Beatriz: pedidos ya entregados seguían «en ruta» en Shopify). Un pedido de
// tienda que el sistema da por entregado se marca entregado en Shopify, pero solo si Servientrega (la guía de SISCORE) o Monday (la fila del reparto)
// registran la entrega: nada se deduce. Solo pedidos entregados desde el 24 nov 2026 (manual ATC), en tiendas con «Escribir en Shopify». Si falta el
// permiso de envíos de esa tienda, no se marca nada y se avisa; si el pedido no está preparado en Shopify, queda el motivo y se reintenta cada 3 horas.
// Al marcarlo, pone «no acreditado» (Beatriz, 28 nov 2026: Shopify lo pasa a «Pagado» al entregarse; Finanzas lo cambia por «acreditado»).
// La corre la carga programada (/api/cron/guias-shopify). Solo servidor.

import { registrarAuditoriaLote, type EntradaAuditoria } from "@/lib/auditoria";
import type { createServiceClient } from "@/lib/supabase/server";
import { entregaConPago } from "@/lib/monday/columnas";
import { cambiarEtiquetasEnShopify, marcarEntregadoEnShopify } from "./escribir-shopify";
import { ENTREGADO_AUTOMATICO_DESDE, desdeEntregadoAutomatico, etiquetasAlEntregar } from "./gestion-atc";
import { etiquetasDe, mismaTiendaUnidad } from "./ordenes-finanzas";
import { appDeTienda } from "./shopify-app";

type Supabase = ReturnType<typeof createServiceClient>;

const AUTOR = "Sistema (entrega registrada)";
const REINTENTO_MS = 3 * 3_600_000;
// 28 nov 2026: marcar «Entregado» en Shopify dispara el WhatsApp «Entregado a destino» de iComfly («¿te llegó bien el producto?»). La primera pasada
// marcó 367 pedidos entregados entre el 24 y el 27 nov y el mensaje les llegó días después, despertando reclamos. Desde entonces: nada antes de
// `ENTREGADO_AUTOMATICO_DESDE` (1 dic 2026) y, después, solo entregas de los últimos días (`desdeEntregadoAutomatico`); lo más viejo se marca a mano.

export interface ResultadoEntregados {
  marcados: number;
  /** Los que no se pudieron marcar (quedan con su motivo). */
  sinMarcar: number;
  /** Los que no alcanzó a ver: van en la próxima pasada. */
  quedan: number;
  avisos: string[];
}

/** Lo que registra la entrega de cada pedido: la guía de Servientrega o la fila de Monday, entregadas. */
async function registrosDeEntrega(supabase: Supabase, ids: string[]): Promise<Map<string, string>> {
  const fuente = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 200) {
    const t = ids.slice(i, i + 200);
    const [g, m, m2] = await Promise.all([
      supabase.from("tienda_guias").select("orden_id, guia").in("orden_id", t).eq("estado_grupo", "entregado"),
      supabase.from("mon_despachos").select("orden_id, forma_pago, monto_cobrado").in("orden_id", t).eq("estado_grupo", "entregado"),
      supabase.from("mon_despachos").select("otras_ordenes, forma_pago, monto_cobrado").overlaps("otras_ordenes", t).eq("estado_grupo", "entregado"),
    ]);
    for (const x of g.data ?? []) fuente.set(x.orden_id as string, `Servientrega (guía ${x.guia})`);
    // De Monday solo cuenta una entrega con su pago anotado (`entregaConPago`).
    const pagadas = <T extends { forma_pago: string | null; monto_cobrado: number | null }>(l: T[] | null) => (l ?? []).filter((x) => entregaConPago(x.forma_pago, x.monto_cobrado));
    for (const x of pagadas(m.data)) if (!fuente.has(x.orden_id as string)) fuente.set(x.orden_id as string, "Monday");
    for (const x of pagadas(m2.data)) for (const id of (x.otras_ordenes as string[] | null) ?? []) if (t.includes(id) && !fuente.has(id)) fuente.set(id, "Monday");
  }
  return fuente;
}

export async function marcarEntregadosEnShopify(supabase: Supabase, hasta: number): Promise<ResultadoEntregados> {
  const r: ResultadoEntregados = { marcados: 0, sinMarcar: 0, quedan: 0, avisos: [] };
  const [{ data: tiendas }, { data: unidades }] = await Promise.all([
    supabase.from("tiendas").select("id, nombre, estado, escribe_shopify"),
    supabase.from("fin_unidades").select("id, nombre, clase").eq("clase", "tienda"),
  ]);
  const auditoria: EntradaAuditoria[] = [];
  if (Date.now() < Date.parse(ENTREGADO_AUTOMATICO_DESDE)) return r;
  for (const t of (tiendas ?? []).filter((x) => x.estado === "conectada" && x.escribe_shopify)) {
    const nombre = t.nombre as string;
    const app = appDeTienda(nombre);
    if (!app) continue;
    const unidadIds = (unidades ?? []).filter((u) => mismaTiendaUnidad(nombre, u.nombre as string)).map((u) => u.id as string);
    if (!unidadIds.length) continue;
    const { data: ordenes, error } = await supabase
      .from("ven_ordenes")
      .select("id, numero, etiquetas, entregada_en, shopify_entregado_intento_en")
      .in("unidad_id", unidadIds)
      .eq("estado_entrega", "entregada")
      .is("shopify_entregado_en", null)
      .gte("entregada_en", desdeEntregadoAutomatico(new Date()))
      .order("entregada_en", { ascending: false })
      .limit(300);
    if (error) {
      r.avisos.push(/shopify_entregado/.test(error.message) ? "Falta correr en Supabase la migración 0373 («Entregado» en Shopify)." : `${nombre}: ${error.message}`);
      break;
    }
    const ahora = Date.now();
    const lista = (ordenes ?? []).filter((o) => !o.shopify_entregado_intento_en || ahora - Date.parse(String(o.shopify_entregado_intento_en)) > REINTENTO_MS);
    if (!lista.length) continue;
    const registro = await registrosDeEntrega(supabase, lista.map((o) => o.id as string));
    for (let i = 0; i < lista.length; i++) {
      if (Date.now() > hasta) {
        r.quedan += lista.length - i;
        break;
      }
      const o = lista[i];
      const fuente = registro.get(o.id as string);
      // Sin la guía de Servientrega ni la fila de Monday entregadas, no se toca Shopify (la entrega la registran ellos).
      if (!fuente || !o.numero) continue;
      try {
        await marcarEntregadoEnShopify(app, String(o.numero));
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Shopify no lo marcó como entregado.";
        if (/permiso|write_/i.test(msg)) {
          r.avisos.push(`${nombre}: ${msg}`);
          r.quedan += lista.length - i;
          break;
        }
        await supabase.from("ven_ordenes").update({ shopify_entregado_motivo: msg.slice(0, 300), shopify_entregado_intento_en: new Date().toISOString() }).eq("id", o.id as string);
        r.sinMarcar++;
        continue;
      }
      // «no acreditado» hasta que Finanzas lo acredite. Si la etiqueta no entra, el «Entregado» ya quedó: se dice en la cronología.
      const antes = etiquetasDe(o.etiquetas as string | null);
      const plan = etiquetasAlEntregar(antes);
      let etiquetas: string[] | null = null;
      let falla = "";
      if (plan.agregar.length) {
        const e = await cambiarEtiquetasEnShopify(app, String(o.numero), plan.agregar, plan.quitar).catch((x: unknown) => ({ etiquetas: antes, error: x instanceof Error ? x.message : "Shopify no respondió" }));
        etiquetas = e.etiquetas.map((x) => x.trim()).filter(Boolean);
        if (e.error) falla = ` (la etiqueta «no acreditado» no entró: ${e.error})`;
      }
      const linea = `Marcado como entregado en Shopify: lo registró ${fuente}${plan.agregar.length && !falla ? "; queda «no acreditado» hasta que Finanzas lo acredite" : falla}`;
      await supabase
        .from("ven_ordenes")
        .update({ shopify_entregado_en: new Date().toISOString(), shopify_entregado_motivo: null, shopify_entregado_intento_en: new Date().toISOString(), ...(etiquetas ? { etiquetas: etiquetas.join(", ") } : {}) })
        .eq("id", o.id as string);
      await supabase.from("ven_orden_notas").insert({ orden_id: o.id as string, texto: linea, autor: AUTOR });
      auditoria.push({ accion: "atc_entregado", entidad: "ven_ordenes", entidadId: o.id as string, detalle: `${nombre} ${o.numero}: ${linea}`.slice(0, 500) });
      r.marcados++;
    }
    if (Date.now() > hasta) break;
  }
  await registrarAuditoriaLote(auditoria).catch(() => null);
  return r;
}
