// Guías de SISCORE que no encontraron su pedido (28 dic 2026, pedido de Jhokser: en Nuvo había ~70 pedidos de interior «en camino» sin guía aunque despacho los
// había preparado). La guía se une al pedido por el número de «Factura»; si despacho lo escribe distinto o lo deja vacío, la guía queda suelta y el pedido sin guía.
// **Nunca se une sola** (decidido por Jhokser: puede equivocarse): se deja suelta, a la vista en Logística › «A verificar», con los pedidos a los que podría
// pertenecer como sugerencia. Aquí, sin base y con prueba, cuáles pedidos se sugieren: la guía cobra lo mismo que vale el pedido, así que el monto y la fecha orientan.

/** Cuántos días antes de emitir la guía pudo haberse hecho el pedido. */
export const DIAS_ANTES_DE_LA_GUIA = 20;
/** Cuántos días atrás se buscan guías sueltas. */
export const DIAS_GUIAS_SUELTAS = 45;
/** Cuántos pedidos se sugieren como máximo por guía. */
export const MAX_SUGERIDOS = 3;

export interface GuiaSuelta {
  guia: string;
  /** AAAA-MM-DD */
  emision: string | null;
  recaudo: number | null;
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
 * Los pedidos a los que podría pertenecer la guía, del más cercano a su emisión al más lejano: de interior, sin guía todavía, hechos hasta `DIAS_ANTES_DE_LA_GUIA`
 * días antes de emitirla (nunca después) y con el mismo monto que cobra. Sin cobro (pago por adelantado) no hay con qué orientar: ninguno.
 */
export function pedidosPosiblesDeGuia(g: GuiaSuelta, pedidos: PedidoPosible[]): PedidoPosible[] {
  if (!g.emision || g.recaudo === null || !(g.recaudo > 0)) return [];
  return pedidos
    .filter((p) => {
      if (p.conGuia || !p.interior) return false;
      const antes = dias(g.emision!, p.fecha);
      return antes >= 0 && antes <= DIAS_ANTES_DE_LA_GUIA && Math.abs(p.total - g.recaudo!) < 0.015;
    })
    .sort((a, b) => dias(g.emision!, a.fecha) - dias(g.emision!, b.fecha))
    .slice(0, MAX_SUGERIDOS);
}
