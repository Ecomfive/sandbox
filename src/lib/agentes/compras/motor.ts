// Agente de Compras (19 dic 2026): las cuentas. Lógica pura, sin base ni red, con prueba (`motor.test.ts`).
//
// La IA NO hace estas cuentas: el código las hace (se pueden auditar) y la IA solo explica lo que sale. Dos pasos:
//   1. `estimarDemanda`: cuántas unidades netas por día se venden de verdad (no el promedio ciego de 30 días).
//   2. `evaluarCobertura`: con esa venta, el stock y lo que ya viene, ¿alcanza hasta que llegue una compra nueva?

export type Tendencia = "sube" | "estable" | "baja";
export type Confianza = "alta" | "media" | "baja";

export interface Demanda {
  /** Unidades netas por día que se estima que se venderán (nunca negativo). */
  porDia: number;
  tendencia: Tendencia;
  confianza: Confianza;
  /** El producto está sin stock y lleva días sin vender: lo que vende es lo que vendía antes de agotarse, no los ceros de ahora. */
  agotado: boolean;
  /** Días desde la última venta (null si no hay ventas en la ventana). */
  diasSinVender: number | null;
  netas7: number;
  netas14: number;
  netas30: number;
}

/** Los días de la ventana con la que se estima (los últimos 30). */
export const VENTANA_DIAS = 30;

const suma = (v: number[]) => v.reduce((t, x) => t + x, 0);

/**
 * La venta por día esperada. `netas` son las unidades netas (pedidas − canceladas − rechazadas − devueltas) de cada día, de la más
 * vieja a la de hoy; se usan los últimos 30 días.
 *
 *  - Normal: pesa más lo reciente (50 % la última semana, 30 % las dos últimas, 20 % el mes). Un producto que despega o se frena se nota
 *    en días, no en un mes.
 *  - Con muy pocas ventas (menos de 6 en 30 días) el ruido manda: se usa el promedio de 30 días y la confianza es baja.
 *  - Agotado (sin stock): los ceros de ahora no son «no se vende», son «no hay». Se estima con los 14 días anteriores a su última venta.
 */
export function estimarDemanda(netas: number[], stock: number): Demanda {
  const v = netas.slice(-VENTANA_DIAS);
  const n = v.length;
  const netas7 = suma(v.slice(-7));
  const netas14 = suma(v.slice(-14));
  const netas30 = suma(v);
  let ultima = -1;
  for (let i = n - 1; i >= 0; i--) {
    if (v[i] > 0) {
      ultima = i;
      break;
    }
  }
  const diasSinVender = ultima < 0 ? null : n - 1 - ultima;
  const base = { netas7, netas14, netas30, diasSinVender };

  if (stock <= 0 && ultima >= 0 && diasSinVender! >= 2) {
    const antes = v.slice(Math.max(0, ultima - 13), ultima + 1);
    const porDia = Math.max(0, suma(antes) / antes.length);
    return { ...base, porDia, tendencia: "estable", confianza: suma(antes) >= 10 ? "media" : "baja", agotado: true };
  }
  const d7 = netas7 / Math.min(7, Math.max(n, 1));
  const d14 = netas14 / Math.min(14, Math.max(n, 1));
  const d30 = netas30 / Math.max(n, 1);
  const pocas = netas30 < 6;
  const porDia = Math.max(0, pocas ? d30 : 0.5 * d7 + 0.3 * d14 + 0.2 * d30);
  const razon = d30 > 0 ? d7 / d30 : 1;
  return {
    ...base,
    porDia,
    tendencia: !pocas && razon >= 1.3 ? "sube" : !pocas && razon <= 0.7 ? "baja" : "estable",
    confianza: pocas ? "baja" : netas30 >= 30 ? "alta" : "media",
    agotado: false,
  };
}

export type Nivel = "urgente" | "pedir" | "vigilar" | "ok";

export const ORDEN_NIVEL: Record<Nivel, number> = { urgente: 0, pedir: 1, vigilar: 2, ok: 3 };

/** Lo que viene de una compra ya comprometida (en producción o más adelante). `etaDias` son los días que faltan, si se sabe. */
export interface Llegada {
  unidades: number;
  etaDias: number | null;
}

export interface EntradaCobertura {
  porDia: number;
  stock: number;
  /** Solo compras ya comprometidas: una cotización no es mercancía en camino. */
  enCamino: Llegada[];
  /** Cuánto tarda en llegar una compra nueva (de pedirla a tenerla). */
  plazoDias: number;
  /** Días de colchón sobre el plazo. */
  margenDias: number;
  /** Para cuántos días de venta se quiere dejar el stock una vez que llegue lo nuevo. */
  coberturaDias: number;
}

export interface Cobertura {
  nivel: Nivel;
  /** Para cuántos días alcanza el stock de hoy. */
  diasStock: number | null;
  /** Para cuántos días alcanza el stock más todo lo que viene. */
  diasConLoQueViene: number | null;
  /** Días que se quedará sin stock antes de que llegue lo que viene (solo si se sabe cuándo llega). */
  huecoDias: number;
  /** Unidades que se sugiere pedir ya. */
  sugerido: number;
  /** Una frase, para quien lee el aviso. */
  motivo: string;
}

