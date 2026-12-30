// Pagado por adelantado (pedido de María José, 26 y 27 dic 2026): el cliente pagó por Yappy o transferencia antes de recibir. El asesor sube el comprobante y lo marca en la
// ficha, pero **un comprobante no alcanza para despachar** (puede ser falso): el pedido queda «en espera» —también en Shopify— hasta que Conciliación ve el dinero en el banco y
// lo acredita. Recién ahí Despacho lo ve, la guía sale PAGADO y el repartidor ve «No cobrar». Aquí está la regla, en un solo lugar; pura, con prueba.

import { ADELANTADO_EN_ESPERA, cerradoPorFinanzas, ESPERA_LEVANTADA, MODULOS_FINANZAS } from "./gestion-atc";
import { etiquetasDe } from "./ordenes-finanzas";

/** Dónde se trabaja: en Costa Rica y Venezuela nadie concilia todavía estos pagos. */
export const PAIS_ADELANTADO = "PA";

/** Lo que hay que leer de `ven_ordenes` para saber si un pedido espera su pago o no se cobra. */
export const COLUMNAS_PAGO = "estado_pago, pago_anticipado_en, acreditado_en, etiquetas";
export interface PagoDePedido {
  estado_pago: unknown;
  pago_anticipado_en: unknown;
  acreditado_en: unknown;
  /** Como se guardan («A, B») o ya separadas. */
  etiquetas: unknown;
}

/** Solo vale lo que pone Conciliación (la fecha o la etiqueta «acreditado»). «Pagado» en Shopify no alcanza: lo puede marcar cualquiera con acceso a la tienda (28 dic 2026). */
const acreditado = (o: PagoDePedido): boolean =>
  !!o.acreditado_en || cerradoPorFinanzas(Array.isArray(o.etiquetas) ? o.etiquetas.map(String) : etiquetasDe((o.etiquetas as string | null) ?? null), null);

/** ¿Está pagado por adelantado y Conciliación todavía no ve el dinero? Mientras tanto no se despacha, aunque Shopify ya diga «Pagado». */
export const esperaPago = (o: PagoDePedido | null | undefined): boolean => !!o?.pago_anticipado_en && !acreditado(o);

/**
 * ¿El pago ya está confirmado? En uno por adelantado, solo si Conciliación lo acreditó; en los demás, como siempre (`cerradoPorFinanzas`). 28 dic 2026, Kenku #3982: se marcó
 * «Pagado» directo en Shopify y se perdió «no acreditado»; la ficha lo daba por pagado y escondía «Acreditar», así que nadie podía sacarlo de la espera.
 */
export const pagoConfirmado = (o: PagoDePedido): boolean =>
  o.pago_anticipado_en ? acreditado(o) : cerradoPorFinanzas(Array.isArray(o.etiquetas) ? o.etiquetas.map(String) : etiquetasDe((o.etiquetas as string | null) ?? null), (o.estado_pago as string | null) ?? null);

/** ¿El pedido ya está pagado y no se cobra al entregar? Uno por adelantado, solo cuando está acreditado. */
export function noSeCobra(o: PagoDePedido | null | undefined): boolean {
  if (!o) return false;
  return o.pago_anticipado_en ? acreditado(o) : /^paid$/i.test(String(o.estado_pago ?? ""));
}

/** «Cobros de tiendas»: donde se concilia el banco. */
export const MODULO_CONCILIA = "cobros-tiendas";

/**
 * Quién acredita a mano un pedido (también con la etiqueta): el pagado por adelantado, solo quien concilia, porque acreditarlo lo manda a despacho (27 dic 2026, pedido de
 * María José); los demás, Finanzas como siempre.
 */
export const modulosQueAcreditan = (pagoAdelantado: boolean): string[] => (pagoAdelantado ? [MODULO_CONCILIA] : MODULOS_FINANZAS);

/** Lo que se le dice a quien no concilia y quiere acreditar uno pagado por adelantado. */
export const SOLO_CONCILIACION = "Está pagado por adelantado: lo acredita solo Conciliación (quien edita Cobros de tiendas).";

/** Lo que se le dice a quien quiere despachar un pedido en espera de su pago. */
export const EN_ESPERA_DE_PAGO = "Está pagado por adelantado y en espera: Conciliación todavía no confirma el dinero en el banco. Cuando lo acredite, se levanta solo.";

/** Hasta cuándo después de prepararlo se deshace solo: más tarde el paquete pudo haber salido de verdad. */
export const MINUTOS_PARA_DESHACER = 120;

/**
 * Un pedido que espera su pago aparece preparado en Shopify (30 dic 2026, Kenku #3982: alguien le quitó la espera allá y lo preparó antes de que se acreditara). Recién preparado y sin guía, el
 * sistema lo deshace; con guía o ya entregado puede haber salido y solo se avisa. Uno preparado hace más tiempo no se toca.
 */
export function salidaSinPago(envios: readonly { creadoEn: string; conGuia: boolean; entregado: boolean }[], ahora: number): "deshacer" | "avisar" | null {
  const reciente = (e: { creadoEn: string }) => ahora - Date.parse(e.creadoEn) <= MINUTOS_PARA_DESHACER * 60_000;
  if (!envios.some(reciente)) return null;
  return envios.every((e) => reciente(e) && !e.conGuia && !e.entregado) ? "deshacer" : "avisar";
}

