// «Dar de baja todo el stock» de un producto y de sus variantes (23 dic 2026, pedido de Jhokser: sacar un stock completo del sistema sin ir variante por variante). Reglas puras, con prueba:
// qué sale y qué queda en cada variante y bodega. Lo que ya tiene otro destino (reservado para pedidos, dañado, retenido o en inspección) no se toca: tiene su propio camino.

/** Lo que hay de un producto en una bodega propia (una fila de `wms_stock`). */
export interface StockDeBaja {
  skuId: string;
  bodegaId: string;
  fisico: number;
  reservado: number;
  danado: number;
  inspeccion: number;
  retenido: number;
}

/** Lo que hay de un lote en una bodega (productos con vencimiento). */
export interface LoteDeBaja {
  skuId: string;
  bodegaId: string;
  loteId: string;
  codigo: string;
  cantidad: number;
}

/** Un movimiento que se hace: restar `unidades` del físico de ese producto (y lote) en esa bodega. */
export interface OperacionDeBaja {
  skuId: string;
  bodegaId: string;
  loteId: string | null;
  unidades: number;
}

export interface LineaDeBaja {
  skuId: string;
  bodegaId: string;
  fisico: number;
  /** Cuántas unidades salen. */
  unidades: number;
  /** Cuántas siguen en la bodega después. */
  queda: number;
  /** Qué sigue ahí y por qué (reservado, dañado…), o por qué no sale nada. */
  aviso: string | null;
  operaciones: OperacionDeBaja[];
}

/** Lo que sigue en la bodega después de la baja se trabaja aparte: lo dañado y lo retenido, dándolo de baja o pasándolo a merma en Defectuosos (así lo explicó Finanzas). */
const DONDE_SE_RESUELVE = "se resuelven aparte: lo dañado y lo retenido, en Defectuosos";

const cuantas = (n: number, uno: string, varias: string) => `${n.toLocaleString("es-PA")} ${n === 1 ? uno : varias}`;

/** «2 reservadas y 1 dañada», con lo que se queda en la bodega porque tiene otro destino. */
export function textoDeLoQueQueda(s: Pick<StockDeBaja, "reservado" | "danado" | "inspeccion" | "retenido">): string {
  const partes = [
    s.reservado > 0 ? cuantas(s.reservado, "reservada para un pedido", "reservadas para pedidos") : "",
    s.danado > 0 ? cuantas(s.danado, "dañada", "dañadas") : "",
    s.retenido > 0 ? cuantas(s.retenido, "retenida", "retenidas") : "",
    s.inspeccion > 0 ? cuantas(s.inspeccion, "en inspección", "en inspección") : "",
  ].filter(Boolean);
  return partes.length > 1 ? `${partes.slice(0, -1).join(", ")} y ${partes.at(-1)}` : (partes[0] ?? "");
}

/**
 * El plan de una variante o producto en una bodega. Sin vencimiento sale lo disponible (el físico menos lo que tiene otro destino). Con vencimiento sale cada lote entero, pero solo si no hay nada
 * con otro destino (no se sabe de qué lote es) y si los lotes suman el físico: si no, no se toca y se dice por qué.
 */
export function planDeBajaEnBodega(s: StockDeBaja, lotes: readonly LoteDeBaja[], manejaVencimiento: boolean): LineaDeBaja {
  const base = { skuId: s.skuId, bodegaId: s.bodegaId, fisico: s.fisico };
  if (s.fisico < 0) return { ...base, unidades: 0, queda: s.fisico, aviso: "Tiene saldo negativo: se corrige primero con «Corregir».", operaciones: [] };
  const otras = Math.max(0, s.reservado) + Math.max(0, s.danado) + Math.max(0, s.inspeccion) + Math.max(0, s.retenido);
  const queAvisa = otras > 0 ? textoDeLoQueQueda(s) : "";
  if (!manejaVencimiento) {
    const unidades = Math.max(0, s.fisico - otras);
    return {
      ...base,
      unidades,
      queda: s.fisico - unidades,
      aviso: otras > 0 ? (unidades > 0 ? `Quedan ${queAvisa}: ${DONDE_SE_RESUELVE}.` : `No sale nada: ${queAvisa}. ${DONDE_SE_RESUELVE[0].toUpperCase()}${DONDE_SE_RESUELVE.slice(1)}.`) : null,
      operaciones: unidades > 0 ? [{ skuId: s.skuId, bodegaId: s.bodegaId, loteId: null, unidades }] : [],
    };
  }
  if (otras > 0) return { ...base, unidades: 0, queda: s.fisico, aviso: `No sale nada: hay ${queAvisa} y no se sabe de qué lote. Resuélvelas primero.`, operaciones: [] };
  const suyos = lotes.filter((l) => l.skuId === s.skuId && l.bodegaId === s.bodegaId && l.cantidad > 0);
  const suma = suyos.reduce((t, l) => t + l.cantidad, 0);
  if (suma !== s.fisico) return { ...base, unidades: 0, queda: s.fisico, aviso: "Sus lotes no suman lo que dice el físico: corrígelo primero en su ficha.", operaciones: [] };
  return { ...base, unidades: suma, queda: 0, aviso: null, operaciones: suyos.map((l) => ({ skuId: s.skuId, bodegaId: s.bodegaId, loteId: l.loteId, unidades: l.cantidad })) };
}

/** Las unidades que saldrían en total de las líneas dadas. */
export const totalDeBaja = (lineas: readonly Pick<LineaDeBaja, "unidades">[]) => lineas.reduce((t, l) => t + l.unidades, 0);

export const MAX_MOTIVO_BAJA = 200;

/** El motivo de la baja: obligatorio, para el historial. Devuelve el texto que queda en cada movimiento. */
export function motivoDeBaja(nota: unknown): { motivo: string } | { error: string } {
  const texto = typeof nota === "string" ? nota.replace(/\s+/g, " ").trim().slice(0, MAX_MOTIVO_BAJA) : "";
  if (texto.length < 3) return { error: "Escribe por qué se da de baja." };
  return { motivo: `Baja total del producto: ${texto}` };
}
