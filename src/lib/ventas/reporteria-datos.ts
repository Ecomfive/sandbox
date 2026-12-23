// Reportería de pedidos: lo que se lee de Supabase (solo servidor; los permisos los revisa la página o la acción que llama). Un mes a la vez, todas
// las tiendas del país o una: los pedidos con sus líneas, el cliente, el costo (el de la Matriz o, si no lo trae, el de Compras) y lo editado a mano.

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { zonaDeEtiquetas } from "@/lib/tienda/ordenes-finanzas";
import { ESTADO_SIN_RETIRO } from "@/lib/wms/reembolso-sin-retiro";
import type { EstadoEntrega } from "./matriz";
import type { FilaReporteria } from "./reporteria";

export const SIN_MIGRACION_REPORTERIA = "Falta correr la migración 0310 (Reportería de pedidos) en Supabase: las columnas de administración salen vacías.";

export interface TiendaReporteria {
  id: string;
  nombre: string;
}

/** Las tiendas del país (las unidades del libro de clase «tienda»). */
export async function tiendasReporteria(supabase: SupabaseClient, paisId: string): Promise<TiendaReporteria[]> {
  const { data } = await supabase.from("fin_unidades").select("id, nombre").eq("clase", "tienda").eq("pais_id", paisId).order("nombre");
  return (data ?? []).map((u) => ({ id: u.id as string, nombre: u.nombre as string }));
}

/** Los meses que tienen pedidos en esas tiendas, del más nuevo al más viejo (AAAA-MM), y las tiendas que tienen alguno. */
export async function mesesReporteria(supabase: SupabaseClient, unidades: string[]): Promise<{ meses: string[]; conPedidos: Set<string> }> {
  if (!unidades.length) return { meses: [], conPedidos: new Set() };
  const { data } = await supabase.from("ven_resumen_mensual").select("periodo, unidad_id").in("unidad_id", unidades);
  return {
    meses: [...new Set((data ?? []).map((r) => String(r.periodo).slice(0, 7)))].sort().reverse(),
    conPedidos: new Set((data ?? []).map((r) => r.unidad_id as string)),
  };
}

const COLS_BASE =
  "id, unidad_id, numero, fecha, origen, estado_pago, etiquetas, estado_entrega, transportista, fecha_envio, resultado_courier, motivo_cancelacion, forma_pago_texto, mes_gestion, total, facturado, factura_numero, fecha_devolucion, costo_envio";
const COLS_0310 =
  "estado_matriz, verificado, preparacion, courier_matriz, monto_envio, monto_envio_se, monto_pagado_delivery, delivery, cambio_monto, cambio_forma_pago, cambio_envio, fecha_devolucion_texto, bloque_facturado";
const COLS_REL = "ven_orden_lineas(linea, producto, sku, cantidad, costo_excel, es_servicio), ven_ordenes_clientes(nombre, telefono, direccion, corregimiento, notas";

type Orden = Record<string, unknown> & {
  ven_orden_lineas: { linea: number; producto: string | null; sku: string | null; cantidad: number | null; costo_excel: number | null; es_servicio: boolean }[] | null;
  ven_ordenes_clientes: Record<string, unknown> | Record<string, unknown>[] | null;
};

/**
 * Los costos de las líneas de un mes en una sola pasada (función `ven_reporteria_costos`, migración 1066): la misma regla de `ven_lineas_costo` pero calculando el costo de la hoja
 * una vez por producto y fecha. `null` si la función todavía no existe (se lee la vista, más lenta, con los mismos números).
 */
async function costosEnUnaPasada(supabase: SupabaseClient, unidades: string[], periodo: string): Promise<CostoLinea[] | null> {
  try {
    const { data, error } = await supabase.rpc("ven_reporteria_costos", { p_unidades: unidades, p_periodo: periodo });
    return error || !Array.isArray(data) ? null : (data as CostoLinea[]);
  } catch {
    return null;
  }
}

type CostoLinea = { orden_id: string; linea: number; costo: number | null; costo_fuente: string; costo_hoja?: number | null };

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const txt = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));

/**
 * Los pedidos de un mes (`periodo` = AAAA-MM-01) de esas tiendas, una fila por línea. `faltaMigracion` si todavía no existen las columnas de 0310
 * (se lee igual, sin ellas).
 */
