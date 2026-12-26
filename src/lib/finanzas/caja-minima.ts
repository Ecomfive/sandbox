// Portal AF4 360° › Caja mínima calculada y freno de utilidades (25 dic 2026). Lógica pura; prueba en `caja-minima.test.ts`.
//
//  · Caja mínima = (2 meses de gastos fijos + un pago de mercancía) × (1 + colchón). Los fijos son los gastos recurrentes del
//    libro, la nómina y las cuotas de deuda; el pago de mercancía es el de la semana más cargada de los próximos 30 días (lo que
//    pediría la compra siguiente). Manda la caja mínima escrita a mano; sin ella, la calculada.
//  · Freno: lo que se puede repartir hoy sin que la caja, en los próximos 30 días y sin contar retiros de socios, baje de la caja
//    mínima más el impuesto por apartar. Las compras de esos días ya están restadas en la proyección. Solo avisa, no bloquea.

import { DIAS_FRENO, indiceSemana, sumarDias, type Linea, type Proyeccion } from "./proyeccion-caja";
import type { EstimadoRenta } from "./inventario-contable";

const r2 = (v: number) => Math.round(v * 100) / 100;
const suma = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export const MESES_FIJOS = 2;
export const COLCHON_PREDETERMINADO = 0.2;
/** Semanas que tiene un mes en promedio. */
const SEMANAS_MES = 52 / 12;

/** El colchón guardado (0 a 1); lo inválido, el predeterminado. */
export function leerColchon(v: unknown): number {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 1 ? n : COLCHON_PREDETERMINADO;
}

/** Las semanas (índices) que tocan los próximos 30 días: de la primera a la que contiene ese día. */
export function semanasDelFreno(semanas: string[], hoy: string): number {
  const ultima = indiceSemana(semanas, sumarDias(hoy, DIAS_FRENO), hoy);
  return Math.min((ultima ?? semanas.length - 1) + 1, semanas.length);
}

export interface CajaMinimaCalculada {
  fijosMes: number;
  pagoMercancia: number;
  colchon: number;
  monto: number;
}

/** null si no hay gastos fijos con qué calcularla (el libro todavía sin movimientos). */
export function calcularCajaMinima(p: { recurrentes: { monto: number }[]; lineas: Linea[]; semanas: string[]; hoy: string; colchon: number }): CajaMinimaCalculada | null {
  const n = p.semanas.length;
  if (!n) return null;
  const porMes = (concepto: Linea["concepto"]) => (suma(p.lineas.filter((l) => l.concepto === concepto).flatMap((l) => l.valores)) / n) * SEMANAS_MES;
  const fijosMes = r2(suma(p.recurrentes.map((g) => g.monto)) + porMes("nomina") + porMes("deuda"));
  if (fijosMes <= 0) return null;
  const mercancia = p.lineas.filter((l) => l.concepto === "compras" || l.concepto === "mercancia");
  const pagoMercancia = r2(Math.max(0, ...Array.from({ length: semanasDelFreno(p.semanas, p.hoy) }, (_, i) => suma(mercancia.map((l) => l.valores[i] ?? 0)))));
  return { fijosMes, pagoMercancia, colchon: p.colchon, monto: r2((fijosMes * MESES_FIJOS + pagoMercancia) * (1 + p.colchon)) };
}

/** `fin_config`: la última caja mínima calculada, para quien no arma la proyección (alertas, planificación). */
export const CLAVE_CAJA_CALCULADA = "caja_minima_calculada";

const numero = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN);

/** La caja mínima que rige según `fin_config`: la escrita a mano o la última calculada; 0 sin ninguna. */
export function cajaMinimaVigente(filas: { clave: string; valor: unknown }[]): number {
  const manual = numero(filas.find((f) => f.clave === "caja_minima")?.valor);
  if (Number.isFinite(manual) && manual > 0) return manual;
  const calculada = numero((filas.find((f) => f.clave === CLAVE_CAJA_CALCULADA)?.valor as { monto?: unknown } | null | undefined)?.monto);
  return Number.isFinite(calculada) ? Math.max(0, calculada) : 0;
}

// ---------------------------------------------------------------------------------------------
// Impuesto por apartar
// ---------------------------------------------------------------------------------------------

/** Lo que ya se generó de renta en los meses corridos del año (el estimado anual en proporción) menos lo registrado en el libro. */
export function rentaPorApartar(r: EstimadoRenta | null, meses: number, registrado: number): number {
  if (!r || meses < 1) return 0;
  return r2(Math.max(0, (r.estimado * Math.min(12, meses)) / 12 - Math.max(0, registrado)));
}

/** Los años que hay que mirar: el actual (con meses corridos) y, hasta marzo, también el anterior, que todavía no se ha declarado. */
export function aniosDeRenta(hoy: string): { anio: number; meses: number }[] {
  const anio = Number(hoy.slice(0, 4));
  const mes = Number(hoy.slice(5, 7));
  return [...(mes <= 3 ? [{ anio: anio - 1, meses: 12 }] : []), ...(mes > 1 ? [{ anio, meses: mes - 1 }] : [])];
}

// ---------------------------------------------------------------------------------------------
// Freno
// ---------------------------------------------------------------------------------------------

export type LimiteFreno = "caja" | "saldo";

export interface Freno {
  /** Lo que se puede repartir hoy; 0 si nada. */
  repartible: number;
  /** Cuánto le falta a la caja para poder empezar a repartir; 0 si alcanza. */
  falta: number;
  /** Lo que pone el tope: la caja o lo que los socios tienen a favor. */
  limite: LimiteFreno;
  /** La caja más baja entre hoy y los próximos 30 días, y su semana (null = hoy). */
  cajaMasBaja: number;
  semanaMasBaja: number | null;
  /** Compras y reposición de esos días (ya restadas de la caja más baja). */
  mercancia: number;
}

/** `proyeccion` va sin dividendos. `saldoSocios` es lo que los socios tienen a favor. */
export function calcularFreno(p: { proyeccion: Proyeccion; hoy: string; cajaMinima: number; impuesto: number; saldoSocios: number }): Freno {
  const n = semanasDelFreno(p.proyeccion.semanas, p.hoy);
  let cajaMasBaja = p.proyeccion.cajaInicial;
  let semanaMasBaja: number | null = null;
  p.proyeccion.cajaFinal.slice(0, n).forEach((v, i) => {
    if (v < cajaMasBaja) {
      cajaMasBaja = v;
      semanaMasBaja = i;
    }
  });
  const libre = r2(cajaMasBaja - p.cajaMinima - p.impuesto);
  const saldo = Math.max(0, r2(p.saldoSocios));
  const mercancia = r2(suma(p.proyeccion.salidas.filter((f) => f.concepto === "compras" || f.concepto === "mercancia").flatMap((f) => f.valores.slice(0, n))));
  return {
    repartible: Math.max(0, Math.min(libre, saldo)),
    falta: r2(Math.max(0, -libre)),
    limite: libre > saldo ? "saldo" : "caja",
    cajaMasBaja: r2(cajaMasBaja),
    semanaMasBaja,
    mercancia,
  };
}

/** Lo que suman los socios con saldo a favor en un mes (un socio que retiró de más no achica lo de los demás). */
export function saldoAFavor(socios: { saldo: Record<string, number> }[], mes: string | undefined): number {
  return mes ? r2(suma(socios.map((s) => Math.max(0, s.saldo[mes] ?? 0)))) : 0;
}
