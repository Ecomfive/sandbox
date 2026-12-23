// Reportería › Cobros y acreditación (22 dic 2026): de cada pedido por cobrar, de dónde viene su depósito, si ya está acreditado y, si no, dónde está
// trabado y quién lo tiene que mover. Aquí no se confirma nada: acredita quien concilia. Sin base ni React, con prueba.

import { formaDePago } from "@/lib/monday/columnas";
import type { FilaReparto, GuiaRep } from "./salidas";

export const RESPONSABLES = { seguimiento: "Seguimiento", conciliacion: "Conciliación", atc: "ATC", despacho: "Despacho" } as const;
export type Responsable = keyof typeof RESPONSABLES;
export const esResponsable = (v: unknown): v is Responsable => typeof v === "string" && Object.hasOwn(RESPONSABLES, v);

export const ORIGENES = {
  cierre: "Cierre del repartidor",
  servientrega: "Informe de Servientrega",
  comprobante: "Comprobante del asesor",
  yappy: "Yappy",
  mipos: "MiPOS",
  sin_dato: "Sin dato",
} as const;
export type OrigenDeposito = keyof typeof ORIGENES;

export interface DepositoBanco {
  fecha: string;
  banco: string | null;
  referencia: string | null;
}

/** Un cobro de los informes cargados (Servientrega por guía; Yappy y MiPOS por número de pedido). */
export interface CobroInforme {
  fuente: "yappy" | "mipos" | "servientrega";
  referencia: string | null;
  lote: string | null;
  fecha: string;
  monto: number;
  deposito: DepositoBanco | null;
}

export interface CierreRepartidor {
  estado: "enviado" | "validado" | "devuelto";
}

export interface DatosCobro {
  estado: string;
  total: number;
  formaPago: string | null;
  acreditado: boolean;
  acreditadoEn: string | null;
  acreditadoBanco: string | null;
  acreditadoReferencia: string | null;
  anticipado: boolean;
  /** «no acreditado» en las etiquetas, o la prueba del pago que trae la entrega. */
  pagoReportado: boolean;
  reparto: readonly FilaReparto[];
  guias: readonly GuiaRep[];
  informes: readonly CobroInforme[];
  /** El depósito conciliado contra este pedido, si el banco lo tiene. */
  depositoDirecto: DepositoBanco | null;
  cierre: CierreRepartidor | null;
}

export type EstadoCobro = "acreditado" | "en_banco" | "por_acreditar" | "no_aplica";
export type MarcaPago = "acreditado" | "anticipado" | "pagado" | "sin_pago";
export const MARCAS: Record<MarcaPago, string> = {
  acreditado: "Acreditado",
  anticipado: "Pagado anticipado",
  pagado: "Pagado · por acreditar",
  sin_pago: "Sin pago registrado",
};

export interface Cobro {
  estado: EstadoCobro;
  marca: MarcaPago;
  origen: OrigenDeposito;
  /** Dónde está trabado, en palabras; null si ya está acreditado o no aplica. */
  traba: string | null;
  responsable: Responsable | null;
  deposito: DepositoBanco | null;
}

const corta = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "");

