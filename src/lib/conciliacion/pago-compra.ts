// Conciliación bancaria › pagos de compras (10 dic 2026, idea de María José): un débito del banco conciliado con un pago de
// Compras › Pagos asignados se desglosa en el libro: el total del banco (informativo), una línea por orden y otra por la diferencia de cambio.
// Lo mismo con un pago por lote de Financiamientos (PAG-0002): cada orden sale como devolución al financista.
// Lógica pura, con prueba. Lo que toca la base está en `conciliacion-bancaria/actions.ts`.

/** Prefijo de la clave de los movimientos que nacen de un pago de compras: `conc-pago:<pago>:<marca | dif>`. */
export const PREFIJO_PAGO_COMPRA = "conc-pago:";
export const clavePagoCompra = (pagoId: string, parte: string) => `${PREFIJO_PAGO_COMPRA}${pagoId}:${parte}`;

/** De dónde sale el pago: Compras › Pagos asignados (pago directo al proveedor) o Financiamientos (devolución al financista). */
export type OrigenPago = "compra" | "financiamiento";
export type ParteDesglose = "total" | "orden" | "en_contra" | "a_favor";

/**
 * Cómo sale clasificada cada línea del desglose (10 dic 2026, definido por María José). De cada tipo se acepta el nombre
 * nuevo y el de antes, para que funcione antes y después de renombrarlos (migración 1012).
 */
export const TIPOS_DESGLOSE = {
  total: ["Movimiento Bancario"],
  compra: ["Importación - Pago directo al proveedor", "Importación - Compra de mercancia"],
  financiamiento: ["Importación - Devolución al financista", "Importación - Compra de mercancia PAGO PRESTAMO"],
  en_contra: ["Diferencia de Cambio"],
  a_favor: ["Diferencia de cambio a favor en pago de compras"],
} as const;
export type ClaveTipoDesglose = keyof typeof TIPOS_DESGLOSE;

/** La unidad de cada línea: el total del banco es informativo; lo demás es de ECOMFIVE. */
export const UNIDAD_DESGLOSE = { total: "INFORMACIÓN", resto: "ECOMFIVE" } as const;

/** Una orden cubierta por el pago: la marca de Pagos asignados con los datos de su compra. */
export interface OrdenDelPago {
  /** El id de la marca (`compras_pagos_finanzas.id`). */
  id: string;
  /** 1 = primer pago, 2 = segundo pago. */
  pago: number;
  monto: number;
  /** «ECOM01-0300». */
  codigo: string | null;
  /** «OC-1234». */
  orden: string;
  proveedor: string | null;
  producto: string | null;
}

export interface LineaDesglose {
  clave: string;
  descripcion: string;
  /** Siempre positivo: el sentido lo da el tipo. */
  monto: number;
  parte: ParteDesglose;
  tipo: ClaveTipoDesglose;
  unidad: string;
  enEerr: boolean;
  enFlujo: boolean;
}

const centavos = (v: number) => Math.round(v * 100);

/** «Pago a proveedor · ECOM01-0300 · OC-1234 · Shen Zhen · primer pago · Crema Nida» o «Devolución al financista · PAG-0002 · ECOM01-0300». */
export function descripcionDeOrden(o: OrdenDelPago, origen: OrigenPago = "compra"): string {
  const partes =
    origen === "financiamiento"
      ? ["Devolución al financista", o.orden, o.codigo, o.proveedor, o.producto]
      : ["Pago a proveedor", o.codigo, o.orden, o.proveedor, o.pago === 1 ? "primer pago" : "segundo pago", o.producto];
  return partes
    .filter((x): x is string => !!x && !!x.trim())
    .join(" · ")
    .slice(0, 500);
}

/**
 * El desglose de un débito del banco (`montoBanco`, en positivo) que paga esas órdenes:
 *  - el total del banco, informativo (INFORMACIÓN · Movimiento Bancario · fuera del EERR y del flujo);
 *  - una línea por orden (ECOMFIVE · pago directo al proveedor o devolución al financista · fuera del EERR, en el flujo);
 *  - si el banco no coincide con la suma, la diferencia de cambio (ECOMFIVE · en el EERR y en el flujo): «en contra» si el
 *    banco cobró de más y «a favor» si cobró de menos.
 * La suma con signo de las órdenes y la diferencia es exactamente lo del banco (el total no suma: es informativo).
 */
export function desglosePago(pagoId: string, montoBanco: number, ordenes: OrdenDelPago[], origen: OrigenPago = "compra", referencia: string | null = null): LineaDesglose[] {
  const deOrdenes: LineaDesglose[] = ordenes
    .filter((o) => o.monto > 0)
    .map((o) => ({
      clave: clavePagoCompra(pagoId, o.id),
      descripcion: descripcionDeOrden(o, origen),
      monto: centavos(o.monto) / 100,
      parte: "orden" as const,
      tipo: origen,
      unidad: UNIDAD_DESGLOSE.resto,
      enEerr: false,
      enFlujo: true,
    }));
  if (!deOrdenes.length) return [];
  const codigos = ordenes.map((o) => o.codigo ?? o.orden).join(", ");
  const lineas: LineaDesglose[] = [
    {
      clave: clavePagoCompra(pagoId, "total"),
      descripcion: [origen === "financiamiento" ? "Transferencia al financista" : "Transferencia a proveedor", referencia, `${deOrdenes.length} ${deOrdenes.length === 1 ? "orden" : "órdenes"}`, codigos]
        .filter((x): x is string => !!x && !!x.trim())
        .join(" · ")
        .slice(0, 500),
      monto: centavos(Math.abs(montoBanco)) / 100,
      parte: "total",
      tipo: "total",
      unidad: UNIDAD_DESGLOSE.total,
      enEerr: false,
      enFlujo: false,
    },
    ...deOrdenes,
  ];
  const diferencia = centavos(Math.abs(montoBanco)) - deOrdenes.reduce((a, l) => a + centavos(l.monto), 0);
  if (diferencia !== 0) {
    const parte = diferencia > 0 ? ("en_contra" as const) : ("a_favor" as const);
    lineas.push({
      clave: clavePagoCompra(pagoId, "dif"),
      descripcion: `Diferencia de cambio · pago de ${codigos}`.slice(0, 500),
      monto: Math.abs(diferencia) / 100,
      parte,
      tipo: parte,
      unidad: UNIDAD_DESGLOSE.resto,
      enEerr: true,
      enFlujo: true,
    });
  }
  return lineas;
}

/** De las claves de movimientos del libro, los pagos de compras que ya se desglosaron. */
export function pagosDeClaves(claves: (string | null)[]): Set<string> {
  const salida = new Set<string>();
  for (const c of claves) if (c?.startsWith(PREFIJO_PAGO_COMPRA)) salida.add(c.slice(PREFIJO_PAGO_COMPRA.length).split(":")[0]);
  return salida;
}
