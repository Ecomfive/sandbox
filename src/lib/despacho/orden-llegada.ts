// Envíos Delivery › Devoluciones: orden de llegada (2 ene 2027, pedido de Jhokser: las devoluciones se veían por número de pedido, no en el orden en que se montaron). Lo puro, con prueba.
// Hasta ahora cada grupo se ordenaba por `posicion` (que nada escribe: siempre 0) y después por el número de pedido como texto. La llegada de una fila es el momento en que el sistema la
// vio por primera vez en el tablero de devoluciones (`llegada_en`, migración 1284; la lectura de Monday corre cada 30 minutos, así que es exacta a ese margen). Las filas que ya estaban
// antes de la migración quedan empatadas entre ellas y se ordenan por el id de Monday, que solo crece.

export type SentidoLlegada = "asc" | "desc";

export interface ConLlegada {
  llegadaEn: string | null;
  itemId: string;
  posicion: number;
  numero: string | null;
}

/** Los ids de Monday son números enteros que solo crecen: se comparan por largo y después como texto, sin perder precisión con los de 17 cifras. */
function compararId(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
}

/**
 * Compara dos filas por orden de llegada. `posicion` manda primero (un orden puesto a mano dentro del grupo); después la llegada y, si empatan, el id de Monday y el número de pedido.
 * `asc`: las que llegaron antes primero (lo de ayer queda arriba y lo nuevo se suma abajo); `desc`: las nuevas primero.
 */
export function compararPorLlegada(a: ConLlegada, b: ConLlegada, sentido: SentidoLlegada): number {
  if (a.posicion !== b.posicion) return a.posicion - b.posicion;
  const signo = sentido === "asc" ? 1 : -1;
  const ta = Date.parse(a.llegadaEn ?? "") || 0;
  const tb = Date.parse(b.llegadaEn ?? "") || 0;
  if (ta !== tb) return (ta - tb) * signo;
  const porId = compararId(a.itemId, b.itemId);
  if (porId) return porId * signo;
  return (a.numero ?? "").localeCompare(b.numero ?? "", "es", { numeric: true }) * signo;
}

/** Los órdenes que se pueden elegir en Devoluciones: por llegada (lo que ya estaba queda arriba y lo nuevo se suma) o por número de pedido, cada uno en los dos sentidos. */
export type OrdenDevoluciones = "llegada-asc" | "llegada-desc" | "numero-asc" | "numero-desc";

export const ORDENES_DEVOLUCION: { id: OrdenDevoluciones; nombre: string; corto: string }[] = [
  { id: "llegada-asc", nombre: "Llegada: las más antiguas primero", corto: "llegada ↑" },
  { id: "llegada-desc", nombre: "Llegada: las más nuevas primero", corto: "llegada ↓" },
  { id: "numero-asc", nombre: "Número de pedido: de menor a mayor", corto: "n.º de pedido ↑" },
  { id: "numero-desc", nombre: "Número de pedido: de mayor a menor", corto: "n.º de pedido ↓" },
];

export const ORDEN_INICIAL: OrdenDevoluciones = "llegada-asc";

export function esOrdenDevoluciones(v: unknown): v is OrdenDevoluciones {
  return ORDENES_DEVOLUCION.some((o) => o.id === v);
}

/** Por número de pedido en orden natural (999 antes que 3380); si empatan, por el id de Monday. `posicion` manda primero, como en la llegada. */
export function compararPorNumero(a: ConLlegada, b: ConLlegada, sentido: SentidoLlegada): number {
  if (a.posicion !== b.posicion) return a.posicion - b.posicion;
  const signo = sentido === "asc" ? 1 : -1;
  const porNumero = (a.numero ?? "").localeCompare(b.numero ?? "", "es", { numeric: true });
  if (porNumero) return porNumero * signo;
  return compararId(a.itemId, b.itemId) * signo;
}

export function compararDevoluciones(a: ConLlegada, b: ConLlegada, orden: OrdenDevoluciones): number {
  const sentido: SentidoLlegada = orden.endsWith("desc") ? "desc" : "asc";
  return orden.startsWith("numero") ? compararPorNumero(a, b, sentido) : compararPorLlegada(a, b, sentido);
}
