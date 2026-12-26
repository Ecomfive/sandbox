// Portal AF4 360° › Panel financiero › Diagnóstico del mes (25 dic 2026). Lógica pura; prueba en `diagnostico.test.ts`.
//
// Recorre el Estado de resultados de arriba abajo y señala el PRIMER punto que falla, con una sola acción. Cada peso sobre las
// ventas se compara con lo habitual de la propia empresa (la mediana de los meses anteriores), no con promedios de la industria:
// las tiendas venden contra entrega y sus costos no se parecen a los de un vendedor de Amazon.
//  1. ¿Se puede confiar en el costo? Si el costo de ventas saltó más de 5 puntos contra el mes anterior, primero se revisan los libros.
//  2. Mercancía · 3. Envío · 4. Publicidad · 5. Gastos fijos: falla el que pasa lo habitual en 2 puntos o más.

import type { Eerr, PorMes, Seccion } from "./eerr";
import { rubroCostoVentas } from "./rentabilidad";

/** Un salto del costo de ventas mayor que esto (en puntos) de un mes a otro casi siempre es un problema de libros, no de margen. */
export const SALTO_COSTO_PUNTOS = 5;
/** Cuánto tiene que pasar un peso de lo habitual (en puntos sobre las ventas) para señalarlo. */
export const PUNTOS_SOBRE_LO_HABITUAL = 2;
/** Con cuántos meses anteriores se calcula lo habitual, y cuántos hacen falta como mínimo. */
export const MESES_HABITUAL = 6;
export const MIN_MESES_HABITUAL = 3;

/** Los puntos que cambió el costo de ventas sobre ingresos entre dos meses (con signo); null si alguno no se puede medir. */
export function saltoCosto(actual: { ingresos: number; costo: number }, anterior: { ingresos: number; costo: number } | null | undefined): number | null {
  if (!anterior || actual.ingresos <= 0 || anterior.ingresos <= 0 || actual.costo <= 0 || anterior.costo <= 0) return null;
  return 100 * (actual.costo / actual.ingresos - anterior.costo / anterior.ingresos);
}

export type ClavePaso = "confianza" | "mercancia" | "envio" | "publicidad" | "fijos";
export type EstadoPaso = "bien" | "falla" | "sin_historia";

export interface Paso {
  clave: ClavePaso;
  etiqueta: string;
  /** % sobre las ventas del mes. En «confianza», el costo de ventas del mes. */
  actual: number | null;
  /** % de comparación: lo habitual o, en «confianza», el mes anterior. */
  referencia: number | null;
  /** actual − referencia, en puntos. */
  puntos: number | null;
  /** Lo que valen esos puntos en el mes, en la moneda del EERR (solo si está por encima). */
  monto: number;
  estado: EstadoPaso;
}

export interface Diagnostico {
  mes: string;
  mesAnterior: string | null;
  pasos: Paso[];
  /** El primer paso que falla; null si todo está en lo habitual. */
  primero: Paso | null;
  margenEbitda: number;
  mesesHabitual: number;
}

const mediana = (xs: number[]) => {
  const o = [...xs].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
};

