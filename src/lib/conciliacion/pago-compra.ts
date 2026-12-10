// Conciliación bancaria › pagos de compras (10 dic 2026, idea de María José): un débito del banco conciliado con un pago de
// Compras › Pagos asignados se desglosa en el libro en una línea por orden y otra por la diferencia (cambio o comisión).
// Lógica pura, con prueba. Lo que toca la base está en `conciliacion-bancaria/actions.ts`.

/** Prefijo de la clave de los movimientos que nacen de un pago de compras: `conc-pago:<pago>:<marca | dif>`. */
export const PREFIJO_PAGO_COMPRA = "conc-pago:";
export const clavePagoCompra = (pagoId: string, parte: string) => `${PREFIJO_PAGO_COMPRA}${pagoId}:${parte}`;

export const TIPO_DIFERENCIA_COMPRA = {
  en_contra: "Diferencia de cambio o comisión en pago de compras",
  a_favor: "Diferencia de cambio a favor en pago de compras",
} as const;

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
  /** Siempre positivo: el sentido lo da `tipo`. */
  monto: number;
  /** null = una orden (queda por clasificar salvo que una regla la reconozca). */
  tipo: keyof typeof TIPO_DIFERENCIA_COMPRA | null;
}

const centavos = (v: number) => Math.round(v * 100);

/** «Pago a proveedor · ECOM01-0300 · OC-1234 · Shen Zhen · primer pago · Crema Nida». */
export function descripcionDeOrden(o: OrdenDelPago): string {
  return ["Pago a proveedor", o.codigo, o.orden, o.proveedor, o.pago === 1 ? "primer pago" : "segundo pago", o.producto]
    .filter((x): x is string => !!x && !!x.trim())
    .join(" · ")
    .slice(0, 500);
}

/**
 * El desglose de un débito del banco (`montoBanco`, en positivo) que paga esas órdenes: una línea por orden y, si el banco
 * no coincide con la suma, una de diferencia: «en contra» si el banco cobró de más (comisión o cambio) y «a favor» si
 * cobró de menos. La suma con signo de las líneas es exactamente lo del banco.
 */
export function desglosePago(pagoId: string, montoBanco: number, ordenes: OrdenDelPago[]): LineaDesglose[] {
  const lineas: LineaDesglose[] = ordenes
    .filter((o) => o.monto > 0)
    .map((o) => ({ clave: clavePagoCompra(pagoId, o.id), descripcion: descripcionDeOrden(o), monto: centavos(o.monto) / 100, tipo: null }));
  const diferencia = centavos(Math.abs(montoBanco)) - lineas.reduce((a, l) => a + centavos(l.monto), 0);
  if (lineas.length && diferencia !== 0) {
    const codigos = ordenes.map((o) => o.codigo ?? o.orden).join(", ");
    lineas.push({
      clave: clavePagoCompra(pagoId, "dif"),
      descripcion: `Diferencia de cambio o comisión · pago de ${codigos}`.slice(0, 500),
      monto: Math.abs(diferencia) / 100,
      tipo: diferencia > 0 ? "en_contra" : "a_favor",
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
