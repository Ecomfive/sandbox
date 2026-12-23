// Emparejar las líneas de una orden de Dropi por el ID del producto (22 dic 2026, revisión de septiembre de María José). El listado de pedidos
// (que trae el nombre y el precio) y el detalle de cada orden (que trae la cantidad) no siempre dan los productos en el mismo orden, y las dos
// lecturas escriben en `dropi_orden_lineas` por número de línea: la orden 507990 quedó con el nombre de la Rodillera (8559) en la línea del
// MultiCollagen (8980). Aquí cada dato se une a su ID, nunca a su posición. Lógica pura, con prueba, y el cargador de lo guardado.

import type { SupabaseClient } from "@supabase/supabase-js";

/** Lo que identifica una línea: el producto de Dropi y su variación. */
export interface LineaConId {
  dropi_producto_id: number | null;
  variacion_id: number | null;
}

/** Una línea ya guardada en `dropi_orden_lineas`. */
export interface LineaGuardada extends LineaConId {
  linea: number;
  nombre: string | null;
  sku_dropi: string | null;
  precio: number | null;
  cantidad_leida: boolean;
}

/**
 * Para cada línea de `lineas`, la de `otras` que es el mismo producto (cada una se usa una sola vez): primero la de la misma variación y, si no hay,
 * la del mismo producto con otra variación. null si ninguna es.
 */
export function emparejarPorId<A extends LineaConId, B extends LineaConId>(lineas: A[], otras: B[]): (B | null)[] {
  const usadas = new Set<number>();
  const pareja: (B | null)[] = lineas.map(() => null);
  const pasada = (iguales: (a: A, b: B) => boolean) =>
    lineas.forEach((a, i) => {
      if (pareja[i] || a.dropi_producto_id === null) return;
      const j = otras.findIndex((b, k) => !usadas.has(k) && b.dropi_producto_id === a.dropi_producto_id && iguales(a, b));
      if (j < 0) return;
      usadas.add(j);
      pareja[i] = otras[j];
    });
  pasada((a, b) => a.variacion_id === b.variacion_id);
  pasada(() => true);
  return pareja;
}

/**
 * Las líneas del listado de una orden que ya se leyó al detalle, con el número de línea que cada producto tiene guardado (así la cantidad leída
 * sigue siendo la suya). null si no son los mismos productos: el detalle manda y el listado no se escribe.
 */
export function renumerarComoGuardadas<A extends LineaConId & { linea: number }>(lineas: A[], guardadas: LineaGuardada[]): A[] | null {
  if (lineas.length !== guardadas.length) return null;
  const pareja = emparejarPorId(lineas, guardadas);
  if (pareja.some((p) => p === null)) return null;
  return lineas.map((l, i) => ({ ...l, linea: pareja[i]!.linea }));
}

/** Las líneas guardadas de estas órdenes, por referencia. Si la tabla no está, ninguna. */
export async function cargarLineasGuardadas(supabase: SupabaseClient, paisId: string, referencias: string[]): Promise<Map<string, LineaGuardada[]>> {
  const por = new Map<string, LineaGuardada[]>();
  const unicas = [...new Set(referencias)];
  // De a 50 órdenes: caben en las 1.000 filas de una respuesta de Supabase aunque lleven 20 productos cada una.
  for (let i = 0; i < unicas.length; i += 50) {
    const { data, error } = await supabase
      .from("dropi_orden_lineas")
      .select("orden_referencia, linea, dropi_producto_id, variacion_id, nombre, sku_dropi, precio, cantidad_leida")
      .eq("pais_id", paisId)
      .in("orden_referencia", unicas.slice(i, i + 50))
      .order("orden_referencia")
      .order("linea");
    if (error) throw new Error(error.message);
    for (const l of data ?? []) {
      const ref = String(l.orden_referencia);
      const numero = (v: unknown) => (v === null || v === undefined ? null : Number(v));
      por.set(ref, [
        ...(por.get(ref) ?? []),
        { linea: Number(l.linea), dropi_producto_id: numero(l.dropi_producto_id), variacion_id: numero(l.variacion_id), nombre: (l.nombre as string | null) ?? null, sku_dropi: (l.sku_dropi as string | null) ?? null, precio: numero(l.precio), cantidad_leida: l.cantidad_leida === true },
      ]);
    }
  }
  return por;
}
