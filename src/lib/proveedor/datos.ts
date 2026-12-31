// Portal del proveedor: la lectura del espejo (`proveedor_pedidos`, migración 0124) que usan las dos vistas. Solo servidor, con el
// cliente de servicio; quien llama ya comprobó el acceso (el módulo en nuestra vista, la cuenta del proveedor en el portal).

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasConError } from "@/lib/supabase/paginar";
import type { EtapaPortal, ViaPortal } from "./espejo";
import { COLUMNAS_ESPECIFICACIONES, especificacionesDeFila, type Especificaciones } from "./especificaciones";
import { cargarConfirmaciones } from "./historial-datos";
import type { Plazo } from "./transito";

export interface Proveedor {
  id: string;
  nombre: string;
  nombreEnCompras: string;
  diasAnticipo: number;
  porcentajeAnticipo: number;
}

/** Un pedido tal como lo ve el proveedor (sin precio de venta, tiendas, responsables ni nada interno). */
export interface PedidoPortal {
  id: string;
  compraId: string;
  referencia: string | null;
  producto: string;
  fotoReferencia: string | null;
  paisCodigo: string | null;
  via: ViaPortal;
  modalidad: string | null;
  etapa: EtapaPortal;
  unidadesPedidas: number | null;
  unidades: number | null;
  montoTotal: number | null;
  costoUnitario: number | null;
  notaParaProveedor: string | null;
  fechaEnvio: string | null;
  fechaLlegada: string | null;
  primerPago: number | null;
  fechaPago1: string | null;
  segundoPago: number | null;
  fechaPago2: string | null;
  pagadoAProveedor: number | null;
  fotoRealRuta: string | null;
  comentarioProveedor: string | null;
  cotizadoEn: string | null;
  actualizadoEn: string;
  /** Anticipo distinto del de siempre (lo dice la hoja de pagos de Shen Zhen; migración 0127). */
  anticipoMonto: number | null;
  /** Cuándo Ecomfive lo confirmó (lo pasó a «En producción» por última vez), de la Actividad de la compra. */
  confirmadoEn: string | null;
  /** Urgente, alta, normal («Media») o baja, la que marca Ecomfive en Compras (migración 0270); null sin prioridad. */
  prioridad: string | null;
  /** Desde cuándo está la compra en su etapa (migración 0270): de aquí salen el tiempo para cotizar, la decisión y los días en producción. */
  etapaDesde: string | null;
  /** Cuántas cajas («Cartons») lleva el envío (migración 0299); null mientras no las anote. */
  cajas: number | null;
  /** Las imágenes de la etiqueta de las cajas que subió el proveedor (rutas del bucket del portal, migración 0299). */
  etiquetasRutas: string[];
  /** Contenido neto, peso y medidas de una unidad, que anota el proveedor (migración 1266). */
  especificaciones: Especificaciones;
}

/** Lo que agregó la migración 1266: sin ella el portal sigue funcionando, sin especificaciones. */
const COLUMNAS_1266 = `, ${COLUMNAS_ESPECIFICACIONES}`;
const COLUMNAS =
  "id, compra_id, referencia, producto, foto_referencia, pais_codigo, via, modalidad, etapa, unidades_pedidas, unidades, monto_total, costo_unitario, nota_para_proveedor, fecha_envio, fecha_llegada, primer_pago, fecha_pago_1, segundo_pago, fecha_pago_2, pagado_a_proveedor, foto_real_ruta, comentario_proveedor, cotizado_en, actualizado_en, anticipo_monto, prioridad, etapa_desde, cajas, etiquetas_rutas" + COLUMNAS_1266;
/** Lo que agregó la migración 0299: sin ella el portal sigue funcionando, sin cajas ni etiquetas. */
const COLUMNAS_0299 = ", cajas, etiquetas_rutas";
/** Lo que agregó la migración 0270: sin ella el portal sigue funcionando, sin prioridades ni plazos. */
const COLUMNAS_0270 = ", prioridad, etapa_desde";

type Fila = Record<string, unknown>;
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const txt = (v: unknown) => (v === null || v === undefined ? null : String(v));