export async function cargarReporteria(
  supabase: SupabaseClient,
  tiendas: TiendaReporteria[],
  periodo: string,
): Promise<{ filas: FilaReporteria[]; faltaMigracion: boolean }> {
  if (!tiendas.length) return { filas: [], faltaMigracion: false };
  const unidades = tiendas.map((t) => t.id);
  const nombre = new Map(tiendas.map((t) => [t.id, t.nombre]));
  const leer = (cols: string) =>
    traerTodasLasFilas<Orden>((d, h) =>
      supabase.from("ven_ordenes").select(cols).in("unidad_id", unidades).eq("periodo", periodo).order("fecha", { ascending: false }).order("numero", { ascending: false }).range(d, h) as unknown as PromiseLike<{ data: Orden[] | null; error: unknown }>,
    );
  // Los pedidos, el costo de Compras de cada línea (para las que la Matriz no trae «COSTO PRODUCTO») y lo editado a mano, los tres a la vez.
  const leerOrdenes = async (): Promise<{ ordenes: Orden[]; faltaMigracion: boolean }> => {
    try {
      return { ordenes: await leer(`${COLS_BASE}, ${COLS_0310}, ${COLS_REL}, provincia)`), faltaMigracion: false };
    } catch {
      return { ordenes: await leer(`${COLS_BASE}, ${COLS_REL})`), faltaMigracion: true };
    }
  };
  type Costo = CostoLinea;
  // Lo de antes: la vista por tandas de 1.000. Con la 0992 trae también el costo de la hoja de Costos de producto (`costo_hoja`), que manda; sin ella, lo de antes.
  const leerCostosDeLaVista = () =>
    traerTodasLasFilas<Costo>((d, h) =>
        supabase.from("ven_lineas_costo").select("orden_id, linea, costo, costo_fuente, costo_hoja").in("unidad_id", unidades).eq("periodo", periodo).order("orden_id").order("linea").range(d, h) as unknown as PromiseLike<{ data: Costo[] | null; error: unknown }>,
      ).catch(() =>
        traerTodasLasFilas<Costo>((d, h) =>
          supabase.from("ven_lineas_costo").select("orden_id, linea, costo, costo_fuente").in("unidad_id", unidades).eq("periodo", periodo).order("orden_id").order("linea").range(d, h) as unknown as PromiseLike<{ data: Costo[] | null; error: unknown }>,
        ).catch(() => [] as Costo[]),
      );
  const [{ ordenes, faltaMigracion }, costos, ediciones, sinRetiro] = await Promise.all([
    leerOrdenes(),
    // Con la 1066, una sola pasada que calcula el costo una vez por producto y fecha (21 dic 2026: leer la vista por tandas tardaba ~20 s); sin ella, la lectura de antes.
    costosEnUnaPasada(supabase, unidades, periodo).then((r) => r ?? leerCostosDeLaVista()),
    // Por el pedido (tienda y mes), en una sola consulta: de a 300 ids eran 26 viajes seguidos y la página tardaba 15 segundos.
    supabase
      .from("ven_orden_ediciones")
      .select("orden_id, campo, ven_ordenes!inner(unidad_id, periodo)")
      .in("ven_ordenes.unidad_id", unidades)
      .eq("ven_ordenes.periodo", periodo)
      .limit(20000)
      .then((r) => (r.error ? [] : (r.data ?? []))),
    pedidosSinRetiro(supabase),
  ]);
  const costoCompras = new Map<string, number>();
  const costoHoja = new Map<string, number>();
  for (const c of costos) {
    if (c.costo_hoja !== null && c.costo_hoja !== undefined && c.costo !== null) costoHoja.set(`${c.orden_id}:${c.linea}`, Number(c.costo));
    else if (c.costo !== null && c.costo_fuente === "costo_vigente") costoCompras.set(`${c.orden_id}:${c.linea}`, Number(c.costo));
  }
  const editadas = new Map<string, string[]>();
  for (const e of ediciones) editadas.set(e.orden_id as string, [...new Set([...(editadas.get(e.orden_id as string) ?? []), e.campo as string])]);

  const filas: FilaReporteria[] = [];
  for (const o of ordenes) {
    const c = (Array.isArray(o.ven_ordenes_clientes) ? o.ven_ordenes_clientes[0] : o.ven_ordenes_clientes) ?? {};
    const lineas = [...(o.ven_orden_lineas ?? [])].sort((a, b) => a.linea - b.linea);
    const id = o.id as string;
    for (const [k, l] of (lineas.length ? lineas : [null]).entries()) {
      // Primero la hoja de Costos de producto (por producto y fecha del pedido); si no, la Matriz; si no, el costo de antes.
      const deHoja = l ? costoHoja.get(`${id}:${l.linea}`) : undefined;
      const deCompras = l ? costoCompras.get(`${id}:${l.linea}`) : undefined;
      const deMatriz = l?.costo_excel !== null && l?.costo_excel !== undefined ? Number(l.costo_excel) : undefined;
      const costo = deHoja ?? deMatriz ?? deCompras ?? null;
      filas.push({
        id: `${id}:${l?.linea ?? 1}`,
        ordenId: id,
        linea: k + 1,
        tiendaId: o.unidad_id as string,
        tienda: nombre.get(o.unidad_id as string) ?? "",
        fecha: String(o.fecha),
        numero: String(o.numero),
        origen: txt(o.origen),
        estadoShopify: txt(o.estado_pago),
        etiquetas: txt(o.etiquetas),
        preparacion: txt(o.preparacion),
        notas: txt(c.notas),
        cliente: txt(c.nombre),
        telefono: txt(c.telefono),
        provincia: txt(c.provincia),
        corregimiento: txt(c.corregimiento),
        direccion: txt(c.direccion),
        zona: zonaDeEtiquetas(txt(o.etiquetas)),
        producto: l?.producto ?? null,
        sku: l?.sku ?? null,
        cantidad: l ? num(l.cantidad) : null,
        venta: k === 0 ? num(o.total) : null,
        estado: o.estado_entrega as EstadoEntrega,
        estadoMatriz: txt(o.estado_matriz),
        verificado: txt(o.verificado),
        courier: txt(o.courier_matriz) ?? txt(o.transportista),
        fechaEnvio: txt(o.fecha_envio),
        resultado: txt(o.resultado_courier),
        motivo: txt(o.motivo_cancelacion),
        delivery: txt(o.delivery),
        formaPago: txt(o.forma_pago_texto),
        mesCobro: txt(o.mes_gestion),
        pagadoDelivery: num(o.monto_pagado_delivery),
        costo,
        costoFuente: deHoja !== undefined ? "hoja" : deMatriz !== undefined ? "matriz" : deCompras !== undefined ? "compras" : null,
        // Sin la migración 0310, el envío sale de la suma de siempre.
        montoEnvio: faltaMigracion ? num(o.costo_envio) : num(o.monto_envio),
        montoEnvioSe: num(o.monto_envio_se),
        devueltosSe: txt(o.fecha_devolucion),
        fechaDevolucion: txt(o.fecha_devolucion_texto),
        cambioMonto: num(o.cambio_monto),
        cambioFormaPago: txt(o.cambio_forma_pago),
        cambioEnvio: num(o.cambio_envio),
        sinRetiro: sinRetiro.ordenes.has(id) || sinRetiro.pedidos.has(llaveSinRetiro(nombre.get(o.unidad_id as string) ?? "", String(o.numero))),
        facturado: o.facturado === true,
        factura: txt(o.factura_numero),
        bloque: txt(o.bloque_facturado),
        editadas: editadas.get(id) ?? [],
      });
    }
  }
  return { filas, faltaMigracion };
}

