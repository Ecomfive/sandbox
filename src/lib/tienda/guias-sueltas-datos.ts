// Guías de SISCORE sin pedido (28 dic 2026): se listan, con los pedidos a los que podrían pertenecer, y NO se unen solas (decidido por Jhokser: puede equivocarse).
// Las reglas, sin base y con prueba, están en `guias-sueltas.ts`.

import type { SupabaseClient } from "@supabase/supabase-js";
import { DIAS_ANTES_DE_LA_GUIA, DIAS_GUIAS_SUELTAS, pedidosPosiblesDeGuia, type PedidoPosible } from "./guias-sueltas";

const diaDe = (ahora: number, atras: number) => new Date(ahora - atras * 86_400_000).toISOString().slice(0, 10);

export interface GuiaSinPedido {
  guia: string;
  factura: string | null;
  estado: string | null;
  destino: string | null;
  recaudo: number | null;
  emision: string | null;
  /** Los pedidos a los que podría pertenecer (por cobro y fecha), si hay alguno. Solo orienta: la guía sigue suelta. */
  posibles: { numero: string; fecha: string }[];
}

/**
 * Las guías de esas tiendas que siguen sin pedido (últimos `DIAS_GUIAS_SUELTAS` días), de la más reciente a la más vieja, cada una con los pedidos de interior sin guía
 * de su tienda que podrían ser suyos. `unidadDe`: la unidad de Finanzas de cada tienda (donde están sus pedidos).
 */
export async function guiasSinPedido(supabase: SupabaseClient, tiendaIds: string[], unidadDe: ReadonlyMap<string, string>, ahora = Date.now()): Promise<GuiaSinPedido[]> {
  if (!tiendaIds.length) return [];
  const { data, error } = await supabase
    .from("tienda_guias")
    .select("guia, tienda_id, numero_pedido, estado, destino, recaudo, fecha_emision")
    .in("tienda_id", tiendaIds)
    .is("orden_id", null)
    .gte("fecha_emision", diaDe(ahora, DIAS_GUIAS_SUELTAS))
    .order("fecha_emision", { ascending: false })
    .limit(200);
  if (error || !data?.length) return [];
  // Los pedidos de interior de esas tiendas que aún no tienen guía, para sugerir.
  const unidades = [...new Set(tiendaIds.map((t) => unidadDe.get(t)).filter((u): u is string => !!u))];
  const tiendaDeUnidad = new Map([...unidadDe].map(([t, u]) => [u, t]));
  const porTienda = new Map<string, PedidoPosible[]>();
  if (unidades.length) {
    const { data: ordenes } = await supabase
      .from("ven_ordenes")
      .select("id, unidad_id, numero, fecha, total, etiquetas, guia")
      .in("unidad_id", unidades)
      .gte("fecha", diaDe(ahora, DIAS_GUIAS_SUELTAS + DIAS_ANTES_DE_LA_GUIA))
      .in("fase", ["por_confirmar", "confirmada", "despachada"])
      .limit(4000);
    const filas = (ordenes ?? []) as { id: string; unidad_id: string; numero: string | null; fecha: string; total: number | string; etiquetas: string | null; guia: string | null }[];
    const conGuia = new Set<string>();
    for (let i = 0; i < filas.length; i += 200) {
      const { data: g } = await supabase.from("tienda_guias").select("orden_id").in("orden_id", filas.slice(i, i + 200).map((o) => o.id));
      for (const x of g ?? []) if (x.orden_id) conGuia.add(String(x.orden_id));
    }
    for (const o of filas) {
      const tienda = tiendaDeUnidad.get(o.unidad_id);
      if (!tienda) continue;
      const lista = porTienda.get(tienda) ?? [];
      lista.push({ id: o.id, numero: o.numero ?? "", fecha: String(o.fecha).slice(0, 10), total: Number(o.total) || 0, conGuia: conGuia.has(o.id) || !!(o.guia ?? "").trim(), interior: /interior/i.test(o.etiquetas ?? "") });
      porTienda.set(tienda, lista);
    }
  }
  return data.map((x) => {
    const recaudo = x.recaudo === null || x.recaudo === undefined ? null : Number(x.recaudo);
    const emision = (x.fecha_emision as string | null) ?? null;
    return {
      guia: String(x.guia),
      factura: (x.numero_pedido as string | null) ?? null,
      estado: (x.estado as string | null) ?? null,
      destino: (x.destino as string | null) ?? null,
      recaudo,
      emision,
      posibles: pedidosPosiblesDeGuia({ guia: String(x.guia), emision, recaudo }, porTienda.get(String(x.tienda_id)) ?? []).map((p) => ({ numero: p.numero, fecha: p.fecha })),
    };
  });
}
