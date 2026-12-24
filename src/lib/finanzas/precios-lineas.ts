// El precio de cada línea de un pedido de Shopify (24 dic 2026, revisión de Hernán): hasta ahora no se leía y `ven_orden_lineas.precio` quedaba vacío, así
// que la rentabilidad por producto repartía la venta por unidades. El precio va fuera de la huella del pedido: ningún pedido ya guardado se reescribe por
// él. Los pedidos nuevos o que cambian lo guardan al leerse; `rellenarPrecios` completa los del 1 de diciembre de 2026 en adelante, una sola vez por tienda.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { OrdenVenta } from "../ventas/matriz";
import { CAMPOS, VERSION_API } from "./pedido-actual";
import { ordenDeShopify, siguientePagina, type TiendaShopify } from "./shopify";

/** El primer día de la Reportería, en hora de Panamá. */
const DESDE = "2026-12-01T05:00:00Z";
const A_LA_VEZ = 10;
const clave = (tienda: string) => `precios_lineas|${tienda}`;

export interface CambioPrecio {
  orden_id: string;
  linea: number;
  precio: number;
}

/** Los precios que faltan o cambiaron, contra lo guardado. Solo de pedidos que vinieron de Shopify: las líneas de la Matriz tienen otro orden. */
export function cambiosDePrecio(
  ordenes: readonly Pick<OrdenVenta, "origen_clave" | "precios">[],
  guardadas: readonly { id: string; origen_clave: string; origen: string; lineas: { linea: number; precio: number | string | null }[] }[],
): CambioPrecio[] {
  const de = new Map(guardadas.filter((g) => g.origen === "shopify").map((g) => [g.origen_clave, g]));
  return ordenes.flatMap((o) => {
    const g = de.get(o.origen_clave);
    if (!g || !o.precios) return [];
    return g.lineas.flatMap((l) => {
      const precio = o.precios![l.linea];
      if (precio === undefined || (l.precio !== null && Math.abs(Number(l.precio) - precio) < 0.005)) return [];
      return [{ orden_id: g.id, linea: l.linea, precio }];
    });
  });
}

/** Pone el precio en las líneas que no lo tienen o cambió. Devuelve cuántas. */
export async function guardarPreciosDeLineas(supabase: SupabaseClient, ordenes: readonly OrdenVenta[]): Promise<number> {
  const claves = ordenes.filter((o) => o.precios).map((o) => o.origen_clave);
  const cambios: CambioPrecio[] = [];
  for (let i = 0; i < claves.length; i += 100) {
    const { data, error } = await supabase.from("ven_ordenes").select("id, origen_clave, origen, lineas:ven_orden_lineas(linea, precio)").in("origen_clave", claves.slice(i, i + 100));
    if (error) throw new Error(`precios de líneas: ${error.message}`);
    cambios.push(...cambiosDePrecio(ordenes, (data ?? []) as unknown as Parameters<typeof cambiosDePrecio>[1]));
  }
  for (let i = 0; i < cambios.length; i += A_LA_VEZ) {
    const rs = await Promise.all(cambios.slice(i, i + A_LA_VEZ).map((c) => supabase.from("ven_orden_lineas").update({ precio: c.precio }).eq("orden_id", c.orden_id).eq("linea", c.linea)));
    const mal = rs.find((r) => r.error);
    if (mal?.error) throw new Error(`precios de líneas: ${mal.error.message}`);
  }
  return cambios.length;
}

/**
 * Completa el precio de los pedidos creados desde el 1 de diciembre de 2026. Relee Shopify por fecha de creación y solo escribe el precio. Guarda por dónde
 * va en `ven_config` y, cuando una tienda termina, no la vuelve a leer.
 */
export async function rellenarPrecios(supabase: SupabaseClient, tiendas: readonly TiendaShopify[], limite: number): Promise<Record<string, string>> {
  const r: Record<string, string> = {};
  for (const t of tiendas) {
    if (Date.now() >= limite) break;
    const { data } = await supabase.from("ven_config").select("valor").eq("clave", clave(t.tienda)).maybeSingle();
    const antes = (data?.valor ?? {}) as { cursor?: string; listo?: boolean };
    if (antes.listo) continue;
    let cursor = antes.cursor ?? DESDE;
    let puestos = 0;
    let url: string | null = `https://${t.dominio}/admin/api/${VERSION_API}/orders.json?status=any&limit=250&order=created_at+asc&created_at_min=${encodeURIComponent(cursor)}&fields=${CAMPOS}`;
    try {
      while (url && Date.now() < limite) {
        const res: Response = await fetch(url, { headers: { "X-Shopify-Access-Token": t.token, Accept: "application/json" }, signal: AbortSignal.timeout(20_000) });
        if (!res.ok) throw new Error(`Shopify respondió ${res.status}`);
        const crudas = ((await res.json()) as { orders?: Record<string, unknown>[] }).orders ?? [];
        puestos += await guardarPreciosDeLineas(
          supabase,
          crudas.map((o) => ordenDeShopify(t.tienda, o)).filter((o): o is OrdenVenta => o !== null),
        );
        const ultima = Date.parse(String(crudas.at(-1)?.created_at ?? ""));
        if (Number.isFinite(ultima)) cursor = new Date(ultima).toISOString();
        url = siguientePagina(res.headers.get("link"));
        const { error } = await supabase.from("ven_config").upsert({ clave: clave(t.tienda), valor: { cursor, listo: url === null }, actualizado_en: new Date().toISOString() }, { onConflict: "clave" });
        if (error) throw new Error(error.message);
      }
      r[t.tienda] = `${puestos} líneas con precio${url ? ", sigue en la próxima" : ", listo"}`;
    } catch (e) {
      r[t.tienda] = e instanceof Error ? e.message : "falló";
    }
  }
  return r;
}
