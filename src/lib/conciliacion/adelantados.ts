// Cobros de tiendas: los pagos por adelantado que esperan el dinero y los pedidos acreditados a mano que faltan por marcar «Pagado» (27 dic 2026, pedido de María José).
// Solo servidor: quien llama ya revisó el permiso y pasa sus tiendas.

import type { SupabaseClient } from "@supabase/supabase-js";
import { listarEnShopify } from "@/lib/tienda/comprobantes-shopify";
import { cerradoPorFinanzas } from "@/lib/tienda/gestion-atc";
import { etiquetasDe } from "@/lib/tienda/ordenes-finanzas";
import { COLUMNAS_PAGO, esperaPago, NO_APARECE, type PagoDePedido } from "@/lib/tienda/pago-anticipado";
import type { AppTienda } from "@/lib/tienda/shopify-app";
import { COBROS_DESDE } from "./cobros-tiendas";
import { anotar, porTrozos, sinAlmohadilla, type PedidoVista, type TiendaCobros } from "./cobros-tiendas-datos";

type Fila = Record<string, unknown>;

export interface AdelantadoVista {
  ordenId: string;
  numero: string;
  tienda: string;
  unidadId: string;
  mes: string;
  total: number;
  marcadoEn: string;
  marcadoPor: string | null;
  comprobantes: { id: string; pdf: boolean }[];
  /** Lo último que se le preguntó al asesor porque el dinero no aparece, con su respuesta. */
  pregunta: { texto: string; en: string; respuesta: string | null; por: string | null } | null;
}

/** Los comprobantes de un pedido quedan en la lista de Conciliación al momento, sin esperar al próximo cruce. */
export async function registrarComprobantesDeAsesor(supabase: SupabaseClient, app: AppTienda, orden: { id: string; numero: string; unidad: string; total: number | null }): Promise<void> {
  const nuevos = new Map<string, Fila>();
  for (const a of await listarEnShopify(app, orden.numero)) if (a.url) nuevos.set(`asesor|${orden.id}|${a.id}`, { origen: "asesor", orden_id: orden.id, tienda: orden.unidad, fuente: { tipo: "url", url: a.url }, esperado: orden.total });
  if (nuevos.size) await anotar(supabase, nuevos);
}

/** Los pagados por adelantado que siguen esperando el dinero, del que más espera al que menos. */
export async function cargarAdelantados(supabase: SupabaseClient, tiendas: readonly TiendaCobros[]): Promise<AdelantadoVista[]> {
  const { data, error } = await supabase
    .from("ven_ordenes")
    .select(`id, numero, unidad_id, fecha, total, pago_anticipado_por, ${COLUMNAS_PAGO}`)
    .in("unidad_id", tiendas.map((t) => t.id))
    .gte("fecha", COBROS_DESDE)
    .not("pago_anticipado_en", "is", null)
    .neq("estado_entrega", "cancelada")
    .order("pago_anticipado_en")
    .limit(500);
  if (error) throw new Error(error.message);
  const ordenes = ((data ?? []) as unknown as (PagoDePedido & Fila)[]).filter(esperaPago);
  if (!ordenes.length) return [];
  const ids = ordenes.map((o) => String(o.id));
  const [comprobantes, preguntas] = await Promise.all([
    porTrozos<Fila>(ids, (t) => supabase.from("cob_comprobantes").select("id, orden_id, fuente").eq("origen", "asesor").in("orden_id", t).order("creado_en").order("id")),
    porTrozos<Fila>(ids, (t) => supabase.from("rep_observaciones").select("id, orden_id, texto, creado_en, respuesta, respondida_por_nombre").eq("sobre", "deposito").like("texto", `${NO_APARECE}%`).is("resuelta_en", null).in("orden_id", t).order("creado_en").order("id")),
  ]);
  const nombreDe = new Map(tiendas.map((t) => [t.id, t.nombre]));
  return ordenes.map((o) => {
    const x = preguntas.findLast((p) => p.orden_id === o.id);
    return {
      ordenId: String(o.id),
      numero: sinAlmohadilla(o.numero),
      tienda: nombreDe.get(String(o.unidad_id)) ?? "",
      unidadId: String(o.unidad_id),
      mes: String(o.fecha).slice(0, 7),
      total: Number(o.total) || 0,
      marcadoEn: String(o.pago_anticipado_en),
      marcadoPor: (o.pago_anticipado_por as string | null) ?? null,
      comprobantes: comprobantes.filter((c) => c.orden_id === o.id).map((c) => ({ id: String(c.id), pdf: /\.pdf(\?|$)/i.test(String((c.fuente as { url?: string; ref?: string }).url ?? "")) })),
      pregunta: x ? { texto: String(x.texto), en: String(x.creado_en), respuesta: (x.respuesta as string | null) ?? null, por: (x.respondida_por_nombre as string | null) ?? null } : null,
    };
  });
}

/** ¿Se puede pasar a «Pagado» uno que se acreditó fuera del cruce del banco? Tiene «acreditado» y Shopify todavía no lo tiene pagado. */
const faltaPagar = (o: Fila) => cerradoPorFinanzas(etiquetasDe((o.etiquetas as string | null) ?? null), null) && !/^paid$/i.test(String(o.estado_pago ?? "")) && o.estado_entrega !== "cancelada";

/** Los acreditados a mano (en la ficha o en la Reportería), sin una línea del banco, que faltan por marcar «Pagado» en Shopify. */
export async function acreditadosAMano(supabase: SupabaseClient, tiendas: readonly TiendaCobros[], soloIds?: readonly string[]): Promise<(PedidoVista & { fechaBanco: string | null })[]> {
  const columnas = "id, numero, unidad_id, fecha, total, etiquetas, estado_pago, estado_entrega, acreditado_en";
  let q = supabase.from("ven_ordenes").select(columnas).in("unidad_id", tiendas.map((t) => t.id)).ilike("etiquetas", "%acreditado%").not("estado_pago", "ilike", "paid").order("fecha").order("id").limit(1000);
  q = soloIds ? q.in("id", [...soloIds]) : q.gte("fecha", COBROS_DESDE);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const ordenes = ((data ?? []) as Fila[]).filter(faltaPagar);
  if (!ordenes.length) return [];
  const delBanco = new Set((await porTrozos<{ orden_id: string }>(ordenes.map((o) => String(o.id)), (t) => supabase.from("cob_pedidos").select("orden_id").in("orden_id", t).order("orden_id").order("id"))).map((x) => x.orden_id));
  const nombreDe = new Map(tiendas.map((t) => [t.id, t.nombre]));
  return ordenes
    .filter((o) => !delBanco.has(String(o.id)))
    .map((o) => ({
      id: String(o.id),
      propina: 0,
      propinaPara: null,
      propinaSemana: null,
      parcial: false,
      falta: 0,
      ordenId: String(o.id),
      numero: sinAlmohadilla(o.numero),
      tienda: nombreDe.get(String(o.unidad_id)) ?? "",
      unidadId: String(o.unidad_id),
      mes: String(o.fecha).slice(0, 7),
      esperado: Number(o.total) || 0,
      cobrado: Number(o.total) || 0,
      acreditado: true,
      error: null,
      pagado: false,
      propuesto: false,
      por: null,
      motivo: null,
      comprobanteId: null,
      fechaBanco: o.acreditado_en ? String(o.acreditado_en).slice(0, 10) : null,
    }));
}