export function pedidoDesdeFila(f: Fila): PedidoPortal {
  return {
    id: String(f.id),
    compraId: String(f.compra_id),
    referencia: txt(f.referencia),
    producto: String(f.producto),
    fotoReferencia: txt(f.foto_referencia),
    paisCodigo: txt(f.pais_codigo),
    via: f.via === "aire" ? "aire" : "mar",
    modalidad: txt(f.modalidad),
    etapa: f.etapa as EtapaPortal,
    unidadesPedidas: num(f.unidades_pedidas),
    unidades: num(f.unidades),
    montoTotal: num(f.monto_total),
    costoUnitario: num(f.costo_unitario),
    notaParaProveedor: txt(f.nota_para_proveedor),
    fechaEnvio: txt(f.fecha_envio),
    fechaLlegada: txt(f.fecha_llegada),
    primerPago: num(f.primer_pago),
    fechaPago1: txt(f.fecha_pago_1),
    segundoPago: num(f.segundo_pago),
    fechaPago2: txt(f.fecha_pago_2),
    pagadoAProveedor: num(f.pagado_a_proveedor),
    fotoRealRuta: txt(f.foto_real_ruta),
    comentarioProveedor: txt(f.comentario_proveedor),
    cotizadoEn: txt(f.cotizado_en),
    actualizadoEn: String(f.actualizado_en),
    anticipoMonto: num(f.anticipo_monto),
    confirmadoEn: null,
    prioridad: txt(f.prioridad),
    etapaDesde: txt(f.etapa_desde),
    cajas: num(f.cajas),
    etiquetasRutas: Array.isArray(f.etiquetas_rutas) ? (f.etiquetas_rutas as unknown[]).map(String) : [],
    especificaciones: especificacionesDeFila(f),
  };
}

/** Clave de un plazo: país y vía («PA|mar»). */
export const clavePlazo = (pais: string | null, via: ViaPortal) => `${pais ?? ""}|${via}`;

export interface Espejo {
  proveedor: Proveedor;
  pedidos: PedidoPortal[];
  /** Plazo prometido por país y vía, de Compras › Envíos (las rutas del proveedor como agente). */
  plazos: Record<string, Plazo>;
}

/** Todo lo visible del espejo de un proveedor y sus plazos. Devuelve el error como valor. */
export async function cargarEspejo(supabase: SupabaseClient, proveedorId: string): Promise<Espejo | { error: string }> {
  const { data: p, error: errorProveedor } = await supabase
    .from("proveedores")
    .select("id, nombre, nombre_en_compras, dias_anticipo, porcentaje_anticipo")
    .eq("id", proveedorId)
    .eq("activo", true)
    .maybeSingle();
  if (errorProveedor) return { error: "Falta correr en Supabase la migración 0124 (portal del proveedor)." };
  if (!p) return { error: "Proveedor no encontrado." };
  const proveedor: Proveedor = {
    id: p.id as string,
    nombre: p.nombre as string,
    nombreEnCompras: p.nombre_en_compras as string,
    diasAnticipo: Number(p.dias_anticipo),
    porcentajeAnticipo: Number(p.porcentaje_anticipo),
  };
  const leerPedidos = (columnas: string) =>
    traerTodasConError<Fila>((desde, hasta) =>
      supabase.from("proveedor_pedidos").select(columnas).eq("proveedor_id", proveedorId).eq("visible", true).order("actualizado_en", { ascending: false }).range(desde, hasta) as unknown as PromiseLike<{ data: Fila[] | null; error: unknown }>,
    );
  const [primeros, rutas] = await Promise.all([
    leerPedidos(COLUMNAS),
    supabase.from("wms_rutas_envio").select("agente, pais_codigo, via, dias_min, dias_max").eq("activo", true).ilike("agente", proveedor.nombreEnCompras).order("actualizado_en"),
  ]);
  // Sin la migración 1266 (especificaciones), la 0299 (cajas), la 0270 (prioridad y plazos) o la 0127 (anticipo distinto) el portal sigue funcionando sin esos datos.
  const sin1266 = COLUMNAS.replace(COLUMNAS_1266, "");
  const sin0299 = sin1266.replace(COLUMNAS_0299, "");
  const sin0270 = sin0299.replace(COLUMNAS_0270, "");
  let pedidos = primeros;
  for (const columnas of [sin1266, sin0299, sin0270, sin0270.replace(", anticipo_monto", "")]) if (pedidos.error) pedidos = await leerPedidos(columnas);
  if (pedidos.error) return { error: "No se pudieron cargar los pedidos del proveedor." };
  // Si un país y vía tienen dos rutas activas, manda la que se cambió por último (van en orden).
  const plazos: Record<string, Plazo> = {};
  for (const r of rutas.data ?? []) {
    if (r.via !== "mar" && r.via !== "aire") continue;
    plazos[clavePlazo(r.pais_codigo as string, r.via)] = { min: num(r.dias_min), max: num(r.dias_max) };
  }
  // La fecha de confirmación se muestra en «En producción» y «Enviado»: solo se busca la de esos pedidos.
  const filas = pedidos.data ?? [];
  const confirmaciones = await cargarConfirmaciones(
    supabase,
    filas.filter((f) => f.etapa === "produccion" || f.etapa === "enviado").map((f) => String(f.compra_id)),
  );
  const lista = filas.map((f) => ({ ...pedidoDesdeFila(f), confirmadoEn: confirmaciones[String(f.compra_id)] ?? null }));
  return { proveedor, pedidos: lista, plazos };
}
