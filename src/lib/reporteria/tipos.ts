// Reportería de pedidos (22 dic 2026): el pedido tal como lo leen sus pantallas. Se puede mandar al navegador.

import type { Alerta } from "./alertas";
import type { Cobro } from "./cobros";
import type { Ciclo } from "./ciclo";
import type { Salida } from "./salidas";

export interface LineaRep {
  producto: string;
  /** El nombre y el código en Producto, si la línea está unida. */
  nombreSistema: string | null;
  codigo: string | null;
  sku: string | null;
  skuId: string | null;
  pedida: number;
  /** Lo que sigue en el pedido después de editarlo en Shopify. */
  vigente: number;
  /** Envío prioritario, garantía…: es un cargo, no mercancía. */
  servicio: boolean;
  costoUnitario: number | null;
  /** Precio por unidad en Shopify, con su descuento, si se conoce. */
  precio: number | null;
}

export interface CasoRep {
  id: string;
  tipos: string[];
  estado: string | null;
  motivo: string | null;
  abierto: boolean;
  detalle: string | null;
  reembolso: number | null;
  desde: string | null;
  /** El débito del banco que le corresponde (solo reembolsos). */
  debito: { fecha: string; banco: string | null; referencia: string | null } | null;
}

/** Lo que se escribe a mano (las columnas de `EDITABLES_FICHA`). */
export interface ManualRep {
  motivo_cancelacion: string | null;
  delivery: string | null;
  forma_pago_texto: string | null;
  mes_gestion: string | null;
  monto_pagado_delivery: number | null;
  monto_envio: number | null;
  monto_envio_se: number | null;
  fecha_devolucion_texto: string | null;
  cambio_monto: number | null;
  cambio_forma_pago: string | null;
  cambio_envio: number | null;
  facturado: boolean;
  factura_numero: string | null;
  bloque_facturado: string | null;
}

export interface PedidoRep {
  id: string;
  numero: string;
  fecha: string;
  cliente: string | null;
  telefono: string | null;
  provincia: string | null;
  corregimiento: string | null;
  direccion: string | null;
  notas: string | null;
  zona: string | null;
  etiquetas: string[];
  estado: string;
  estadoShopify: string | null;
  /** Ya sin lo que se reembolsó en Shopify. */
  total: number;
  /** Lo que se reembolsó en Shopify, que `total` ya no trae. */
  reembolsadoShopify: number;
  /** El cliente mostró otro precio y atención al cliente lo aprobó (29 dic 2026): `total` ya es el aprobado; aquí el original, la diferencia y el motivo. */
  precioChat?: { original: number; aprobado: number; diferencia: number; motivo: string | null } | null;
  confirmadaEn: string | null;
  despachadaEn: string | null;
  entregadaEn: string | null;
  devueltaEn: string | null;
  anticipadoPor: string | null;
  cierreMes: string | null;
  facturado: boolean;
  lineas: LineaRep[];
  salidas: Salida[];
  /** Lo que costaron sus salidas o, si no se sabe, lo escrito a mano. */
  costoEnvios: number | null;
  /** Veces que Servientrega cobró de más. */
  cobrosDeMas: number;
  casos: CasoRep[];
  /** Se reembolsó y el cliente se queda el producto: no se espera una devolución (23 dic 2026; de Cambios y reembolsos o de Defectuosos). */
  sinRetiro: boolean;
  cobro: Cobro;
  ciclo: Ciclo;
  /** Lo que hay que revisar; puede ser más de una cosa. */
  alertas: Alerta[];
  manual: ManualRep;
  /** Lo que el cierre del repartidor deposita para la tienda, si se cobró en efectivo. */
  cierreMonto: number | null;
  observacionesAbiertas: number;
}

export interface ObservacionRep {
  id: string;
  ordenId: string;
  numero: string;
  tienda: string | null;
  sobre: "pedido" | "deposito";
  responsable: string;
  texto: string;
  creadoPor: string | null;
  creadoEn: string;
  respuesta: string | null;
  respondidaPor: string | null;
  respondidaEn: string | null;
  resueltaEn: string | null;
}
