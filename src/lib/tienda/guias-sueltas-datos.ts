// Guías de SISCORE sin pedido (28 dic 2026): unirlas solas cuando se puede y listarlas cuando no. Las reglas, sin base y con prueba, están en `guias-sueltas.ts`.

import type { SupabaseClient } from "@supabase/supabase-js";
import { DIAS_ANTES_DE_LA_GUIA, DIAS_GUIAS_SUELTAS, pedidoDeGuiaSuelta, sinRepetir, type PedidoPosible } from "./guias-sueltas";
import { mismaTiendaUnidad } from "./ordenes-finanzas";

const diaDe = (ahora: number, atras: number) => new Date(ahora - atras * 86_400_000).toISOString().slice(0, 10);

/** Las unidades de Finanzas de una tienda (donde están sus pedidos). */
export async function unidadesDeLaTienda(supabase: SupabaseClient, nombre: string, codigoPais: string): Promise<string[]> {
  const { data } = await supabase.from("fin_unidades").select("id, nombre").eq("pais", codigoPais).eq("clase", "tienda").eq("activo", true);
  return (data ?? []).filter((x) => mismaTiendaUnidad(nombre, String(x.nombre))).map((x) => String(x.id));
}

/**
 * Une a su pedido las guías de la tienda que la lectura de SISCORE no pudo ubicar por la factura (la escribieron distinta o la dejaron vacía): solo cuando hay un
 * único pedido de interior sin guía con el mismo cobro y una fecha que cuadra. Nunca pisa una guía que ya tiene pedido. Devuelve cuántas unió y cuántas siguen sueltas.
 */
export async function vincularGuiasSueltas(supabase: SupabaseClient, tiendaId: string, unidades: string[], ahora = Date.now()): Promise<{ unidas: number; sueltas: number }> {
  if (!unidades.length) return { unidas: 0, sueltas: 0 };
  const { data: guias } = await supabase
    .from("tienda_guias")
    .select("guia, fecha_emision, recaudo, numero_pedido")
    .eq("tienda_id", tiendaId)
    .is("orden_id", null)
    .gte("fecha_emision", diaDe(ahora, DIAS_GUIAS_SUELTAS))
    .limit(500);
  const lista = (guias ?? []) as { guia: string; fecha_emision: string | null; recaudo: number | null; numero_pedido: string | null }[];
  if (!lista.length) return { unidas: 0, sueltas: 0 };
  const { data: ordenes } = await supabase
    .from("ven_ordenes")
    .select("id, numero, fecha, total, etiquetas, guia, fase")
    .in("unidad_id", unidades)
    .gte("fecha", diaDe(ahora, DIAS_GUIAS_SUELTAS + DIAS_ANTES_DE_LA_GUIA))
    .in("fase", ["por_confirmar", "confirmada", "despachada"])
    .limit(4000);
  const filas = (ordenes ?? []) as { id: string; numero: string | null; fecha: string; total: number | string; etiquetas: string | null; guia: string | null }[];
  const ids = filas.map((o) => o.id);
  const conGuia = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase.from("tienda_guias").select("orden_id").in("orden_id", ids.slice(i, i + 200));
    for (const x of data ?? []) if (x.orden_id) conGuia.add(String(x.orden_id));
  }
  const pedidos: PedidoPosible[] = filas.map((o) => ({
    id: o.id,
    numero: o.numero ?? "",
    fecha: String(o.fecha).slice(0, 10),
    total: Number(o.total) || 0,
    conGuia: conGuia.has(o.id) || !!(o.guia ?? "").trim(),
    interior: /interior/i.test(o.etiquetas ?? ""),
  }));
  const elegidas = sinRepetir(
    lista.flatMap((g) => {
      const p = pedidoDeGuiaSuelta({ guia: g.guia, emision: g.fecha_emision, recaudo: g.recaudo === null ? null : Number(g.recaudo), factura: g.numero_pedido }, pedidos);
      return p ? [{ guia: g.guia, pedido: p.id, numero: p.numero }] : [];
    }),
  );
  let unidas = 0;
  for (const u of elegidas) {
    const { data, error } = await supabase.from("tienda_guias").update({ orden_id: u.pedido, numero_pedido: u.numero || null }).eq("guia", u.guia).is("orden_id", null).select("guia");
    if (!error && data?.length) unidas++;
  }
  if (unidas) console.info(`[siscore] ${unidas} guía(s) sueltas se unieron solas a su pedido por el cobro y la fecha (tienda ${tiendaId}).`);
  return { unidas, sueltas: lista.length - unidas };
}

export interface GuiaSinPedido {
  guia: string;
  factura: string | null;
  estado: string | null;
  destino: string | null;
  recaudo: number | null;
  emision: string | null;
}

/** Las guías de esas tiendas que siguen sin pedido (últimos `DIAS_GUIAS_SUELTAS` días), de la más reciente a la más vieja. */
export async function guiasSinPedido(supabase: SupabaseClient, tiendaIds: string[], ahora = Date.now()): Promise<GuiaSinPedido[]> {
  if (!tiendaIds.length) return [];
  const { data, error } = await supabase
    .from("tienda_guias")
    .select("guia, numero_pedido, estado, destino, recaudo, fecha_emision")
    .in("tienda_id", tiendaIds)
    .is("orden_id", null)
    .gte("fecha_emision", diaDe(ahora, DIAS_GUIAS_SUELTAS))
    .order("fecha_emision", { ascending: false })
    .limit(200);
  if (error) return [];
  return (data ?? []).map((x) => ({
    guia: String(x.guia),
    factura: (x.numero_pedido as string | null) ?? null,
    estado: (x.estado as string | null) ?? null,
    destino: (x.destino as string | null) ?? null,
    recaudo: x.recaudo === null || x.recaudo === undefined ? null : Number(x.recaudo),
    emision: (x.fecha_emision as string | null) ?? null,
  }));
}
