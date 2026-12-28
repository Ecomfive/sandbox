// Envíos Delivery: qué filas llevan pedidos pagados por adelantado (26 dic 2026, pedido de María José). Con el pago ya acreditado, el repartidor ve «No cobrar» y el cierre del día
// no espera ese dinero; sin acreditar, la fila sale «Pago en espera» y no se entrega (27 dic 2026). Se resuelve al leer, con el pedido enlazado: no se cambia lo que dice Monday. Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { pagosAdelantados } from "@/lib/tienda/adelantado-servidor";
import { prepagoDeFila } from "@/lib/tienda/pago-anticipado";
import type { FilaTablero } from "./datos";

/**
 * Las filas con su `prepago`; las pagadas del todo, con $0 por cobrar. `pedidoDe` = el pedido que se le encontró a una fila sin enlazar. Son muy pocos pedidos marcados: se leen
 * todos en una consulta y casi siempre termina ahí. `estricto` = si algo no se pudo leer, lanza (para decidir una entrega); sin él, la lista sale igual, sin la marca.
 */
export async function conPrepago(supabase: SupabaseClient, filas: FilaTablero[], pedidoDe?: ReadonlyMap<string, string>, estricto = false): Promise<FilaTablero[]> {
  if (!filas.length) return filas;
  const { pagados, enEspera, fallo } = await pagosAdelantados(supabase);
  if (estricto && fallo) throw new Error("No se pudieron leer los pagos por adelantado.");
  if (!pagados.size && !enEspera.size) return filas;
  // Una fila con varios pedidos (dos tiendas, un solo reparto) los tiene en `otras_ordenes`.
  const otras = new Map<string, string[]>();
  const items = filas.map((f) => f.itemId);
  const tandas = await Promise.all(
    Array.from({ length: Math.ceil(items.length / 300) }, (_, i) => supabase.from("mon_despachos").select("item_id, otras_ordenes").in("item_id", items.slice(i * 300, i * 300 + 300)).not("otras_ordenes", "is", null)),
  );
  if (estricto && tandas.some((t) => t.error)) throw new Error("No se pudieron leer los pedidos de la fila.");
  for (const t of tandas) for (const x of t.data ?? []) otras.set(String(x.item_id), ((x.otras_ordenes as string[] | null) ?? []).map(String));
  return filas.map((f) => {
    const principal = f.ordenId ?? pedidoDe?.get(f.itemId) ?? null;
    const prepago = prepagoDeFila(f, [...(principal ? [principal] : []), ...(otras.get(f.itemId) ?? [])], pagados, enEspera);
    return prepago ? { ...f, prepago, porCobrar: prepago === "todo" ? 0 : f.porCobrar } : f;
  });
}
