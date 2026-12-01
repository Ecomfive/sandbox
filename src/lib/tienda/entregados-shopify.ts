// «Entregado» en Shopify solo (28 nov 2026, pedido de Hernán por lo que vio Beatriz: pedidos ya entregados seguían «en ruta» en Shopify). Un pedido de
// tienda que el sistema da por entregado se marca entregado en Shopify, pero solo si Servientrega (la guía de SISCORE) o Monday (la fila del reparto)
// registran la entrega: nada se deduce. Solo pedidos entregados desde el 24 nov 2026 (manual ATC), en tiendas con «Escribir en Shopify». Si falta el
// permiso de envíos de esa tienda, no se marca nada y se avisa; si el pedido no está preparado en Shopify, queda el motivo y se reintenta cada 3 horas.
// Entregado y pagado van por separado (1 dic 2026, pedido de Jhokser): aquí (1) se marca «Entregado», (2) se quita el «Entregado» de las entregas que el sistema deshizo y (3) se pasa a «Pagado», con
// «no acreditado», solo cuando la entrega trae la prueba del pago (`pago-entrega.ts`). «Pagado» no se puede quitar en Shopify: por eso va al final. En iComfly debe estar apagado «Marcar como pagado
// al entregar».
// La corre la carga programada (/api/cron/guias-shopify). Solo servidor.