/** Diagnóstico del mes pedido con los meses anteriores del mismo EERR; null si el mes no tiene ingresos. */
export function diagnosticar(eerr: Eerr, conDatos: Set<string>, mes: string): Diagnostico | null {
  const ingresos = eerr.ingresosNetos[mes] ?? 0;
  if (ingresos <= 0) return null;
  const previos = eerr.meses.filter((m) => m < mes && conDatos.has(m) && (eerr.ingresosNetos[m] ?? 0) > 0);
  const habituales = previos.slice(-MESES_HABITUAL);
  const seccion = (s: Seccion) => eerr.secciones.find((x) => x.seccion === s);
  const gasto = (s: Seccion): PorMes => Object.fromEntries(eerr.meses.map((m) => [m, 0 - (seccion(s)?.efecto[m] ?? 0)]));
  const costo = gasto("costo_ventas");
  const envio: PorMes = Object.fromEntries(eerr.meses.map((m) => [m, 0]));
  for (const t of seccion("costo_ventas")?.tipos ?? []) {
    if (rubroCostoVentas(t.tipo) === "envio") for (const m of eerr.meses) envio[m] -= (t.meses[m] ?? 0) * t.signo;
  }
  const mercancia: PorMes = Object.fromEntries(eerr.meses.map((m) => [m, costo[m] - envio[m]]));
  const peso = (o: PorMes, m: string) => (100 * (o[m] ?? 0)) / eerr.ingresosNetos[m];

  const mesAnterior = previos.at(-1) ?? null;
  const salto = mesAnterior ? saltoCosto({ ingresos, costo: costo[mes] }, { ingresos: eerr.ingresosNetos[mesAnterior], costo: costo[mesAnterior] }) : null;
  const confianza: Paso = {
    clave: "confianza",
    etiqueta: "Costo de ventas estable",
    actual: peso(costo, mes),
    referencia: mesAnterior ? peso(costo, mesAnterior) : null,
    puntos: salto,
    monto: 0,
    // Un mes sin costo cargado no es confiable aunque no haya con qué comparar.
    estado: costo[mes] <= 0 || (salto !== null && Math.abs(salto) > SALTO_COSTO_PUNTOS) ? "falla" : salto === null ? "sin_historia" : "bien",
  };

  const contraLoHabitual = (clave: ClavePaso, etiqueta: string, valores: PorMes): Paso => {
    const actual = peso(valores, mes);
    if (habituales.length < MIN_MESES_HABITUAL) return { clave, etiqueta, actual, referencia: null, puntos: null, monto: 0, estado: "sin_historia" };
    const referencia = mediana(habituales.map((m) => peso(valores, m)));
    const puntos = actual - referencia;
    return {
      clave,
      etiqueta,
      actual,
      referencia,
      puntos,
      monto: Math.max(0, Math.round(puntos * ingresos) / 100),
      estado: puntos >= PUNTOS_SOBRE_LO_HABITUAL ? "falla" : "bien",
    };
  };

  const pasos = [
    confianza,
    contraLoHabitual("mercancia", "Mercancía y otros costos", mercancia),
    contraLoHabitual("envio", "Envío", envio),
    contraLoHabitual("publicidad", "Publicidad", gasto("marketing")),
    contraLoHabitual("fijos", "Administración y operación", gasto("administracion")),
  ];
  return {
    mes,
    mesAnterior,
    pasos,
    primero: pasos.find((p) => p.estado === "falla") ?? null,
    margenEbitda: (100 * (eerr.ebitda[mes] ?? 0)) / ingresos,
    mesesHabitual: habituales.length,
  };
}

/** La única acción que se propone y el módulo donde se resuelve. */
export const ACCION_PASO: Record<ClavePaso, { texto: string; modulo: string; href: (mes: string) => string; enlace: string }> = {
  confianza: { texto: "Revisa los libros antes de leer el margen: el costo de ventas del mes no es comparable", modulo: "cierre-mes", href: (m) => `/cierre-mes/${m.slice(0, 7)}`, enlace: "Abrir el cierre" },
  mercancia: { texto: "Revisa el costo y el precio de los productos que más pesan", modulo: "rentabilidad", href: () => "/rentabilidad/productos", enlace: "Ver productos" },
  envio: { texto: "Revisa las zonas y los repartidores con más devoluciones", modulo: "rentabilidad", href: () => "/rentabilidad/zonas", enlace: "Ver zonas" },
  publicidad: { texto: "Baja la publicidad de las campañas que no dejan margen", modulo: "rentabilidad", href: () => "/rentabilidad/marketing", enlace: "Ver marketing" },
  fijos: { texto: "Revisa los gastos fijos que subieron contra las ventas", modulo: "estado-resultados", href: () => "/estado-resultados", enlace: "Ver gastos" },
};
