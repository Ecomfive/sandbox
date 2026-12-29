import "server-only";
/**
 * Lo que se le descuenta a un delivery por un producto que se perdió con él (29 dic 2026, fichas C y E de María José): el COSTO del producto según
 * Costos de producto, en su próximo pago semanal (un ajuste negativo en Control de envíos, con el número del pedido: sale en su app y en su recibo).
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { agregarPadres, cargarCatalogoCostos } from "@/lib/finanzas/cargar-hoja-costos";
import { costoEn } from "@/lib/finanzas/hoja-costos";
import { ajustesGuardados, inicioSemanaPago, type Ajuste } from "./control-envios";
import { cargarDeliverys } from "./datos-control";
import { hoyPanama } from "@/lib/af4/fecha";
import { nombreRepartidor, sumarDias } from "./panel-repartidor";

export interface LineaCosto {
  skuId: string | null;
  cantidad: number;
}

/** El costo de unas líneas hoy (null si alguna no tiene costo en Costos de producto). */
export async function costoDeLineas(supabase: SupabaseClient, lineas: LineaCosto[]): Promise<number | null> {
  const reales = lineas.filter((l) => l.cantidad > 0);
  if (!reales.length || reales.some((l) => !l.skuId)) return null;
  const cat = await cargarCatalogoCostos(supabase);
  await agregarPadres(supabase, cat, reales.map((l) => l.skuId!));
  const hoy = hoyPanama();
  let total = 0;
  for (const l of reales) {
    const c = costoEn(cat, l.skuId, hoy);
    if (c === null) return null;
    total += c * l.cantidad;
  }
  return Math.round(total * 100) / 100;
}

/** El costo de los productos de unos pedidos (sin servicios ni envío). */
export async function costoDePedidos(supabase: SupabaseClient, ordenIds: string[]): Promise<number | null> {
  if (!ordenIds.length) return null;
  const { data, error } = await supabase.from("ven_orden_lineas").select("sku_maestro_id, cantidad, es_servicio").in("orden_id", ordenIds);
  if (error) return null;
  const lineas = ((data ?? []) as { sku_maestro_id: string | null; cantidad: number | null; es_servicio: boolean | null }[])
    .filter((l) => !l.es_servicio)
    .map((l) => ({ skuId: l.sku_maestro_id, cantidad: Math.round(Number(l.cantidad ?? 0)) }));
  return costoDeLineas(supabase, lineas);
}

/** El delivery registrado que lleva ese nombre de Monday (para su pago semanal). */
export async function deliveryDe(supabase: SupabaseClient, courier: string | null): Promise<{ id: string; nombre: string } | null> {
  if (!courier) return null;
  const todos = await cargarDeliverys(supabase);
  const buscado = nombreRepartidor(courier);
  const d = (todos ?? []).find((x) => x.couriers.some((c) => nombreRepartidor(c) === buscado));
  return d ? { id: d.id, nombre: d.nombre } : null;
}

/**
 * Anota el descuento en la semana de pago abierta más próxima (la de hoy; si ya se le mandó, la siguiente). Devuelve el jueves en que empieza esa semana.
 */
export async function descontarAlDelivery(supabase: SupabaseClient, deliveryId: string, monto: number, motivo: string): Promise<{ semana: string } | { error: string }> {
  if (!(monto > 0)) return { error: "No hay monto que descontar." };
  let jueves = inicioSemanaPago(hoyPanama());
  for (let i = 0; i < 4; i++, jueves = sumarDias(jueves, 7)) {
    const { data, error } = await supabase.from("despacho_semanas").select("id, estado, ajustes").eq("delivery_id", deliveryId).eq("semana", jueves).maybeSingle();
    if (error) return { error: "No se pudo leer su pago semanal." };
    if (data && data.estado !== "abierta") continue;
    const ajuste: Ajuste = { tipo: "ajuste", monto: -Math.round(monto * 100) / 100, motivo: motivo.slice(0, 200) };
    const ajustes = [...ajustesGuardados(data?.ajustes), ajuste];
    const r = data
      ? await supabase.from("despacho_semanas").update({ ajustes, actualizado_en: new Date().toISOString() }).eq("id", data.id).eq("estado", "abierta")
      : await supabase.from("despacho_semanas").insert({ delivery_id: deliveryId, semana: jueves, ajustes, actualizado_en: new Date().toISOString() });
    if (r.error) return { error: "No se pudo anotar el descuento en su pago semanal." };
    return { semana: jueves };
  }
  return { error: "Sus próximas semanas de pago ya están cerradas." };
}
