// Las órdenes de Nuvo Costa Rica están en colones y las de Oferta VE en bolívares en `ven_ordenes` (es lo que cobra la tienda). Una pantalla que suma órdenes de
// varias tiendas las pasa a dólares con la tasa del día de cada pedido (vista `ven_ordenes_usd`, migración 1223). Prueba en
// `en-dolares.test.ts`. Lo operativo (mensajeros, guías, remesas) sigue leyendo el monto de la tienda.

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasConError } from "@/lib/supabase/paginar";

/** Tasa (unidades por 1 USD) de cada orden que no está en dólares, por id. null = no hay con qué convertirla. */
export type TasasOrdenes = Map<string, number | null>;

/** Las tasas de las órdenes de otra moneda entre dos fechas (inclusive). Sin la migración 1223, ninguna. */
export async function tasasDeOrdenes(supabase: SupabaseClient, filtro: { desde?: string; hasta?: string; periodo?: string } = {}): Promise<TasasOrdenes> {
  const r = await traerTodasConError<{ id: string; tasa: number | string | null }>((a, b) => {
    let q = supabase.from("ven_ordenes_usd").select("id, tasa").neq("moneda_tienda", "USD");
    if (filtro.desde) q = q.gte("fecha", filtro.desde);
    if (filtro.hasta) q = q.lte("fecha", filtro.hasta);
    if (filtro.periodo) q = q.eq("periodo", filtro.periodo);
    return q.order("id").range(a, b);
  });
  return new Map((r.error ? [] : (r.data ?? [])).map((f) => [f.id, Number(f.tasa) > 0 ? Number(f.tasa) : null]));
}

/** El monto de una orden en dólares. Una orden de otra moneda sin tasa vale 0: mejor que falte a que sume colones. */
export function enDolares(monto: unknown, ordenId: unknown, tasas: TasasOrdenes): number {
  const n = Number(monto ?? 0) || 0;
  const id = String(ordenId);
  if (!tasas.has(id)) return n;
  const tasa = tasas.get(id);
  return tasa ? Math.round((n / tasa) * 100) / 100 : 0;
}
