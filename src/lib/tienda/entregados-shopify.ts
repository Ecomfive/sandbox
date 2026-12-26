// «Entregado» en Shopify solo (28 nov 2026, pedido de Hernán por lo que vio Beatriz: pedidos ya entregados seguían «en ruta» en Shopify).
// Desde el 1 dic 2026 (regla de Jhokser): entregar un pedido —a mano, Monday o Servientrega— cambia **solo el sistema**, y la prueba del pago que traiga
// la entrega queda como pago previo. En Shopify (y por ahí en iComfly) no cambia nada hasta que el pago esté confirmado desde el sistema («acreditado»
// de Finanzas, o ya «Pagado» sin «no acreditado»). Con el pago confirmado, aquí: (1) se marca «Entregado» cuando Servientrega o Monday registran la
// entrega y (2) se quita el «Entregado» de las entregas que el sistema deshizo. El sistema no pasa nada a «Pagado» solo.
// La corre la carga programada (/api/cron/guias-shopify). Solo servidor.

import { credenciales } from "@/lib/espacios/credenciales";
import { registrarAuditoriaLote, type EntradaAuditoria } from "@/lib/auditoria";
import type { createServiceClient } from "@/lib/supabase/server";
import { filasMondayDe } from "./entregas-monday";
import { marcarEntregadoEnShopify, quitarEntregadoEnShopify } from "./escribir-shopify";
import { ENTREGADO_AUTOMATICO_DESDE, desdeEntregadoAutomatico, pagoParaEntregar } from "./gestion-atc";
import { entregaPrepagadaEnEspera } from "./pago-entrega";
import { etiquetasDe, mismaTiendaUnidad } from "./ordenes-finanzas";
import { appDeTienda, appsDeEntorno } from "./shopify-app";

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
    const app = await appDeTienda(nombre);
    if (!app) continue;
    const unidadIds = (unidades ?? []).filter((u) => mismaTiendaUnidad(nombre, u.nombre as string)).map((u) => u.id as string);
    if (!unidadIds.length) continue;
    // Solo con el pago confirmado (abajo se descartan los «no acreditado», salvo un pago por adelantado que una asesora marcó). Sin la columna del pago por adelantado
    // (migración 1077), se lee igual sin ella.
    const leer = (columnas: string) =>
      supabase
        .from("ven_ordenes")
        .select(columnas)
        .in("unidad_id", unidadIds)
        .eq("estado_entrega", "entregada")
        .is("shopify_entregado_en", null)
        .ilike("estado_pago", "paid")
        .gte("entregada_en", desdeEntregadoAutomatico(new Date()))
        .order("entregada_en", { ascending: false })
        .limit(300);
    let lectura = await leer("id, numero, entregada_en, estado_pago, etiquetas, shopify_entregado_intento_en, pago_anticipado_en");
    if (lectura.error && /pago_anticipado/.test(lectura.error.message)) lectura = await leer("id, numero, entregada_en, estado_pago, etiquetas, shopify_entregado_intento_en");
    const { error } = lectura;
    const ordenes = (lectura.data ?? []) as unknown as Record<string, unknown>[];
    if (error) {
      r.avisos.push(/shopify_entregado/.test(error.message) ? "Falta correr en Supabase la migración 0373 («Entregado» en Shopify)." : `${nombre}: ${error.message}`);
      break;
    }
    const ahora = Date.now();
    const lista = (ordenes ?? []).filter(
      (o) =>
        pagoParaEntregar(etiquetasDe((o.etiquetas as string | null) ?? null), (o.estado_pago as string | null) ?? null, !!o.pago_anticipado_en) &&
        (!o.shopify_entregado_intento_en || ahora - Date.parse(String(o.shopify_entregado_intento_en)) > REINTENTO_MS),
    );
    if (!lista.length) continue;
    const registro = await registrosDeEntrega(supabase, lista.map((o) => o.id as string));
    // Lo de Monday: con el pago ya confirmado, una entrega de ciudad se vuelve a comprobar unas horas después (`entregaPrepagadaEnEspera`).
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
      if (entregaPrepagadaEnEspera("PAID", deMonday.get(o.id as string) ?? [], fuente.startsWith("Servientrega"), Date.now())) continue;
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
      const linea = `Marcado como entregado en Shopify (pago confirmado): lo registró ${fuente}`;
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
  const env = appsDeEntorno(await credenciales());
  const apps = await Promise.all((tiendas ?? []).filter((x) => x.estado === "conectada" && x.escribe_shopify).map(async (t) => ({ t, app: await appDeTienda(t.nombre as string, env) })));
  return apps.flatMap(({ t, app }) => {
      const nombre = t.nombre as string;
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
        .select("id, numero, estado_pago, shopify_entregado_en, shopify_entregado_motivo, shopify_entregado_intento_en")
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
      const linea = `Se quitó el «Entregado» en Shopify: Monday ya no la registra como entregada${pagado ? ". Sigue «Pagado»: Shopify no permite quitarlo" : ""}`;
      await supabase.from("ven_ordenes").update({ shopify_entregado_en: null, shopify_entregado_motivo: null, shopify_entregado_intento_en: null }).eq("id", o.id as string);
      await supabase.from("ven_orden_notas").insert({ orden_id: o.id as string, texto: linea, autor: AUTOR });
      auditoria.push({ accion: "atc_deshacer_entregado", entidad: "ven_ordenes", entidadId: o.id as string, detalle: `${t.nombre} ${o.numero}: ${linea}`.slice(0, 500) });
      r.quitados++;
    }
  }
  await registrarAuditoriaLote(auditoria).catch(() => null);
  return r;
}
