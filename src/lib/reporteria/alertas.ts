// Reportería › «Por revisar» (24 dic 2026, diseño de Administración): las alertas de un pedido. Un pedido puede tener varias y sigue contando en su punto
// del ciclo. Sin base ni React, con prueba.

export const ALERTAS = {
  sin_acreditar: "Entregado sin acreditar +2 días",
  cobro_distinto: "Cobro de más o de menos",
  dos_cobros: "Pedido con dos cobros",
  sin_costo: "Producto sin costo",
  sin_atender: "Detenido +1 día sin atender (ATC)",
  sin_moverse: "Sin moverse +7 días",
  contradice: "El reparto dice otra cosa",
  observacion: "Con observación abierta",
} as const;
export type Alerta = keyof typeof ALERTAS;

export const DIAS_SIN_ACREDITAR = 2;
/** Servientrega paga con su informe semanal: mientras la guía no salga en uno, se espera una semana más. */
export const DIAS_INFORME_SERVIENTREGA = 7;
export const DIAS_SIN_MOVERSE = 7;
export const DIAS_SIN_ATENDER = 1;

export interface DatosAlerta {
  estado: string;
  fecha: string;
  confirmado: boolean;
  entregadaEn: string | null;
  /** Todavía no está acreditado y ya se debería cobrar. */
  porCobrar: boolean;
  /** Lo entregó Servientrega y su guía todavía no está en un informe de pagos. */
  esperaInforme: boolean;
  total: number;
  /** Lo reembolsado en Shopify: se cobró entero y después se devolvió. */
  reembolsado: number;
  /** Lo que se cobró según el reparto o el informe; null si no se sabe. */
  cobrado: number | null;
  cobros: number;
  sinCosto: boolean;
  conSalidas: boolean;
  movidoEn: string | null;
  contradice: boolean;
  observaciones: number;
}

export const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000);

export function alertasDe(d: DatosAlerta, hoy: string): Alerta[] {
  const a: Alerta[] = [];
  const entregada = d.estado === "entregada";
  const abierto = !["entregada", "devuelta", "cancelada", "no_gestionada"].includes(d.estado);
  if (entregada && d.porCobrar && d.entregadaEn && diasEntre(d.entregadaEn, hoy) > DIAS_SIN_ACREDITAR + (d.esperaInforme ? DIAS_INFORME_SERVIENTREGA : 0)) a.push("sin_acreditar");
  // Hasta 50 centavos de diferencia es redondeo.
  if (entregada && d.cobrado !== null && d.cobrado > 0 && d.total > 0 && Math.abs(d.cobrado - d.total - d.reembolsado) > 0.5) a.push("cobro_distinto");
  if (d.cobros > 1) a.push("dos_cobros");
  if (d.sinCosto) a.push("sin_costo");
  if (abierto && !d.conSalidas && !d.confirmado && diasEntre(d.fecha, hoy) > DIAS_SIN_ATENDER) a.push("sin_atender");
  if (abierto && d.movidoEn && (d.conSalidas || d.estado === "en_transito") && diasEntre(d.movidoEn, hoy) >= DIAS_SIN_MOVERSE) a.push("sin_moverse");
  if (d.contradice) a.push("contradice");
  if (d.observaciones > 0) a.push("observacion");
  return a;
}
