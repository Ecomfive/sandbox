// Confirmación con IA › encendida por tienda (2 dic 2026, migración 0994). Aquí, sin base y con prueba, qué unidades de Finanzas (donde están los pedidos) pertenecen a
// una tienda con la IA encendida. El interruptor del país sigue siendo el general; este es el de cada tienda.

import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";

/** Las unidades (pedidos) de las tiendas con `ia_confirma` encendido. Una tienda sin la columna (`ia_confirma` indefinido) no se cuenta. */
export function unidadesConIa(tiendas: { nombre: string; ia_confirma?: boolean | null }[], unidades: { id: string; nombre: string }[]): string[] {
  const encendidas = tiendas.filter((t) => t.ia_confirma === true);
  return unidades.filter((u) => encendidas.some((t) => mismaTiendaUnidad(t.nombre, u.nombre))).map((u) => u.id);
}
