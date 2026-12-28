import { numerosDePedido } from "@/lib/monday/columnas";
import { guiaAntesDelPedido } from "./siscore";

// Unir una guía de Servientrega a los pedidos que su factura nombra (28 dic 2026, pedido de Jhokser: «si las guías sueltas traen número de pedido, se unen solas»). La factura de SISCORE trae el
// número del pedido: «#45800», «CS20258» o, cuando despacho junta dos pedidos en una guía, «#45800,#45802». Antes solo se unía la guía con un número y de la tienda de su cuenta: las demás quedaban
// «sueltas» en Logística (las de dos pedidos, y las que despacho sacó por la cuenta de otra tienda: Kenku y ClickSi dentro de la de Oferfy). Aquí se decide, con solo lo que dice la factura, a qué
// pedidos va cada guía.

export interface OrdenCandidata {
  id: string;
  numero: string;
  unidad_id: string;
  fecha: string | null;
  total: number | null;
}

export interface GuiaParaUnir {
  guia: string;
  tienda_id: string | null;
  numero_pedido: string | null;
  fecha_emision: string | null;
  recaudo: number | null;
}

export interface UnionDeGuia {
  guia: string;
  /** El primer pedido que nombra la factura (el que va en `orden_id`). */
  orden_id: string;
  /** Los demás pedidos de la factura (`otras_ordenes`). */
  otras_ordenes: string[];
  /** El pedido principal es de otra tienda que la de la cuenta de SISCORE donde salió la guía: esa guía no se carga sola en Shopify. */
  deOtraTienda: boolean;
}

/** Un pedido de otra tienda solo cuenta si la guía salió pocos días después de hacerse: así un número repetido de un pedido viejo no la arrastra. */
export const DIAS_MAXIMOS_ENTRE_PEDIDO_Y_GUIA_AJENA = 45;

/** La forma en que se compara un número de pedido: sin «#» y en mayúsculas. */
export const claveDeNumero = (n: string) => n.trim().toUpperCase().replace(/^#/, "");

/** Los números de pedido de una factura («#45800,#45802» → 45800 y 45802); lo que no parece un número de pedido («ROBERTO LIC ADUANAS») no cuenta. */
export function numerosDeFactura(factura: string | null | undefined): string[] {
  return [...new Set(numerosDePedido(factura).map(claveDeNumero).filter((n) => /^[A-Z]{0,4}\d{3,8}$/.test(n)))].slice(0, 6);
}

function diasEntre(emision: string | null, pedido: string | null): number | null {
  const e = Date.parse((emision ?? "").slice(0, 10));
  const p = Date.parse((pedido ?? "").slice(0, 10));
  return Number.isFinite(e) && Number.isFinite(p) ? Math.round((e - p) / 86_400_000) : null;
}

/**
 * A qué pedidos va una guía suelta, o null si no se puede decir con seguridad. Por cada número de la factura: el pedido de las tiendas de su cuenta; si ahí no hay ninguno, el que sea el único en las
 * demás tiendas del país. Nunca si el número es de dos pedidos distintos ni con una guía emitida antes que el pedido. Un pedido de otra tienda además tiene que haberse hecho hasta
 * `DIAS_MAXIMOS_ENTRE_PEDIDO_Y_GUIA_AJENA` días antes de la guía y, si la guía cobra, cuadrar con el total del pedido (para que un número repetido entre tiendas no las junte mal).
 */
export function unirGuiaPorFactura(g: GuiaParaUnir, candidatas: ReadonlyMap<string, readonly OrdenCandidata[]>, unidadesDeLaTienda: (tiendaId: string) => ReadonlySet<string>): UnionDeGuia | null {
  const numeros = numerosDeFactura(g.numero_pedido);
  if (!numeros.length) return null;
  const propias = g.tienda_id ? unidadesDeLaTienda(g.tienda_id) : new Set<string>();
  const elegidas: { orden: OrdenCandidata; ajena: boolean }[] = [];
  for (const n of numeros) {
    const todas = (candidatas.get(n) ?? []).filter((o) => !guiaAntesDelPedido(g.fecha_emision, o.fecha));
    const delasPropias = todas.filter((o) => propias.has(o.unidad_id));
    if (delasPropias.length === 1) elegidas.push({ orden: delasPropias[0], ajena: false });
    else if (delasPropias.length === 0 && todas.length === 1) {
      const dias = diasEntre(g.fecha_emision, todas[0].fecha);
      if (dias === null || dias <= DIAS_MAXIMOS_ENTRE_PEDIDO_Y_GUIA_AJENA) elegidas.push({ orden: todas[0], ajena: true });
    }
    // Dos pedidos con ese número (en una tienda o entre tiendas): no se sabe de cuál es.
  }
  const unicas = elegidas.filter((e, i) => elegidas.findIndex((x) => x.orden.id === e.orden.id) === i);
  if (!unicas.length) return null;
  if (unicas.some((e) => e.ajena) && typeof g.recaudo === "number" && g.recaudo > 0) {
    const suma = unicas.reduce((a, e) => a + (e.orden.total ?? Number.NaN), 0);
    if (Number.isFinite(suma) && Math.abs(suma - g.recaudo) > Math.max(1, g.recaudo * 0.03)) return null;
  }
  const principal = unicas[0];
  return { guia: g.guia, orden_id: principal.orden.id, otras_ordenes: unicas.slice(1).map((e) => e.orden.id), deOtraTienda: principal.ajena };
}
