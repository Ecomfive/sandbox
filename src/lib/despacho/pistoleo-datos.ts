// Despacho › pistoleo: lo que lee la página de la base (migración 1075). Sin la migración, la página lo dice en vez de romperse.

import type { SupabaseClient } from "@supabase/supabase-js";
import { COLUMNAS_PAGO, esperaPago, noSeCobra, type PagoDePedido } from "@/lib/tienda/pago-anticipado";
import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";
import { variantesPedido } from "@/lib/monday/columnas";
import { guiaDe, type LecturaGuia, type TipoGuia, type TipoPistoleo } from "./pistoleo";
import { enviadasConServientrega } from "@/lib/wms/salidas-venta-servidor";

export interface LecturaPistoleo {
  id: string;
  tipo: TipoPistoleo;
  tiendaId: string;
  tienda: string;
  numero: string;
  dia: string;
  leidoEn: string;
  leidoPor: string | null;
  ordenId: string | null;
  /** El pedido no se encontró en Pedidos de tienda (no se ha leído de Shopify o el número está mal). */
  sinPedido: boolean;
  /** Pagado por adelantado y sin acreditar: no entra en ninguna guía hasta que Conciliación vea el dinero (27 dic 2026). */
  enEspera: boolean;
  guia: TipoGuia | null;
  datosGuia: LecturaGuia | null;
}

/** Días de historial que trae la página. */
export const DIAS_HISTORIAL = 14;

/** La unidad de Finanzas de una tienda (los pedidos de Shopify se guardan por unidad). */
export async function unidadDeTiendaId(supabase: SupabaseClient, tiendaNombre: string): Promise<string | null> {
  const { data } = await supabase.from("fin_unidades").select("id, nombre");
  const u = (data ?? []).find((x) => mismaTiendaUnidad(tiendaNombre, x.nombre as string));
  return (u?.id as string | undefined) ?? null;
}

/** El pedido de esa tienda con ese número (`#1234`, `1234`…). Con varios del mismo número, el más nuevo. */
export async function buscarPedido(supabase: SupabaseClient, unidadId: string | null, numero: string): Promise<string | null> {
  if (!unidadId) return null;
  const { data } = await supabase
    .from("ven_ordenes")
    .select("id, fecha")
    .eq("unidad_id", unidadId)
    .in("numero", variantesPedido(numero))
    .order("fecha", { ascending: false })
    .limit(1);
  return (data?.[0]?.id as string | undefined) ?? null;
}

export async function cargarPistoleo(
  supabase: SupabaseClient,
  paisId: string,
  tiendas: { id: string; nombre: string }[],
  desdeDia: string,
): Promise<{ lecturas: LecturaPistoleo[]; faltaMigracion: boolean }> {
  if (!tiendas.length) return { lecturas: [], faltaMigracion: false };
  const { data, error } = await supabase
    .from("despacho_pistoleo")
    .select("id, tipo, tienda_id, numero, dia, leido_en, leido_por_nombre, orden_id")
    .eq("pais_id", paisId)
    .in("tienda_id", tiendas.map((t) => t.id))
    .is("anulado_en", null)
    .gte("dia", desdeDia)
    .order("leido_en", { ascending: false })
    .limit(3000);
  if (error) return { lecturas: [], faltaMigracion: true };

  const filas = data ?? [];
  const ordenes = [...new Set(filas.map((f) => f.orden_id as string | null).filter((x): x is string => !!x))];
  const pedidos = new Map<string, { total: number; cod: number | null; pagado: boolean; enEspera: boolean }>();
  const clientes = new Map<string, { nombre: string | null; telefono: string | null; direccion: string | null; corregimiento: string | null; provincia: string | null; notas: string | null }>();
  const skus = new Map<string, string>();
  for (let i = 0; i < ordenes.length; i += 200) {
    const lote = ordenes.slice(i, i + 200);
    const [o, c, l] = await Promise.all([
      supabase.from("ven_ordenes").select(`id, total, cod_esperado, ${COLUMNAS_PAGO}`).in("id", lote),
      supabase.from("ven_ordenes_clientes").select("orden_id, nombre, telefono, direccion, corregimiento, provincia, notas").in("orden_id", lote),
      supabase.from("ven_orden_lineas").select("orden_id, sku, producto, cantidad, es_servicio").in("orden_id", lote).order("linea"),
    ]);
    for (const x of (o.data ?? []) as unknown as (PagoDePedido & { id: string; total: unknown; cod_esperado: unknown })[])
      pedidos.set(x.id, {
        total: Number(x.total ?? 0),
        cod: x.cod_esperado == null ? null : Number(x.cod_esperado),
        pagado: noSeCobra(x),
        enEspera: esperaPago(x),
      });
    for (const x of c.data ?? [])
      clientes.set(x.orden_id as string, {
        nombre: (x.nombre as string | null) ?? null,
        telefono: (x.telefono as string | null) ?? null,
        direccion: (x.direccion as string | null) ?? null,
        corregimiento: (x.corregimiento as string | null) ?? null,
        provincia: (x.provincia as string | null) ?? null,
        notas: (x.notas as string | null) ?? null,
      });
    for (const x of l.data ?? []) {
      if (x.es_servicio) continue;
      const id = x.orden_id as string;
      const cant = Number(x.cantidad ?? 1);
      const codigo = `${cant > 1 ? `${cant} x ` : ""}${String(x.sku || x.producto || "").trim()}`;
      skus.set(id, [skus.get(id), codigo].filter(Boolean).join(", "));
    }
  }

  const nombreTienda = new Map(tiendas.map((t) => [t.id, t.nombre]));
  const lecturas: LecturaPistoleo[] = filas.map((f) => {
    const tipo = f.tipo as TipoPistoleo;
    const ordenId = (f.orden_id as string | null) ?? null;
    const pedido = ordenId ? pedidos.get(ordenId) : undefined;
    const cliente = ordenId ? clientes.get(ordenId) : undefined;
    const enEspera = pedido?.enEspera ?? false;
    const guia = enEspera ? null : guiaDe(tipo, pedido?.pagado ?? false);
    const tienda = nombreTienda.get(f.tienda_id as string) ?? "";
    return {
      id: f.id as string,
      tipo,
      tiendaId: f.tienda_id as string,
      tienda,
      numero: f.numero as string,
      dia: String(f.dia),
      leidoEn: f.leido_en as string,
      leidoPor: (f.leido_por_nombre as string | null) ?? null,
      ordenId,
      sinPedido: !ordenId,
      enEspera,
      guia,
      datosGuia: guia
        ? {
            numero: f.numero as string,
            tienda,
            destinatario: cliente?.nombre ?? null,
            telefono: cliente?.telefono ?? null,
            direccion: cliente?.direccion ?? null,
            corregimiento: cliente?.corregimiento ?? null,
            provincia: cliente?.provincia ?? null,
            valorRecaudo: pedido ? (pedido.cod ?? pedido.total) : null,
            sku: (ordenId && skus.get(ordenId)) || null,
            notas: cliente?.notas ?? null,
          }
        : null,
    };
  });
  return { lecturas, faltaMigracion: false };
}

