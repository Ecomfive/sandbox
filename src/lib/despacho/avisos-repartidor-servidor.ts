import "server-only";
/**
 * Avisos al delivery (29 dic 2026, App 7): cuando atención al cliente cambia la dirección, anula, reprograma o se confirma el pago por adelantado de un
 * pedido que hoy va en la calle (fila de ciudad de hoy, con delivery, en Recolectado o todavía sin estado), le sale un aviso en su app que pide
 * «Entendido». Si el pedido ya se entregó, no se avisa. Nunca falla la acción que lo llama: si algo sale mal, no hay aviso.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { hoyPanama } from "@/lib/af4/fecha";
import { textoAviso, type TipoAviso } from "./avisos-repartidor";

const esUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Deja el aviso en las filas de hoy que llevan ese pedido. Devuelve a cuántos deliverys les llegó. */
export async function avisarRepartidor(supabase: SupabaseClient, ordenId: string, tipo: TipoAviso, detalle: string | null, autor: string): Promise<number> {
  try {
    if (!esUuid(ordenId)) return 0;
    const { data, error } = await supabase
      .from("mon_despachos")
      .select("item_id, courier, estado, numero_pedido, tienda_texto")
      .eq("clase", "ciudad")
      .is("archivado_en", null)
      .eq("fecha_despacho", hoyPanama())
      .or(`orden_id.eq.${ordenId},otras_ordenes.cs.{${ordenId}}`);
    if (error) return 0;
    const filas = ((data ?? []) as Record<string, unknown>[]).filter((f) => f.courier && (!f.estado || f.estado === "RECOLECTADO"));
    if (!filas.length) return 0;
    const avisos = filas.map((f) => ({
      item_id: String(f.item_id),
      courier: String(f.courier),
      orden_id: ordenId,
      numero: String(f.numero_pedido ?? "").slice(0, 60) || null,
      tienda: String(f.tienda_texto ?? "").slice(0, 60) || null,
      tipo,
      detalle: detalle ? detalle.slice(0, 400) : null,
      creado_por_nombre: autor.slice(0, 120),
    }));
    const { error: e2 } = await supabase.from("despacho_avisos").insert(avisos);
    if (e2) return 0;
    const t = textoAviso(tipo, detalle);
    await supabase
      .from("despacho_actividad")
      .insert(filas.map((f) => ({ item_id: String(f.item_id), texto: `Aviso al delivery: ${t.titulo}${detalle ? ` (${detalle})` : ""}. Lo mandó ${autor}.`.slice(0, 500), autor_id: null, autor_nombre: autor.slice(0, 120) })));
    return new Set(filas.map((f) => String(f.courier))).size;
  } catch {
    return 0;
  }
}

export interface AvisoRepartidor {
  id: string;
  itemId: string;
  numero: string | null;
  tienda: string | null;
  tipo: TipoAviso;
  detalle: string | null;
  creadoEn: string;
  creadoPor: string | null;
}

/** Los avisos que el delivery todavía no tocó «Entendido» (de sus nombres de Monday). */
export async function avisosPendientes(supabase: SupabaseClient, couriers: string[]): Promise<AvisoRepartidor[]> {
  if (!couriers.length) return [];
  const { data, error } = await supabase
    .from("despacho_avisos")
    .select("id, item_id, numero, tienda, tipo, detalle, creado_en, creado_por_nombre")
    .in("courier", couriers)
    .is("visto_en", null)
    .gte("creado_en", new Date(Date.now() - 3 * 86_400_000).toISOString())
    .order("creado_en", { ascending: false })
    .limit(30);
  if (error) return [];
  return ((data ?? []) as Record<string, unknown>[]).map((a) => ({
    id: String(a.id),
    itemId: String(a.item_id),
    numero: (a.numero as string | null) ?? null,
    tienda: (a.tienda as string | null) ?? null,
    tipo: a.tipo as TipoAviso,
    detalle: (a.detalle as string | null) ?? null,
    creadoEn: String(a.creado_en),
    creadoPor: (a.creado_por_nombre as string | null) ?? null,
  }));
}
