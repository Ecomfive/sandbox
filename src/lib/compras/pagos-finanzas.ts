// Compras › Pagos asignados (5 dic 2026, pedido de Hernán). En cada compra, junto al primer y al segundo pago, Francis elige «Quién lo paga». Lo que le toca a Finanzas de un
// país (PA María José, MX Andreina, CR Yanixia, VE, NI, HN) le sale a esa persona en una lista, separada en «Primeros pagos» y «Mercancía recibida», y lo marca pagado
// ella misma. Lógica pura, con prueba.

/** Finanzas de cada país: lo asignado a una de estas sale en Pagos asignados (9 dic 2026, pedido de Francis). */
export const FINANZAS_QUIEN_PAGA = [
  { valor: "finanzas_pa", etiqueta: "Finanzas PA (María José)", corto: "Finanzas PA" },
  { valor: "finanzas_mx", etiqueta: "Finanzas MX (Andreina)", corto: "Finanzas MX" },
  { valor: "finanzas_cr", etiqueta: "Finanzas CR (Yanixia)", corto: "Finanzas CR" },
  { valor: "finanzas_ve", etiqueta: "Finanzas VE", corto: "Finanzas VE" },
  { valor: "finanzas_ni", etiqueta: "Finanzas NI", corto: "Finanzas NI" },
  { valor: "finanzas_hn", etiqueta: "Finanzas HN", corto: "Finanzas HN" },
] as const;

/**
 * Las demás formas de cubrir un pago (no salen en Pagos asignados). Francis aclaró el 9 dic 2026 que se quedan: «Deuda de otro país» pasó a llamarse «Pago deuda de otro
 * país» y se sumó «Préstamo de otro país».
 */
export const OTRAS_QUIEN_PAGA = [
  { valor: "deuda_pais", etiqueta: "Pago deuda de otro país", corto: "Pago deuda de otro país" },
  { valor: "prestamo_pais", etiqueta: "Préstamo de otro país", corto: "Préstamo de otro país" },
  { valor: "financiamiento", etiqueta: "Financiamiento", corto: "Financiamiento" },
  { valor: "tarjeta", etiqueta: "Tarjeta", corto: "Tarjeta" },
  { valor: "otro", etiqueta: "Otro", corto: "Otro" },
] as const;

/** Todas las opciones de «Quién paga», en el orden en que se eligen. Los valores deben coincidir con la regla de la base (migración 1010). */
export const QUIEN_PAGA = [...FINANZAS_QUIEN_PAGA, ...OTRAS_QUIEN_PAGA] as const;

/**
 * Los nombres entre paréntesis («Finanzas PA (María José)») son la gente del Espacio 1: en otro espacio la opción va sin ellos.
 */
export const sinPersona = (etiqueta: string): string => etiqueta.replace(/ \([^)]*\)$/, "");
export const opcionesQuienPaga = (principal: boolean): { valor: string; etiqueta: string; corto: string }[] =>
  QUIEN_PAGA.map((q) => (principal ? { ...q } : { ...q, etiqueta: sinPersona(q.etiqueta) }));

export type QuienPaga = (typeof FINANZAS_QUIEN_PAGA)[number]["valor"];

/** Si ese pago le toca a Finanzas de algún país: sale en Pagos asignados. */
export const esPagoFinanzas = (valor: string | null | undefined): valor is QuienPaga => FINANZAS_QUIEN_PAGA.some((q) => q.valor === valor);

/** Si es cualquiera de las opciones de «Quién paga» (Finanzas, financiamiento, préstamo, tarjeta…): sale en Pagos asignados (19 dic 2026). */
export const esQuienPaga = (valor: string | null | undefined): boolean => QUIEN_PAGA.some((q) => q.valor === valor);

// Finanzas va en morado, el tono del sistema: es lo que hay que ver de un vistazo. Las demás, sin color.
export const colorQuienPaga = (valor: string): string | undefined => (esPagoFinanzas(valor) ? "#7c3aed" : undefined);
export const etiquetaQuienPaga = (valor: string | null | undefined): string => QUIEN_PAGA.find((q) => q.valor === valor)?.etiqueta ?? "Sin asignar";
export const cortoQuienPaga = (valor: string | null | undefined): string => QUIEN_PAGA.find((q) => q.valor === valor)?.corto ?? "Sin asignar";

/** Las etapas en que la mercancía ya llegó a bodega: su segundo pago es «Mercancía recibida». */
export const ETAPAS_MERCANCIA_RECIBIDA: readonly string[] = ["en_bodega", "completado"];
/** Las etapas que ya no piden ningún pago. */
const ETAPAS_SIN_PAGO: readonly string[] = ["descartado"];

export type NumeroPago = 1 | 2;

/** Lo que hace falta de una compra para su lista de pagos. */
export interface CompraParaPago {
  id: string;
  etapa: string;
  anulada: boolean;
  montoTotal: number | null;
  primerPago: number | null;
  segundoPago: number | null;
  pagadoAProveedor: number | null;
  pago1Quien: string | null;
  pago2Quien: string | null;
}

const centavos = (n: number) => Math.round(n * 100) / 100;
const positivo = (n: number | null | undefined): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;

/**
 * Cuánto es el primer pago. Casi siempre «Primer Pago» está vacío y lo pagado al proveedor es la primera mitad (con el «Segundo Pago» anotado aparte), así que:
 * el primer pago anotado; si no, el monto total menos el segundo pago; si no, lo pagado al proveedor. Sin nada de eso, null («sin monto»).
 */
