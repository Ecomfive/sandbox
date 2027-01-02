// El precio de lista de cada línea de un pedido de Shopify (2 ene 2027, pedido de Jhokser): en NV2301 de Nuvo Costa Rica Shopify mostraba ₡19.900 y ₡15.900 por unidad, un subtotal de
// ₡35.800 y un descuento de ₡11.000; la ficha mostraba ₡13.785,47 y ₡11.014,53, porque `ven_orden_lineas.precio` es el precio por unidad ya con su parte del descuento (lo usa la Reportería
// para el margen) y el «subtotal» que trae Shopify (`subtotal_price`) también es el de después del descuento. Esta columna (migración 1282) guarda el precio de lista para mostrarlo igual
// que Shopify. Sin la migración nada falla: no se guarda y la ficha sigue como estaba.

import type { SupabaseClient } from "@supabase/supabase-js";
import type { OrdenVenta } from "./matriz";

const A_LA_VEZ = 10;

export interface CambioPrecioLista {
  orden_id: string;
  linea: number;
  precio_lista: number;
}

/** Los precios de lista que faltan o cambiaron, contra lo guardado. Solo de pedidos que vinieron de Shopify: las líneas de la Matriz tienen otro orden. */
export function cambiosDePrecioLista(
  ordenes: readonly Pick<OrdenVenta, "origen_clave" | "precios_lista">[],
  guardadas: readonly { id: string; origen_clave: string; origen: string; lineas: { linea: number; precio_lista: number | string | null }[] }[],
): CambioPrecioLista[] {
  const de = new Map(guardadas.filter((g) => g.origen === "shopify").map((g) => [g.origen_clave, g]));
  return ordenes.flatMap((o) => {
    const g = de.get(o.origen_clave);
    if (!g || !o.precios_lista) return [];
    return g.lineas.flatMap((l) => {
      const precio = o.precios_lista![l.linea];
      if (precio === undefined || (l.precio_lista !== null && Math.abs(Number(l.precio_lista) - precio) < 0.005)) return [];
      return [{ orden_id: g.id, linea: l.linea, precio_lista: precio }];
    });
  });
}

/** Pone el precio de lista en las líneas que no lo tienen o cambió. Devuelve cuántas. Sin la migración 1282 no hace nada (0) y nunca lanza. */
export async function guardarPreciosDeLista(supabase: SupabaseClient, ordenes: readonly Pick<OrdenVenta, "origen_clave" | "precios_lista">[]): Promise<number> {
  const claves = ordenes.filter((o) => o.precios_lista).map((o) => o.origen_clave);
  const cambios: CambioPrecioLista[] = [];
  for (let i = 0; i < claves.length; i += 100) {
    const { data, error } = await supabase.from("ven_ordenes").select("id, origen_clave, origen, lineas:ven_orden_lineas(linea, precio_lista)").in("origen_clave", claves.slice(i, i + 100));
    if (error) return 0;
    cambios.push(...cambiosDePrecioLista(ordenes, (data ?? []) as unknown as Parameters<typeof cambiosDePrecioLista>[1]));
  }
  let puestos = 0;
  for (let i = 0; i < cambios.length; i += A_LA_VEZ) {
    const rs = await Promise.all(cambios.slice(i, i + A_LA_VEZ).map((c) => supabase.from("ven_orden_lineas").update({ precio_lista: c.precio_lista }).eq("orden_id", c.orden_id).eq("linea", c.linea)));
    puestos += rs.filter((r) => !r.error).length;
  }
  return puestos;
}

/**
 * El subtotal de la ficha como lo muestra Shopify: la suma de las líneas a su precio de lista. Solo si todas las líneas lo tienen y la cuenta cierra con lo guardado
 * (subtotal de lista − descuentos = el subtotal guardado, que es el de después del descuento); si no cierra, null y la ficha deja el número de siempre.
 */
export function subtotalDeLista(lineas: readonly { cantidad: number | string | null; precio_lista?: number | null }[], descuento: number | null, subtotal: number | null): number | null {
  if (!lineas.length || subtotal === null) return null;
  let total = 0;
  for (const l of lineas) {
    const cantidad = Number(l.cantidad);
    if (l.precio_lista === null || l.precio_lista === undefined || !Number.isFinite(cantidad)) return null;
    total += l.precio_lista * cantidad;
  }
  total = Math.round(total * 100) / 100;
  return Math.abs(total - (descuento ?? 0) - subtotal) < 0.015 ? total : null;
}
