// Panel del repartidor (24 nov 2026, migración 0362): saber si una sesión es de una cuenta de repartidor (`despacho_repartidores`). Esas cuentas no
// tienen fila en `perfiles` (como las del portal del proveedor), así que el sistema no las reconoce: aquí solo se mira a dónde mandarlas. Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceClientGlobal } from "@/lib/supabase/server";
import { nombreRepartidor } from "./panel-repartidor";

export interface CuentaRepartidor {
  id: string;
  usuarioId: string;
  /** Su nombre de repartidor en Envíos Delivery («JULY CALLE»): solo ve esas filas. */
  courier: string;
  /**
   * Todos sus nombres en Envíos Delivery (28 dic 2026, pedido de María José: Deimibel tiene una sola cuenta con todas sus zonas, «DEIMIBEL CIUDAD» y
   * «DEIMIBEL ZONA 5»): los del delivery registrado en Control de envíos que tiene su nombre; si no hay, solo `courier`.
   */
  couriers: string[];
  nombre: string;
}

/** Si una fila de Envíos Delivery es de la cuenta (por cualquiera de sus nombres). */
export function esDeLaCuenta(cuenta: Pick<CuentaRepartidor, "courier" | "couriers">, courier: string | null | undefined): boolean {
  const clave = nombreRepartidor(courier);
  return !!clave && (cuenta.couriers?.length ? cuenta.couriers : [cuenta.courier]).some((c) => nombreRepartidor(c) === clave);
}

/** Los nombres del delivery registrado (`despacho_deliverys.couriers`) que incluye `courier`, en el espacio dado; si no hay, solo `courier`. */
export async function couriersDelDelivery(cliente: SupabaseClient, courier: string, workspaceId: string | null): Promise<string[]> {
  let q = cliente.from("despacho_deliverys").select("couriers, activo").limit(200);
  if (workspaceId) q = q.eq("workspace_id", workspaceId);
  const { data, error } = await q;
  if (error) return [courier];
  const clave = nombreRepartidor(courier);
  const d = (data ?? []).find((x) => ((x.couriers as string[] | null) ?? []).some((c) => nombreRepartidor(c) === clave));
  const todos = [courier, ...(((d?.couriers as string[] | null) ?? []).filter((c) => nombreRepartidor(c) !== clave))];
  return todos;
}

/** Sin espacio a propósito: se busca por el id de la propia cuenta y es lo que dice en qué espacio está (también al entrar, cuando aún no hay sesión).
 * La cuenta activa de repartidor de este usuario; null si no es una (o sin la migración 0362). */
export async function cuentaDeRepartidor(usuarioId: string): Promise<CuentaRepartidor | null> {
  const cliente = createServiceClientGlobal();
  const { data, error } = await cliente.from("despacho_repartidores").select("*").eq("usuario_id", usuarioId).maybeSingle();
  if (error || !data || !data.activo) return null;
  const courier = data.courier as string;
  const couriers = await couriersDelDelivery(cliente, courier, (data.workspace_id as string | null | undefined) ?? null);
  return { id: data.id as string, usuarioId: data.usuario_id as string, courier, couriers, nombre: data.nombre as string };
}

/** La entrada del panel del repartidor. */
export const RUTA_PANEL_REPARTIDOR = "/repartidor";
