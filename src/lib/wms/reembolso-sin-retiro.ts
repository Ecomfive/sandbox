// Reembolso sin retiro (migración 1210, pedido de María José del 23 dic 2026): se reembolsó el pedido y el cliente se queda con el producto.
// Cuando Administración aprueba la solicitud en Envíos Delivery › Cambios y reembolsos (estado «No se retira aprobado por Administración»), el sistema
// crea solo el registro en Defectuosos → Finanzas › Mermas por aprobar, sin mover el inventario. Aquí, las decisiones puras y la escritura.

import type { SupabaseClient } from "@supabase/supabase-js";
import { esTienda, type Tienda } from "./diferencias";

export const ESTADO_SIN_RETIRO = "No se retira aprobado por Administración";

const normalizar = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/** Si ese estado de la solicitud es la aprobación de un reembolso sin retiro. */
export const esEstadoSinRetiro = (estado: string | null | undefined): boolean => !!estado && normalizar(estado) === normalizar(ESTADO_SIN_RETIRO);

/** La tienda de la lista de mermas a partir del texto de la solicitud o del nombre de la tienda del pedido («KENKU PAN», «CLICKSI», «Nuvo O»…). */
export function tiendaDeTexto(...textos: (string | null | undefined)[]): Tienda | null {
  for (const t of textos) {
    const n = normalizar(t ?? "");
    for (const [clave, tienda] of [["kenku", "Kenku"], ["oferfy", "Oferfy"], ["nuvo", "Nuvo"], ["clicksi", "Clicksi"]] as const) {
      if (n.includes(clave) && esTienda(tienda)) return tienda;
    }
  }
  return null;
}

export interface LineaPedido {
  sku_maestro_id: string | null;
  cantidad: number | string | null;
  es_servicio?: boolean | null;
}

/**
 * De las líneas del pedido, el producto que se queda el cliente: solo si hay exactamente uno. Si el pedido trae varios productos no se adivina cuál se
 * reembolsó (se le pide a la persona que lo registre a mano), y si el único no está vinculado a un producto del inventario tampoco se puede.
 */
export function productoDelPedido(lineas: LineaPedido[]): { skuId: string; unidades: number } | { motivo: string } {
  const reales = lineas.filter((l) => !l.es_servicio);
  if (reales.length === 0) return { motivo: "el pedido no tiene productos" };
  if (reales.length > 1) return { motivo: "el pedido trae varios productos y no se sabe cuál se reembolsó" };
  const l = reales[0];
  if (!l.sku_maestro_id) return { motivo: "el producto del pedido no está vinculado a un producto del inventario" };
  return { skuId: l.sku_maestro_id, unidades: Math.min(1_000_000, Math.max(1, Math.round(Number(l.cantidad) || 1))) };
}

type Fila = Record<string, unknown>;

export interface ResultadoSinRetiro {
  /** DIF-0000 del registro creado o ya existente. */
  numero?: number;
  creado: boolean;
  /** Por qué no se creó solo: hay que registrarlo a mano en Defectuosos. */
  pendiente?: string;
}

/**
 * Crea el registro de «Reembolso sin retiro» de una solicitud aprobada. No mueve inventario. Idempotente: si la solicitud ya tiene su registro (o ya se
 * registró a mano ese pedido y producto) no crea otro. Nunca lanza: si algo falla devuelve `pendiente` con el motivo.
 */
export async function registrarSinRetiroDeSolicitud(supabase: SupabaseClient, fila: Fila, autor: { id: string | null; nombre: string }): Promise<ResultadoSinRetiro> {
  try {
    const itemId = String(fila.item_id);
    const ordenId = typeof fila.orden_id === "string" ? fila.orden_id : null;
    if (!ordenId) return { creado: false, pendiente: "la solicitud no está unida a un pedido" };

    const { data: orden } = await supabase.from("ven_ordenes").select("numero, unidad_id").eq("id", ordenId).maybeSingle();
    if (!orden) return { creado: false, pendiente: "no se encontró el pedido" };
    const { data: unidad } = await supabase.from("fin_unidades").select("nombre, pais_id, paises(codigo)").eq("id", orden.unidad_id as string).maybeSingle();
    const pais = (Array.isArray(unidad?.paises) ? unidad?.paises[0] : unidad?.paises) as { codigo?: string } | null | undefined;
    if (pais?.codigo !== "PA") return { creado: false, pendiente: "Finanzas solo trabaja las mermas de Panamá" };
    const tienda = tiendaDeTexto(unidad?.nombre as string | null, fila.tienda_texto as string | null);
    if (!tienda) return { creado: false, pendiente: "no se pudo saber la tienda del pedido" };

    const { data: lineas } = await supabase.from("ven_orden_lineas").select("sku_maestro_id, cantidad, es_servicio").eq("orden_id", ordenId);
    const p = productoDelPedido((lineas ?? []) as LineaPedido[]);
    if ("motivo" in p) return { creado: false, pendiente: p.motivo };

    const { data: previos } = await supabase.from("wms_diferencias").select("numero, postventa_item_id, pedido, sku_maestro_id").eq("origen", "reembolso_sin_retiro").is("anulado_en", null).or(`postventa_item_id.eq.${itemId},and(pedido.eq.${orden.numero},sku_maestro_id.eq.${p.skuId})`).limit(1);
    if (previos?.length) return { creado: false, numero: Number(previos[0].numero) };

    const { data: maestro } = await supabase.from("skus_maestros").select("codigo, nombre").eq("id", p.skuId).maybeSingle();
    if (!maestro) return { creado: false, pendiente: "el producto del pedido no existe en el inventario" };

    const { data: nuevo, error } = await supabase
      .from("wms_diferencias")
      .insert({
        pais_id: unidad?.pais_id ?? null,
        origen: "reembolso_sin_retiro",
        motivo: "sin_retiro",
        tienda,
        asume: null,
        sku_maestro_id: p.skuId,
        producto: `${maestro.codigo} · ${maestro.nombre}`.slice(0, 300),
        unidades: p.unidades,
        descripcion: `Reembolso sin retiro aprobado por Administración: el cliente se queda el producto. Solicitud «${String(fila.nombre ?? "").slice(0, 200)}».`.slice(0, 600),
        pruebas: [],
        pedido: String(orden.numero).slice(0, 60),
        bodega_id: null,
        creado_por: autor.id,
        creado_por_nombre: `${autor.nombre} (Cambios y reembolsos)`.slice(0, 120),
        postventa_item_id: itemId,
      })
      .select("numero")
      .maybeSingle();
    if (error || !nuevo) {
      if (error?.code === "23505") return { creado: false };
      return { creado: false, pendiente: /postventa_item_id|check constraint|violates/i.test(error?.message ?? "") ? "falta correr la migración 1210 en Supabase" : "no se pudo guardar el registro" };
    }
    return { creado: true, numero: Number(nuevo.numero) };
  } catch {
    return { creado: false, pendiente: "no se pudo guardar el registro" };
  }
}