import { registrarAuditoriaLote, type EntradaAuditoria } from "@/lib/auditoria";
import type { createServiceClient } from "@/lib/supabase/server";
import { filasMondayDe } from "./entregas-monday";
import { cambiarEtiquetasEnShopify, marcarEntregadoEnShopify, marcarPagadoEnShopify, quitarEntregadoEnShopify } from "./escribir-shopify";
import { ENTREGADO_AUTOMATICO_DESDE, ETIQUETA_NO_ACREDITADO, desdeEntregadoAutomatico, etiquetasAlPagar } from "./gestion-atc";
import { entregaPrepagadaEnEspera, pagoDeEntrega, type FilaPago, type GuiaPago } from "./pago-entrega";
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
      supabase.from("mon_despachos").select("orden_id").in("orden_id", t).eq("estado_grupo", "entregado"),
      supabase.from("mon_despachos").select("otras_ordenes").overlaps("otras_ordenes", t).eq("estado_grupo", "entregado"),
    ]);
    for (const x of g.data ?? []) fuente.set(x.orden_id as string, `Servientrega (guía ${x.guia})`);
    for (const x of m.data ?? []) if (!fuente.has(x.orden_id as string)) fuente.set(x.orden_id as string, "Monday");
    for (const x of m2.data ?? []) for (const id of (x.otras_ordenes as string[] | null) ?? []) if (t.includes(id) && !fuente.has(id)) fuente.set(id, "Monday");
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
      .select("id, numero, entregada_en, estado_pago, shopify_entregado_intento_en")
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
    // Lo de Monday, para esperar en los pagados por adelantado (`entregaPrepagadaEnEspera`).
    const deMonday = new Map<string, { estado_grupo: string; forma_pago: string | null; actualizado_monday: string | null }[]>();
    let sinMonday = false;
    for (let i = 0; i < lista.length; i += 200) {
      const m = await filasMondayDe(supabase, lista.slice(i, i + 200).map((o) => o.id as string), "orden_id, estado_grupo, forma_pago, actualizado_monday");
      if (m.error) sinMonday = true;
      for (const x of (m.data ?? []) as unknown as { orden_id: string; estado_grupo: string; forma_pago: string | null; actualizado_monday: string | null }[]) deMonday.set(x.orden_id, [...(deMonday.get(x.orden_id) ?? []), x]);
    }
    // Sin saber lo de Monday, no se marca nada en esta pasada.
    if (sinMonday) continue;
    for (let i = 0; i < lista.length; i++) {
      if (Date.now() > hasta) {
        r.quedan += lista.length - i;
        break;
      }
      const o = lista[i];
      const fuente = registro.get(o.id as string);
      // Sin la guía de Servientrega ni la fila de Monday entregadas, no se toca Shopify (la entrega la registran ellos).
      if (!fuente || !o.numero) continue;
      if (entregaPrepagadaEnEspera((o.estado_pago as string | null) ?? null, deMonday.get(o.id as string) ?? [], fuente.startsWith("Servientrega"), Date.now())) continue;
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
      const linea = `Marcado como entregado en Shopify: lo registró ${fuente}`;
      await supabase
        .from("ven_ordenes")
        .update({ shopify_entregado_en: new Date().toISOString(), shopify_entregado_motivo: null, shopify_entregado_intento_en: new Date().toISOString() })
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

/** Las tiendas conectadas con «Escribir en Shopify», con sus claves y sus unidades de Finanzas. */
async function tiendasQueEscriben(supabase: Supabase) {
  const [{ data: tiendas }, { data: unidades }] = await Promise.all([
    supabase.from("tiendas").select("id, nombre, estado, escribe_shopify"),
    supabase.from("fin_unidades").select("id, nombre, clase").eq("clase", "tienda"),
  ]);
  return (tiendas ?? [])
    .filter((x) => x.estado === "conectada" && x.escribe_shopify)
    .flatMap((t) => {
      const nombre = t.nombre as string;
      const app = appDeTienda(nombre);
      const unidadIds = (unidades ?? []).filter((u) => mismaTiendaUnidad(nombre, u.nombre as string)).map((u) => u.id as string);
      return app && unidadIds.length ? [{ nombre, app, unidadIds }] : [];
    });
}

/** Cuántos días atrás se revisan las entregas que se deshicieron. */
const DIAS_DESHECHAS = 60;

/** Quita el «Entregado» en Shopify de los pedidos cuya entrega el sistema deshizo (Monday ya no la registra). El pago no se toca. */
export async function quitarEntregadosDeshechos(supabase: Supabase, hasta: number): Promise<{ quitados: number; sinQuitar: number }> {
  const r = { quitados: 0, sinQuitar: 0 };
  const desde = new Date(Date.now() - DIAS_DESHECHAS * 86_400_000).toISOString();
  const { data: eventos, error } = await supabase.from("ven_orden_eventos").select("orden_id, creado_en").eq("tipo", "fase").eq("fase_antes", "entregada").like("detalle", "Monday ya no la registra como entregada%").gte("creado_en", desde).order("creado_en", { ascending: false }).limit(1000);
  // Cuándo se deshizo (la última vez) la entrega de cada pedido.
  const deshecha = new Map<string, string>();
  for (const e of error ? [] : (eventos ?? [])) if (!deshecha.has(e.orden_id as string)) deshecha.set(e.orden_id as string, String(e.creado_en));
  const ids = [...deshecha.keys()];
  if (!ids.length) return r;
  const auditoria: EntradaAuditoria[] = [];
  for (const t of await tiendasQueEscriben(supabase)) {
    const ordenes = [];
    for (let i = 0; i < ids.length; i += 200) {
      const { data } = await supabase
        .from("ven_ordenes")
        .select("id, numero, estado_pago, etiquetas, shopify_entregado_en, shopify_entregado_motivo, shopify_entregado_intento_en")
        .in("id", ids.slice(i, i + 200))
        .in("unidad_id", t.unidadIds)
        // Abiertas otra vez, o ya devueltas: cualquiera que el sistema no tenga entregada.
        .neq("fase", "entregada")
        .not("shopify_entregado_en", "is", null);
      ordenes.push(...(data ?? []));
    }
    for (const o of ordenes) {
      if (Date.now() > hasta) break;
      // Un «Entregado» puesto después (una asesora, con su evidencia) se respeta.
      if (Date.parse(String(o.shopify_entregado_en)) > Date.parse(deshecha.get(o.id as string)!)) continue;
      if (o.shopify_entregado_motivo && o.shopify_entregado_intento_en && Date.now() - Date.parse(String(o.shopify_entregado_intento_en)) < REINTENTO_MS) continue;
      try {
        await quitarEntregadoEnShopify(t.app, String(o.numero));
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Shopify no quitó el «Entregado».";
        await supabase.from("ven_ordenes").update({ shopify_entregado_motivo: msg.slice(0, 300), shopify_entregado_intento_en: new Date().toISOString() }).eq("id", o.id as string);
        r.sinQuitar++;
        continue;
      }
      const pagado = /^paid$/i.test(String(o.estado_pago ?? ""));
      let etiquetas: string[] | null = null;
      const sobra = pagado ? [] : etiquetasDe(o.etiquetas as string | null).filter((e) => e.toLowerCase() === ETIQUETA_NO_ACREDITADO);
      if (sobra.length) {
        const e = await cambiarEtiquetasEnShopify(t.app, String(o.numero), [], sobra).catch(() => null);
        if (e && !e.error) etiquetas = e.etiquetas.map((x) => x.trim()).filter(Boolean);
      }
      const linea = `Se quitó el «Entregado» en Shopify: Monday ya no la registra como entregada${pagado ? ". Sigue «Pagado»: Shopify no permite quitarlo" : ""}`;
      await supabase.from("ven_ordenes").update({ shopify_entregado_en: null, shopify_entregado_motivo: null, shopify_entregado_intento_en: null, ...(etiquetas ? { etiquetas: etiquetas.join(", ") } : {}) }).eq("id", o.id as string);
      await supabase.from("ven_orden_notas").insert({ orden_id: o.id as string, texto: linea, autor: AUTOR });
      auditoria.push({ accion: "atc_deshacer_entregado", entidad: "ven_ordenes", entidadId: o.id as string, detalle: `${t.nombre} ${o.numero}: ${linea}`.slice(0, 500) });
      r.quitados++;
    }
  }
  await registrarAuditoriaLote(auditoria).catch(() => null);
  return r;
}

/** Cuántos días después de marcarse entregado se sigue esperando la prueba del pago (el repartidor puede subir la foto más tarde). */
const DIAS_ESPERA_PAGO = 7;

/** Pasa a «Pagado» en Shopify, con «no acreditado», los pedidos entregados que ya traen la prueba del pago (`pagoDeEntrega`). */
export async function marcarPagadosEnShopify(supabase: Supabase, hasta: number): Promise<{ pagados: number; sinMarcar: number; avisos: string[] }> {
  const r = { pagados: 0, sinMarcar: 0, avisos: [] as string[] };
  if (Date.now() < Date.parse(ENTREGADO_AUTOMATICO_DESDE)) return r;
  const hace = new Date(Date.now() - DIAS_ESPERA_PAGO * 86_400_000).toISOString();
  const desde = hace > ENTREGADO_AUTOMATICO_DESDE ? hace : ENTREGADO_AUTOMATICO_DESDE;
  const auditoria: EntradaAuditoria[] = [];
  for (const t of await tiendasQueEscriben(supabase)) {
    const { data: ordenes, error } = await supabase
      .from("ven_ordenes")
      .select("id, numero, total, etiquetas")
      .in("unidad_id", t.unidadIds)
      .eq("estado_entrega", "entregada")
      .ilike("estado_pago", "pending")
      .gte("shopify_entregado_en", desde)
      .order("shopify_entregado_en", { ascending: false })
      .limit(1000);
    if (error || !ordenes?.length) continue;
    const ids = ordenes.map((o) => o.id as string);
    const filas = new Map<string, FilaPago[]>();
    const guias = new Map<string, GuiaPago[]>();
    let leido = true;
    for (let i = 0; i < ids.length && leido; i += 200) {
      const parte = ids.slice(i, i + 200);
      const [m, g] = await Promise.all([
        filasMondayDe(supabase, parte, "orden_id, estado_grupo, forma_pago, monto_cobrado, comprobantes"),
        supabase.from("tienda_guias").select("orden_id, guia, estado, estado_grupo").in("orden_id", parte),
      ]);
      if (m.error || g.error) leido = false;
      for (const x of (m.data ?? []) as unknown as (FilaPago & { orden_id: string })[]) filas.set(x.orden_id, [...(filas.get(x.orden_id) ?? []), x]);
      for (const x of (g.data ?? []) as unknown as (GuiaPago & { orden_id: string })[]) guias.set(x.orden_id, [...(guias.get(x.orden_id) ?? []), x]);
    }
    // Sin saber cómo pagó, no se cobra nada.
    if (!leido) continue;
    for (const o of ordenes) {
      if (Date.now() > hasta) break;
      const id = o.id as string;
      const prueba = pagoDeEntrega(Number(o.total ?? 0), filas.get(id) ?? [], guias.get(id) ?? []);
      if (!prueba || !o.numero) continue;
      try {
        await marcarPagadoEnShopify(t.app, String(o.numero));
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Shopify no lo marcó como pagado.";
        r.sinMarcar++;
        r.avisos.push(`${t.nombre} ${o.numero}: ${msg}`);
        if (/permiso|write_/i.test(msg)) break;
        continue;
      }
      const antes = etiquetasDe(o.etiquetas as string | null);
      const plan = etiquetasAlPagar(antes);
      let etiquetas: string[] | null = null;
      let falla = "";
      if (plan.agregar.length) {
        const e = await cambiarEtiquetasEnShopify(t.app, String(o.numero), plan.agregar, plan.quitar).catch((x: unknown) => ({ etiquetas: antes, error: x instanceof Error ? x.message : "Shopify no respondió" }));
        etiquetas = e.etiquetas.map((x) => x.trim()).filter(Boolean);
        if (e.error) falla = ` (la etiqueta «no acreditado» no entró: ${e.error})`;
      }
      const linea = `Marcado como pagado en Shopify. ${prueba}${plan.agregar.length && !falla ? "; queda «no acreditado» hasta que Finanzas lo acredite" : falla}`;
      await supabase.from("ven_ordenes").update({ estado_pago: "PAID", ...(etiquetas ? { etiquetas: etiquetas.join(", ") } : {}) }).eq("id", id);
      await supabase.from("ven_orden_notas").insert({ orden_id: id, texto: linea, autor: AUTOR });
      auditoria.push({ accion: "atc_pagado", entidad: "ven_ordenes", entidadId: id, detalle: `${t.nombre} ${o.numero}: ${linea}`.slice(0, 500) });
      r.pagados++;
    }
    if (Date.now() > hasta) break;
  }
  await registrarAuditoriaLote(auditoria).catch(() => null);
  return r;
}
