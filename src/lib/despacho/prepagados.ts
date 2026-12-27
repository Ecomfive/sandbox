// Envíos Delivery: qué filas llevan pedidos «Pagado anticipado» (26 dic 2026, pedido de María José), para que el repartidor vea «No cobrar» y el cierre del día no espere ese
// dinero. Se resuelve al leer, con el pedido enlazado: no se cambia lo que dice Monday. Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { prepagoDeFila } from "@/lib/tienda/pago-anticipado";
import type { FilaTablero } from "./datos";

/** Desde cuándo existe la marca: ningún pedido anterior la tiene. */
const DESDE = "2026-12-01";

/**
 * Las filas con su `prepago`; las pagadas del todo, con $0 por cobrar. `pedidoDe` = el pedido que se le encontró a una fila sin enlazar. Son muy pocos pedidos marcados: se leen
 * todos en una consulta y casi siempre termina ahí.
 */
export async function conPrepago(supabase: SupabaseClient, filas: FilaTablero[], pedidoDe?: ReadonlyMap<string, string>): Promise<FilaTablero[]> {
  if (!filas.length) return filas;
  const { data, error } = await supabase.from("ven_ordenes").select("id").gte("fecha", DESDE).not("pago_anticipado_en", "is", null).order("fecha", { ascending: false }).limit(1000);
  if (error) console.error("conPrepago", error.message);
  const prepagados = new Set((data ?? []).map((o) => String(o.id)));
  if (!prepagados.size) return filas;
  // Una fila con varios pedidos (dos tiendas, un solo reparto) los tiene en `otras_ordenes`.
  const otras = new Map<string, string[]>();
  const items = filas.map((f) => f.itemId);
  const tandas = await Promise.all(
    Array.from({ length: Math.ceil(items.length / 300) }, (_, i) => supabase.from("mon_despachos").select("item_id, otras_ordenes").in("item_id", items.slice(i * 300, i * 300 + 300)).not("otras_ordenes", "is", null)),
  );
  for (const t of tandas) for (const x of t.data ?? []) otras.set(String(x.item_id), ((x.otras_ordenes as string[] | null) ?? []).map(String));
  return filas.map((f) => {
    const principal = f.ordenId ?? pedidoDe?.get(f.itemId) ?? null;
    const prepago = prepagoDeFila(f, [...(principal ? [principal] : []), ...(otras.get(f.itemId) ?? [])], prepagados);
    return prepago ? { ...f, prepago, porCobrar: prepago === "todo" ? 0 : f.porCobrar } : f;
  });
}