const redondear = (x: number) => Math.round(x);

/**
 * ¿Alcanza hasta que llegue una compra nueva? Si se pide hoy, llega en `plazoDias`; con el margen de seguridad hay que tener
 * `plazo + margen` días de venta cubiertos.
 *
 *  - urgente: ni con lo que viene alcanza hasta que llegue una compra nueva (habrá días sin stock aunque se pida hoy).
 *  - pedir: alcanza hasta entonces pero sin el margen de seguridad: hay que pedir ya.
 *  - vigilar: alcanza, pero a menos de 15 días de estar en «pedir».
 */
export function evaluarCobertura(e: EntradaCobertura): Cobertura {
  const viene = e.enCamino.reduce((t, l) => t + Math.max(0, l.unidades), 0);
  const stock = Math.max(0, e.stock);
  if (!(e.porDia > 0)) {
    return { nivel: "ok", diasStock: null, diasConLoQueViene: null, huecoDias: 0, sugerido: 0, motivo: "No tiene ventas que cubrir." };
  }
  const diasStock = stock / e.porDia;
  const diasTotal = (stock + viene) / e.porDia;
  const necesidad = e.plazoDias + e.margenDias;

  // El hueco: lo más pronto que llega algo (si se sabe cuándo) contra los días que dura el stock de hoy.
  const etas = e.enCamino.filter((l) => l.unidades > 0 && l.etaDias !== null).map((l) => l.etaDias as number);
  const primeraLlegada = etas.length ? Math.min(...etas) : null;
  const huecoDias = primeraLlegada !== null && diasStock < primeraLlegada ? Math.ceil(primeraLlegada - diasStock) : 0;

  const sugerido = Math.max(0, Math.ceil(e.porDia * (necesidad + e.coberturaDias) - stock - viene));

  let nivel: Nivel = "ok";
  let motivo = "Alcanza con holgura.";
  if (diasTotal <= e.plazoDias) {
    nivel = "urgente";
    const falta = Math.max(1, redondear(e.plazoDias - diasTotal));
    motivo = viene > 0 ? `Ni con lo que ya viene alcanza hasta que llegue una compra nueva: faltarán ~${falta} días de stock aunque se pida hoy.` : `Se agota antes de que llegue una compra nueva: faltarán ~${falta} días de stock aunque se pida hoy.`;
  } else if (diasTotal <= necesidad) {
    nivel = "pedir";
    motivo = `Alcanza para ${redondear(diasTotal)} días y una compra nueva tarda ~${e.plazoDias} (con ${e.margenDias} de margen): hay que pedir ya.`;
  } else if (huecoDias >= 7) {
    nivel = "pedir";
    motivo = `Se agota ${huecoDias} días antes de que llegue lo que viene: conviene adelantar esa compra o pedir más.`;
  } else if (diasTotal <= necesidad + 15 || huecoDias >= 1) {
    nivel = "vigilar";
    motivo = huecoDias >= 1 ? `Se agota ~${huecoDias} días antes de que llegue lo que viene.` : `Alcanza para ${redondear(diasTotal)} días: a ${redondear(diasTotal - necesidad)} días de tener que pedir.`;
  }
  return { nivel, diasStock, diasConLoQueViene: diasTotal, huecoDias, sugerido: nivel === "ok" ? 0 : sugerido, motivo };
}

/** La mediana de una lista de números (null si está vacía). */
export function mediana(v: number[]): number | null {
  if (!v.length) return null;
  const o = [...v].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
}

export interface PlazoEstimado {
  dias: number;
  /** De dónde sale: las compras de ese producto, las del país o el valor por defecto. */
  origen: "producto" | "pais" | "defecto";
  muestras: number;
}

/** Cuánto tarda una compra nueva de un producto: lo que tardaron las suyas (2 o más); si no, la mediana del país (3 o más); si no, el valor por defecto. */
export function estimarPlazo(deProducto: number[], delPais: number[], defecto: number): PlazoEstimado {
  if (deProducto.length >= 2) return { dias: Math.round(mediana(deProducto)!), origen: "producto", muestras: deProducto.length };
  if (delPais.length >= 3) return { dias: Math.round(mediana(delPais)!), origen: "pais", muestras: delPais.length };
  return { dias: defecto, origen: "defecto", muestras: 0 };
}

/** Un plazo razonable: una compra que «tardó» menos de 5 o más de 240 días es un dato mal cargado, no un tiempo de llegada. */
export const plazoPlausible = (dias: number) => Number.isFinite(dias) && dias >= 5 && dias <= 240;

/** Cómo cambia un aviso de una corrida a otra: lo nuevo y lo que empeoró se avisa; lo que sigue igual, no. */
export function cambioDeAviso(anterior: Nivel | null | undefined, nuevo: Nivel): "nuevo" | "subio" | "sigue" | "bajo" {
  if (!anterior || anterior === "ok") return "nuevo";
  if (ORDEN_NIVEL[nuevo] < ORDEN_NIVEL[anterior]) return "subio";
  if (ORDEN_NIVEL[nuevo] > ORDEN_NIVEL[anterior]) return "bajo";
  return "sigue";
}
