// Financiamientos › pago al proveedor (migración 1064, pedido de Francis el 21 dic 2026): el pago que el financista le hizo
// al proveedor, con su comprobante y las órdenes (financiamientos) que cubrió esa misma transferencia. Lógica pura.

/** Código del pago al proveedor: «PROV-0007». */
export const codigoPagoProveedor = (numero: number | null | undefined) => (numero ? `PROV-${String(numero).padStart(4, "0")}` : "PROV");

export interface LineaProveedor {
  clave: string;
  monto: number;
}

const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const CLAVE = /^[A-Za-z0-9:_\-]{3,80}$/;

/**
 * Revisa las órdenes de un pago al proveedor: de 1 a 300, cada una un financiamiento que existe, sin repetir, con monto mayor a
 * cero y que no esté ya en otro pago al proveedor (`yaEnOtro`: clave → código del pago en que está). Devuelve el total.
 */
export function revisarLineasProveedor(
  lineas: readonly { clave: unknown; monto: unknown }[],
  existentes: ReadonlySet<string>,
  yaEnOtro: ReadonlyMap<string, string>,
  nombre: (clave: string) => string = (c) => c,
): { lineas: LineaProveedor[]; total: number } | { error: string } {
  if (!Array.isArray(lineas) || !lineas.length || lineas.length > 300) return { error: "Elige de 1 a 300 órdenes." };
  const vistas = new Set<string>();
  const limpias: LineaProveedor[] = [];
  for (const l of lineas) {
    if (!l || typeof l.clave !== "string" || !CLAVE.test(l.clave) || !existentes.has(l.clave)) return { error: "Una de las órdenes no es un financiamiento." };
    if (vistas.has(l.clave)) return { error: `${nombre(l.clave)} está repetida.` };
    vistas.add(l.clave);
    const m = typeof l.monto === "number" ? l.monto : Number(String(l.monto ?? "").replace(",", "."));
    if (!Number.isFinite(m) || m <= 0 || m > 10_000_000) return { error: `${nombre(l.clave)} necesita un monto mayor a cero.` };
    const otro = yaEnOtro.get(l.clave);
    if (otro) return { error: `${nombre(l.clave)} ya está en el pago al proveedor ${otro}: quítala de ahí primero.` };
    limpias.push({ clave: l.clave, monto: r2(m) });
  }
  return { lineas: limpias, total: r2(limpias.reduce((a, l) => a + l.monto, 0)) };
}