const llaveSinRetiro = (tienda: string, numero: string) => `${tienda.toLowerCase().split(" ")[0]}|${numero.replace(/[^0-9a-z]/gi, "").toLowerCase()}`;

/**
 * Los pedidos reembolsados cuyo producto no se retira (23 dic 2026): las solicitudes de Cambios y reembolsos aprobadas como «No se retira» y los registros de
 * Defectuosos con origen «Reembolso sin retiro» (por pedido y tienda). Son pocos; sin la migración 1210 o sin permisos, no marca nada.
 */
async function pedidosSinRetiro(supabase: SupabaseClient): Promise<{ ordenes: Set<string>; pedidos: Set<string> }> {
  const [a, b] = await Promise.all([
    supabase.from("mon_postventa").select("orden_id").eq("estado", ESTADO_SIN_RETIRO).not("orden_id", "is", null).is("archivado_en", null).limit(5000),
    supabase.from("wms_diferencias").select("pedido, tienda").eq("origen", "reembolso_sin_retiro").is("anulado_en", null).not("pedido", "is", null).limit(5000),
  ]);
  return {
    ordenes: new Set((a.error ? [] : (a.data ?? [])).map((r) => r.orden_id as string)),
    pedidos: new Set((b.error ? [] : (b.data ?? [])).map((r) => llaveSinRetiro(String(r.tienda), String(r.pedido)))),
  };
}

export interface Movimiento {
  id: string;
  ordenId: string;
  numero: string;
  campo: string;
  antes: string | null;
  despues: string | null;
  quien: string | null;
  cuando: string;
}

/** Los últimos cambios hechos a mano en los pedidos de esas tiendas (la pestaña «MOVIMIENTOS» del Excel). */
export async function movimientosReporteria(supabase: SupabaseClient, unidades: string[], limite = 60): Promise<Movimiento[]> {
  if (!unidades.length) return [];
  const { data, error } = await supabase
    .from("ven_orden_ediciones")
    .select("id, orden_id, campo, antes, despues, usuario_nombre, creado_en, ven_ordenes!inner(numero, unidad_id)")
    .in("ven_ordenes.unidad_id", unidades)
    .order("creado_en", { ascending: false })
    .limit(limite);
  if (error) return [];
  return (data ?? []).map((m) => {
    const o = (Array.isArray(m.ven_ordenes) ? m.ven_ordenes[0] : m.ven_ordenes) as { numero: string } | null;
    return { id: m.id as string, ordenId: m.orden_id as string, numero: o?.numero ?? "", campo: m.campo as string, antes: (m.antes as string | null) ?? null, despues: (m.despues as string | null) ?? null, quien: (m.usuario_nombre as string | null) ?? null, cuando: m.creado_en as string };
  });
}