export function montoPrimerPago(c: Pick<CompraParaPago, "montoTotal" | "primerPago" | "segundoPago" | "pagadoAProveedor">): number | null {
  if (positivo(c.primerPago)) return centavos(c.primerPago);
  if (positivo(c.montoTotal) && positivo(c.segundoPago) && c.montoTotal > c.segundoPago) return centavos(c.montoTotal - c.segundoPago);
  if (positivo(c.pagadoAProveedor)) return centavos(c.pagadoAProveedor);
  return null;
}

/** Cuánto es el segundo pago: el anotado; si no, el monto total menos el primer pago (si se sabe). */
export function montoSegundoPago(c: Pick<CompraParaPago, "montoTotal" | "primerPago" | "segundoPago" | "pagadoAProveedor">): number | null {
  if (positivo(c.segundoPago)) return centavos(c.segundoPago);
  const primero = montoPrimerPago(c);
  if (positivo(c.montoTotal) && primero !== null && c.montoTotal > primero) return centavos(c.montoTotal - primero);
  return null;
}

export interface PendienteFinanzas<T extends CompraParaPago> {
  compra: T;
  pago: NumeroPago;
  monto: number | null;
}

/**
 * Lo que Finanzas tiene por pagar: los pagos asignados a Finanzas (de cualquier país) que todavía no se marcaron pagados (`pagados`, claves «compraId:1» / «compraId:2»).
 * Primeros pagos: el primer pago asignado, en cualquier etapa con pago. Mercancía recibida: el segundo pago asignado, solo cuando la compra ya está en bodega
 * (antes no se paga). Una compra anulada o descartada no pide nada.
 */
export function pendientesDeFinanzas<T extends CompraParaPago>(compras: readonly T[], pagados: ReadonlySet<string>): { primeros: PendienteFinanzas<T>[]; recibida: PendienteFinanzas<T>[] } {
  return pendientesDePagos(compras, pagados, esPagoFinanzas);
}

/**
 * Lo mismo que `pendientesDeFinanzas` con cualquier criterio de «Quién paga». Pagos asignados (19 dic 2026, pedido de Hernán) usa `esQuienPaga`: muestra
 * también lo que cubre un financiamiento, un préstamo, una tarjeta… para verlo y filtrarlo (eso no lo marca Finanzas).
 */
export function pendientesDePagos<T extends CompraParaPago>(
  compras: readonly T[],
  pagados: ReadonlySet<string>,
  cuenta: (quien: string | null | undefined) => boolean,
): { primeros: PendienteFinanzas<T>[]; recibida: PendienteFinanzas<T>[] } {
  const vivas = compras.filter((c) => !c.anulada && !ETAPAS_SIN_PAGO.includes(c.etapa));
  return {
    primeros: vivas.filter((c) => cuenta(c.pago1Quien) && !pagados.has(clavePago(c.id, 1))).map((c) => ({ compra: c, pago: 1 as const, monto: montoPrimerPago(c) })),
    recibida: vivas
      .filter((c) => cuenta(c.pago2Quien) && ETAPAS_MERCANCIA_RECIBIDA.includes(c.etapa) && !pagados.has(clavePago(c.id, 2)))
      .map((c) => ({ compra: c, pago: 2 as const, monto: montoSegundoPago(c) })),
  };
}

export const clavePago = (compraId: string, pago: NumeroPago) => `${compraId}:${pago}`;

/** Suma de lo que tiene monto y cuántos no lo tienen. */
export function totalDePagos(filas: readonly { monto: number | null }[]): { total: number; sinMonto: number } {
  return {
    total: centavos(filas.reduce((s, f) => s + (f.monto ?? 0), 0)),
    sinMonto: filas.filter((f) => f.monto === null).length,
  };
}

/** Lo que llega para marcar pagado: compra y número de pago válidos, el día (no futuro) y cada monto mayor que cero. Devuelve el error en palabras o lo limpio. */
export function revisarMarcarPagados(
  pagos: unknown,
  dia: unknown,
  hoy: string,
): { error: string } | { dia: string; pagos: { compraId: string; pago: NumeroPago; monto: number }[] } {
  if (!Array.isArray(pagos) || pagos.length === 0) return { error: "Elige al menos un pago." };
  if (pagos.length > 300) return { error: "Son demasiados pagos a la vez." };
  const d = String(dia ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`))) return { error: "Elige el día del pago." };
  if (d > hoy) return { error: "El día del pago no puede ser futuro." };
  const limpios: { compraId: string; pago: NumeroPago; monto: number }[] = [];
  for (const p of pagos as { compraId?: unknown; pago?: unknown; monto?: unknown }[]) {
    const compraId = String(p?.compraId ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(compraId)) return { error: "Hay un pago que no es válido." };
    if (p.pago !== 1 && p.pago !== 2) return { error: "Hay un pago que no es válido." };
    const monto = Number(p.monto);
    if (!Number.isFinite(monto) || monto <= 0 || monto > 100_000_000) return { error: "Hay un pago sin monto: anótalo en la compra antes de marcarlo." };
    limpios.push({ compraId, pago: p.pago, monto: centavos(monto) });
  }
  return { dia: d, pagos: limpios };
}