export function cobroDe(d: DatosCobro): Cobro {
  const entregado = d.estado === "entregada";
  const fila = [...d.reparto].filter((f) => f.grupo === "entregado").sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""))[0] ?? null;
  const guia = d.guias.find((g) => g.grupo === "entregado") ?? null;
  const forma = formaDePago(fila?.formaPago ?? d.formaPago);
  const origen: OrigenDeposito = d.anticipado
    ? forma === "yappy"
      ? "yappy"
      : forma === "tarjeta"
        ? "mipos"
        : "comprobante"
    : guia
      ? "servientrega"
      : forma === "efectivo"
        ? "cierre"
        : forma === "yappy"
          ? "yappy"
          : forma === "tarjeta"
            ? "mipos"
            : forma === "transferencia"
              ? "comprobante"
              : "sin_dato";
  const marca: MarcaPago = d.acreditado ? "acreditado" : d.anticipado ? "anticipado" : d.pagoReportado ? "pagado" : "sin_pago";
  const informe = d.informes.find((i) => (origen === "servientrega" ? i.fuente === "servientrega" : i.fuente === origen)) ?? null;
  const deposito = d.acreditadoEn
    ? { fecha: d.acreditadoEn, banco: d.acreditadoBanco, referencia: d.acreditadoReferencia }
    : (d.depositoDirecto ?? d.informes.find((i) => i.deposito)?.deposito ?? null);
  const base = { marca, origen, deposito };
  if (d.acreditado) return { ...base, estado: "acreditado", traba: null, responsable: null };
  // Sin entregar y sin pago por adelantado todavía no hay nada que cobrar.
  if (d.total <= 0 || (!entregado && !d.anticipado) || d.estado === "cancelada" || d.estado === "no_gestionada") return { ...base, estado: "no_aplica", traba: null, responsable: null };
  if (deposito) return { ...base, estado: "en_banco", traba: "El depósito ya está en el banco: falta acreditar", responsable: "conciliacion" };

  const falta = (traba: string, responsable: Responsable): Cobro => ({ ...base, estado: "por_acreditar", traba, responsable });
  if (origen === "servientrega")
    return informe
      ? falta(`En el informe de Servientrega${informe.lote ? ` (${informe.lote})` : ""}: falta encontrarlo en el banco`, "conciliacion")
      : falta(`La guía ${guia?.guia ?? ""} no está en el informe de pagos de Servientrega`.replace("  ", " "), "seguimiento");
  if (origen === "cierre") {
    const dia = corta(fila?.fecha ?? null);
    if (!d.cierre) return falta(`${fila?.courier ?? "El repartidor"} no tiene cierre${dia ? ` del ${dia}` : ""}`, "despacho");
    if (d.cierre.estado === "enviado") return falta(`Cierre${dia ? ` del ${dia}` : ""} enviado, sin validar`, "despacho");
    if (d.cierre.estado === "devuelto") return falta(`Cierre${dia ? ` del ${dia}` : ""} devuelto al repartidor`, "despacho");
    return falta(`Cierre${dia ? ` del ${dia}` : ""} validado: falta el depósito en el banco`, "conciliacion");
  }
  if (origen === "yappy" || origen === "mipos")
    return informe ? falta(`En el detalle de ${ORIGENES[origen]}: falta encontrarlo en el banco`, "conciliacion") : falta(`No aparece en el detalle de ${ORIGENES[origen]}`, "conciliacion");
  if (origen === "comprobante") return d.anticipado || (fila?.comprobantes ?? 0) > 0 ? falta("Hay comprobante: falta encontrarlo en el banco", "conciliacion") : falta("Falta el comprobante de la transferencia", "atc");
  return falta("No se sabe cómo pagó", "seguimiento");
}

export interface CasoReembolso {
  monto: number | null;
  desde: string | null;
}
export interface DebitoBanco {
  fecha: string;
  monto: number;
  banco: string | null;
  referencia: string | null;
}

/** El débito del banco que corresponde a un reembolso: el mismo monto, desde el día del caso y hasta 30 días después. Con varios iguales, el más cercano. */
export function debitoDeReembolso(c: CasoReembolso, debitos: readonly DebitoBanco[]): DebitoBanco | null {
  if (!c.monto || !c.desde) return null;
  const inicio = Date.parse(`${c.desde.slice(0, 10)}T12:00:00Z`);
  return (
    debitos
      .filter((d) => Math.abs(Math.abs(d.monto) - c.monto!) < 0.005)
      .map((d) => ({ d, dias: (Date.parse(`${d.fecha}T12:00:00Z`) - inicio) / 86_400_000 }))
      .filter((x) => x.dias >= 0 && x.dias <= 30)
      .sort((a, b) => a.dias - b.dias)[0]?.d ?? null
  );
}
