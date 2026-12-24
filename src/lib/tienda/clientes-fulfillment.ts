// Clientes de fulfillment (24 dic 2026, pedido de María José y Hernán: ClickSi no es una tienda nuestra). La marca es la de Finanzas
// (`fin_unidades.cliente_fulfillment`, 0965). Sus tiendas no salen en las pantallas de Gestión de tienda ni suman en las ventas ni en los
// clientes de marketing; tienen su propia página (Fulfillment › Clientes de fulfillment). El trabajo físico sí es nuestro: Despacho,
// Envíos Delivery e inventario las siguen viendo. Solo se ven dentro de Gestión de tienda al pedirlas por su id (los enlaces de su página).

import type { SupabaseClient } from "@supabase/supabase-js";

/** true: todas; un id (`?tienda=`): las nuestras y ese cliente si es uno; nada: solo las nuestras. */
export type ConClientes = boolean | string | string[] | undefined;

export function filtrarClientes<T extends { id: string; cliente: boolean }>(tiendas: T[], incluir: ConClientes): T[] {
  if (incluir === true) return tiendas;
  return tiendas.filter((t) => !t.cliente || t.id === incluir);
}

/** Las unidades de Finanzas que son clientes de fulfillment. Sin la migración 0965 o si no se puede leer, ninguna. */
export async function unidadesDeClientes(supabase: SupabaseClient): Promise<{ id: string; nombre: string }[]> {
  const { data, error } = await supabase.from("fin_unidades").select("id, nombre").eq("cliente_fulfillment", true);
  return error ? [] : (data ?? []).map((u) => ({ id: String(u.id), nombre: String(u.nombre) }));
}
