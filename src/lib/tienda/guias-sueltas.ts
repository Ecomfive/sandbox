// Guías de SISCORE que no encontraron su pedido (28 dic 2026, pedido de Jhokser: en Nuvo había ~70 pedidos de interior «en camino» sin guía aunque despacho los
// había preparado). La guía se une al pedido por el número de «Factura»; si despacho lo escribe distinto o lo deja vacío, la guía queda suelta y el pedido sin guía.
// Aquí, sin base y con prueba: cuándo se puede unir una guía suelta a un pedido sin adivinar. Solo se une con el cobro contra entrega: la guía cobra lo mismo que
// vale el pedido, así que el monto y la fecha dicen de quién es; si hay más de un pedido posible, o ninguno, la guía no se une y queda a la vista en Logística.

/** Cuántos días antes de emitir la guía pudo haberse hecho el pedido. */
export const DIAS_ANTES_DE_LA_GUIA = 20;
/** Cuántos días atrás se buscan guías sueltas (lo que sea más viejo no se toca solo). */
export const DIAS_GUIAS_SUELTAS = 45;

export interface GuiaSuelta {
  guia: string;
  /** AAAA-MM-DD */
  emision: string | null;
  recaudo: number | null;
  /** El número que dice la factura, si lo escribieron («#1521»). */
  factura: string | null;
}

export interface PedidoPosible {
  id: string;
  numero: string;
  /** AAAA-MM-DD */
  fecha: string;
  total: number;
  /** El pedido ya tiene una guía (de SISCORE o escrita en el pedido). */
  conGuia: boolean;
  interior: boolean;
}

const dias = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000);

/**
 * El único pedido al que puede pertenecer la guía, o null: de interior, sin guía todavía, hecho hasta `DIAS_ANTES_DE_LA_GUIA` días antes de emitirla (nunca
 * después) y con el mismo monto que cobra. Sin cobro (pago por adelantado) no se une: no hay con qué decidir.
 */
export function pedidoDeGuiaSuelta(g: GuiaSuelta, pedidos: PedidoPosible[]): PedidoPosible | null {
  if (!g.emision || g.recaudo === null || !(g.recaudo > 0)) return null;
  const posibles = pedidos.filter((p) => {
    if (p.conGuia || !p.interior) return false;
    const antes = dias(g.emision!, p.fecha);
    return antes >= 0 && antes <= DIAS_ANTES_DE_LA_GUIA && Math.abs(p.total - g.recaudo!) < 0.015;
  });
  return posibles.length === 1 ? posibles[0] : null;
}

/** Dos guías no pueden quedarse con el mismo pedido: si dos eligieron el mismo, ninguna se une. */
export function sinRepetir<T extends { pedido: string }>(unidas: T[]): T[] {
  const cuenta = new Map<string, number>();
  for (const u of unidas) cuenta.set(u.pedido, (cuenta.get(u.pedido) ?? 0) + 1);
  return unidas.filter((u) => cuenta.get(u.pedido) === 1);
}
