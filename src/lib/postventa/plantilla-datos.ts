// Cambios y reembolsos › plantilla única (28 dic 2026): lo que necesita la plantilla de un pedido de Pedidos de tienda. Sus productos con el precio que
// pagó el cliente (para el reembolso) y el precio de venta de la tienda (para comparar un cambio), los productos de la tienda con su stock en la bodega,
// si está entregado o pagado por adelantado, el plazo de 10 días y las solicitudes que ya tiene. Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";
import { bodegaDeTienda, disponibles } from "@/lib/tienda/cambios-producto-datos";
import { diasDesdeEntrega, nombreVariante } from "@/lib/tienda/cambios-producto";
import { avisoPlazo, etapaDeFila, tipoDeSolicitud, type Etapa, type TipoSolicitud } from "./flujo";

export interface LineaPedido {
  linea: number;
  producto: string;
  cantidad: number;
  /** Lo que pagó el cliente por unidad (con descuento), de Shopify. */
  precioPagado: number | null;
  /** El precio de venta de la tienda hoy (la variante de Shopify). */
  precioVenta: number | null;
  skuMaestroId: string | null;
}

export interface ProductoTienda {
  varianteId: string;
  nombre: string;
  precio: number | null;
  skuMaestroId: string | null;
  /** En la bodega de la tienda; null si no se sabe. */
  disponible: number | null;
}

export interface SolicitudDelPedido {
  itemId: string;
  codigo: string | null;
  tipo: TipoSolicitud | null;
  etapa: Etapa;
}

export interface PedidoPlantilla {
  ordenId: string;
  numero: string;
  fecha: string;
  total: number;
  estado: string;
  entregado: boolean;
  entregadoEl: string | null;
  prepagado: boolean;
  aviso: string | null;
  bodega: string | null;
  lineas: LineaPedido[];
  productos: ProductoTienda[];
  solicitudes: SolicitudDelPedido[];
  /** Cambios que ya tiene (sin los archivados): el máximo es 2. */
  cambios: number;
}

/** La tienda de Shopify (tabla `tiendas`) de una unidad de Finanzas. */
async function tiendaDeUnidad(supabase: SupabaseClient, unidadNombre: string): Promise<string | null> {
  const { data } = await supabase.from("tiendas").select("id, nombre");
  return ((data ?? []) as { id: string; nombre: string }[]).find((t) => mismaTiendaUnidad(t.nombre, unidadNombre))?.id ?? null;
}

const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

export async function datosPlantilla(supabase: SupabaseClient, ordenId: string): Promise<PedidoPlantilla | null> {
  const { data: o } = await supabase
    .from("ven_ordenes")
    .select("id, numero, fecha, total, estado_entrega, fase, entregada_en, shopify_entregado_en, estado_pago, unidad_id, fin_unidades(nombre)")
    .eq("id", ordenId)
    .maybeSingle();
  if (!o) return null;
  const unidad = (Array.isArray(o.fin_unidades) ? o.fin_unidades[0] : o.fin_unidades) as { nombre: string } | null;
  const [{ data: lineas }, { data: casos }, prepago, bodega, tiendaId] = await Promise.all([
    supabase.from("ven_orden_lineas").select("linea, producto, cantidad, precio, sku, sku_maestro_id, es_servicio").eq("orden_id", ordenId).order("linea"),
    supabase.from("mon_postventa").select("item_id, codigo, tipos, etapa, estado").eq("orden_id", ordenId).is("archivado_en", null),
    supabase
      .from("ven_ordenes")
      .select("pago_anticipado_en")
      .eq("id", ordenId)
      .maybeSingle()
      .then((r) => !!r.data?.pago_anticipado_en, () => false),
    o.unidad_id ? bodegaDeTienda(supabase, String(o.unidad_id)) : Promise.resolve(null),
    unidad ? tiendaDeUnidad(supabase, unidad.nombre) : Promise.resolve(null),
  ]);
  const { data: vs } = tiendaId
    ? await supabase.from("tienda_variantes").select("id, producto_titulo, variante_titulo, sku, precio, sku_maestro_id, no_fisico, estado_shopify, en_shopify").eq("tienda_id", tiendaId).limit(5000)
    : { data: [] as Record<string, unknown>[] };
  const variantes = (vs ?? []) as { id: string; producto_titulo: string; variante_titulo: string | null; sku: string | null; precio: number | string | null; sku_maestro_id: string | null; no_fisico: boolean | null; estado_shopify: string | null; en_shopify: boolean | null }[];
  const stock = bodega ? await disponibles(supabase, bodega.id, variantes.map((v) => v.sku_maestro_id).filter((x): x is string => !!x)) : new Map<string, number>();
  const porSku = new Map(variantes.filter((v) => v.sku).map((v) => [String(v.sku).trim().toLowerCase(), v]));
  const porMaestro = new Map(variantes.filter((v) => v.sku_maestro_id).map((v) => [v.sku_maestro_id as string, v]));
  const lineasPedido: LineaPedido[] = ((lineas ?? []) as { linea: number; producto: string | null; cantidad: number | string; precio: number | string | null; sku: string | null; sku_maestro_id: string | null; es_servicio: boolean }[])
    .filter((l) => !l.es_servicio)
    .map((l) => {
      const v = (l.sku ? porSku.get(l.sku.trim().toLowerCase()) : undefined) ?? (l.sku_maestro_id ? porMaestro.get(l.sku_maestro_id) : undefined);
      return {
        linea: l.linea,
        producto: l.producto ?? "(sin nombre)",
        cantidad: Math.max(1, Math.round(Number(l.cantidad) || 1)),
        precioPagado: num(l.precio),
        precioVenta: v ? num(v.precio) : num(l.precio),
        skuMaestroId: l.sku_maestro_id ?? v?.sku_maestro_id ?? null,
      };
    });
  const productos: ProductoTienda[] = variantes
    .filter((v) => v.en_shopify !== false && (v.estado_shopify ?? "active") === "active" && !v.no_fisico)
    .map((v) => ({ varianteId: v.id, nombre: nombreVariante({ producto: v.producto_titulo, variante: v.variante_titulo }), precio: num(v.precio), skuMaestroId: v.sku_maestro_id, disponible: bodega && v.sku_maestro_id ? (stock.get(v.sku_maestro_id) ?? 0) : null }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const solicitudes: SolicitudDelPedido[] = ((casos ?? []) as { item_id: string; codigo: string | null; tipos: string[] | null; etapa: string | null; estado: string | null }[]).map((c) => ({
    itemId: c.item_id,
    codigo: c.codigo,
    tipo: tipoDeSolicitud(c.tipos ?? []),
    etapa: etapaDeFila(c.etapa, c.estado),
  }));
  const entregado = o.estado_entrega === "entregada" || o.fase === "entregada";
  const entregadoEl = ((o.entregada_en as string | null) ?? (o.shopify_entregado_en as string | null) ?? null)?.slice(0, 10) ?? null;
  return {
    ordenId,
    numero: String(o.numero),
    fecha: String(o.fecha),
    total: Number(o.total) || 0,
    estado: String(o.estado_entrega ?? ""),
    entregado,
    entregadoEl,
    prepagado: prepago || /^paid$/i.test(String(o.estado_pago ?? "")),
    aviso: entregado ? avisoPlazo(diasDesdeEntrega(entregadoEl)) : null,
    bodega: bodega?.nombre ?? null,
    lineas: lineasPedido,
    productos,
    solicitudes,
    cambios: solicitudes.filter((s) => s.tipo === "cambio").length,
  };
}