export interface GuiaPorRecoger {
  id: string;
  numero: string;
  tienda: string;
  dia: string;
  cambio: boolean;
}

/**
 * Las guías de Servientrega que todavía no se han llevado (de cualquier día), de las tiendas de la persona. Las de un pago por adelantado sin acreditar no entran:
 * ese paquete no sale. null = falta la migración 1250.
 */
export async function cargarPorRecoger(supabase: SupabaseClient, paisId: string, tiendas: { id: string; nombre: string }[]): Promise<GuiaPorRecoger[] | null> {
  if (!tiendas.length) return [];
  const { data, error } = await supabase
    .from("despacho_pistoleo")
    .select("id, tipo, tienda_id, numero, dia, orden_id")
    .eq("pais_id", paisId)
    .in("tienda_id", tiendas.map((t) => t.id))
    .in("tipo", ["asignacion_servientrega", "asignacion_servientrega_cambio"])
    .is("anulado_en", null)
    .is("recogido_en", null)
    .order("leido_en")
    .limit(1000);
  if (error) return null;
  const filas = data ?? [];
  const ordenes = [...new Set(filas.map((f) => f.orden_id as string | null).filter((x): x is string => !!x))];
  const enEspera = new Set<string>();
  for (let i = 0; i < ordenes.length; i += 200) {
    const { data: pagos } = await supabase.from("ven_ordenes").select(`id, ${COLUMNAS_PAGO}`).in("id", ordenes.slice(i, i + 200));
    for (const x of (pagos ?? []) as unknown as (PagoDePedido & { id: string })[]) if (esperaPago(x)) enEspera.add(x.id);
  }
  const nombre = new Map(tiendas.map((t) => [t.id, t.nombre]));
  return filas
    .filter((f) => !enEspera.has(String(f.orden_id)))
    .map((f) => ({ id: f.id as string, numero: f.numero as string, tienda: nombre.get(f.tienda_id as string) ?? "", dia: String(f.dia), cambio: f.tipo === "asignacion_servientrega_cambio" }));
}

export interface PorDesarmar {
  ordenId: string;
  numero: string;
  tienda: string;
}

/** Los rechazados que siguen apartados en bodega (29 dic 2026). Con el descuento apagado no se aparta nada, así que no sale ninguno. */
export async function cargarPorDesarmar(supabase: SupabaseClient, unidades: { id: string; nombre: string }[]): Promise<PorDesarmar[]> {
  if (!unidades.length) return [];
  const nombre = new Map(unidades.map((u) => [u.id, u.nombre]));
  const { data, error } = await supabase.from("ven_ordenes").select("id, numero, unidad_id").eq("fase", "devuelta").eq("stock_reservado", true).eq("stock_descontado", false).in("unidad_id", [...nombre.keys()]).order("numero").limit(300);
  if (error) return [];
  const filas = (data ?? []) as { id: string; numero: string; unidad_id: string }[];
  // Lo que Servientrega ya tuvo en la mano no está en el estante: se recibe pistoleando la devolución.
  const fuera = await enviadasConServientrega(supabase, filas.map((o) => o.id)).catch(() => null);
  return filas.filter((o) => fuera && !fuera.has(o.id)).map((o) => ({ ordenId: o.id, numero: o.numero, tienda: nombre.get(o.unidad_id) ?? "" }));
}