/** Ya acreditado, ¿falta que Shopify levante la espera? Con las notas del pedido de la más vieja a la más nueva: vale lo último que se dijo de ella. */
export function faltaLevantar(notas: readonly { texto: string }[]): boolean {
  const ultima = notas.findLast((n) => n.texto.startsWith(ESPERA_LEVANTADA) || n.texto.startsWith(ADELANTADO_EN_ESPERA));
  return !ultima?.texto.startsWith(ESPERA_LEVANTADA);
}

/** Cómo empieza la observación de quien concilia cuando el dinero no aparece (así se reconoce para cerrarla sola). */
export const NO_APARECE = "No encuentro en el banco el pago por adelantado";

/** La observación para el asesor, con lo que quiera agregar quien concilia. */
export const textoNoAparece = (nota: string): string => `${NO_APARECE}${nota ? `: ${nota.replace(/\.$/, "")}` : ""}. Revísalo con el cliente: si hay otro comprobante, súbelo; si no pagó, quita la marca y se cobra al entregar.`;

export interface PedidoParaMarcar {
  pago_anticipado_en: string | null;
  acreditado_en: string | null;
  cierre_mes: string | null;
  cod_cobrado: number | string | null;
  estado_entrega: string | null;
}

/** Lo que el asesor deja listo antes de marcarlo: la dirección, la etiqueta de ciudad o interior y el comprobante. */
export interface ListoParaMarcar {
  direccion: string | null;
  confirmado: boolean;
  comprobantes: number;
}

/** Por qué no se puede marcar «Pagado por adelantado»; null si se puede. */
export function bloqueoAlMarcar(o: PedidoParaMarcar, acreditado: boolean, listo: ListoParaMarcar): string | null {
  if (o.pago_anticipado_en) return "El pedido ya está marcado como pagado por adelantado.";
  if (o.estado_entrega === "cancelada") return "El pedido está anulado.";
  if (acreditado || o.acreditado_en || o.cierre_mes) return "El pago ya está acreditado.";
  if (Number(o.cod_cobrado ?? 0) > 0) return `El repartidor ya anotó que cobró $${Number(o.cod_cobrado).toFixed(2)} en este pedido: revísalo con Despacho.`;
  // Ya salió o ya se preparó: no puede quedar en espera.
  if (o.estado_entrega === "entregada" || o.estado_entrega === "devuelta") return "El pedido ya salió: el pago por adelantado se marca antes de despacharlo.";
  if (o.estado_entrega === "en_transito") return "El pedido ya está preparado y no puede quedar en espera. Si todavía no salió, quita el «Preparado» y vuelve a marcarlo.";
  if ((listo.direccion ?? "").trim().length < 5) return "Falta la dirección del cliente: complétala primero.";
  if (!listo.confirmado) return "Primero confirma el pedido con su etiqueta de ciudad o interior.";
  if (!listo.comprobantes) return "Sube primero el comprobante.";
  return null;
}

/** Por qué no se puede quitar la marca; null si se puede. */
export function bloqueoAlQuitar(o: PedidoParaMarcar, acreditado: boolean, estadoPago: string | null): string | null {
  if (!o.pago_anticipado_en) return "El pedido no está marcado como pagado por adelantado.";
  if (acreditado || o.acreditado_en || o.cierre_mes) return "El pago ya está acreditado.";
  // Los que se marcaron cuando el botón pasaba el pedido a «Pagado» en Shopify: eso no se deshace, y sin «no acreditado» quedaría como si el dinero ya estuviera en el banco.
  if (/^paid$/i.test(estadoPago ?? "")) return "El pedido ya está «Pagado» en Shopify, y eso no se puede deshacer: lo revisa Finanzas.";
  return null;
}

/** Lo que vuelve a cobrar el repartidor al quitar la marca: el total de un pedido contra entrega que sigue vivo; si no, nada. */
export function codAlQuitar(o: { metodo_pago: string | null; total: number | string | null; estado_entrega: string | null }): number | null {
  const total = Number(o.total ?? 0);
  return o.metodo_pago === "efectivo" && total > 0 && o.estado_entrega !== "cancelada" && o.estado_entrega !== "devuelta" ? Math.round(total * 100) / 100 : null;
}

/** Una fila de Envíos Delivery: «espera» = el pago no está confirmado y no se entrega; «todo» = no se cobra nada; «parte» = lleva varios pedidos y solo alguno está pagado. */
export type Prepago = "todo" | "parte" | "espera" | null;

const VIAJES_APARTE = ["CAMBIO", "RETIRO", "COMPLEMENTO"];

/**
 * Qué tan pagada está una fila, según los pedidos que lleva. Un cambio, un retiro o un complemento es otro viaje (lo que se cobra ahí no es el pedido) y lo que el
 * repartidor ya cobró se respeta.
 */
export function prepagoDeFila(f: { estado: string | null; formaPago: string | null; cobrado: number | null }, pedidos: readonly string[], prepagados: ReadonlySet<string>, enEspera: ReadonlySet<string> = new Set()): Prepago {
  const forma = (f.formaPago ?? "").trim().toUpperCase();
  if (VIAJES_APARTE.includes(forma) || (f.cobrado ?? 0) > 0) return null;
  if (f.estado === "ENTREGADO" && forma && forma !== "PREVIO PAGO") return null;
  if (f.estado !== "ENTREGADO" && pedidos.some((id) => enEspera.has(id))) return "espera";
  const pagados = pedidos.filter((id) => prepagados.has(id)).length;
  return !pagados ? null : pagados === pedidos.length ? "todo" : "parte";
}
