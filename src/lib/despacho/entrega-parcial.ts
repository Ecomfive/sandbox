// Envíos Delivery › Varios pedidos del mismo cliente (29 dic 2026, pedido de María José, punto 5; fichas A y A2; migración 1252). Un envío con varios
// pedidos es una sola visita y un solo pago al delivery. Si el cliente se queda con una parte, lo entregado queda «Entregado, por revisar» y cada pedido
// que no se quedó pasa a su propia fila «Por devolver a bodega» con su motivo (no lo quiere → Devoluciones; otro día → Reprogramados; hay que
// preguntarle → Devoluciones). El envío lo pagan solo los entregados, repartido al centavo. Lo de aquí es puro, para probarlo.

/** Lo que dijo el cliente del pedido que no se quedó, y el motivo con que queda su fila «Por devolver a bodega». */
export const MOTIVOS_PARTE = [
  { id: "no_quiere", texto: "No lo quiere", ayuda: "Se queda solo con el otro", motivo: "Ya no lo quiere" },
  { id: "otro_dia", texto: "Lo recibe otro día", ayuda: "Pide la fecha", motivo: "Reprogramó" },
  { id: "preguntar", texto: "No sé, hay que preguntarle", ayuda: "Lo llama atención al cliente", motivo: "Hay que preguntarle" },
] as const;
export type MotivoParte = (typeof MOTIVOS_PARTE)[number]["id"];
export const esMotivoParte = (v: unknown): v is MotivoParte => MOTIVOS_PARTE.some((m) => m.id === v);

/** Reparte un monto en `n` partes al centavo, sin pasarse: $3.65 entre 2 → $1.83 y $1.82; $5.00 entre 2 → $2.50 y $2.50. */
export function repartirEnCentavos(total: number, n: number): number[] {
  if (n <= 0) return [];
  const centavos = Math.round(total * 100);
  const base = Math.floor(centavos / n);
  const sobra = centavos - base * n;
  return Array.from({ length: n }, (_, i) => (base + (i < sobra ? 1 : 0)) / 100);
}

export interface PedidoDelEnvio {
  ordenId: string;
  numero: string;
  cobra: number;
}

export interface Devuelto {
  pedido: PedidoDelEnvio;
  motivo: MotivoParte;
  fecha: string | null;
}

/**
 * Lo que queda al entregar solo una parte: los pedidos entregados (el primero pasa a ser el pedido de la fila), lo que se debía cobrar por ellos y los
 * que vuelven con su motivo. Error si no marcó ninguno, marcó todos, falta el motivo de alguno o la fecha de uno que lo recibe otro día.
 */
export function planParcial(
  pedidos: PedidoDelEnvio[],
  entregados: string[],
  restos: Record<string, { motivo: unknown; fecha: unknown }>,
  dia: string,
  hasta: string,
): { entregados: PedidoDelEnvio[]; devueltos: Devuelto[]; porCobrar: number; numero: string } | { error: string } {
  const quedo = pedidos.filter((p) => entregados.includes(p.ordenId));
  if (!quedo.length) return { error: "Marca lo que entregaste. Si no entregaste ninguno, usa «No entregué ninguno»." };
  if (quedo.length === pedidos.length) return { error: "Marcaste todos: usa «Entregué todo»." };
  const devueltos: Devuelto[] = [];
  for (const p of pedidos.filter((x) => !entregados.includes(x.ordenId))) {
    const r = restos[p.ordenId] ?? { motivo: null, fecha: null };
    if (!esMotivoParte(r.motivo)) return { error: `#${p.numero}: elige qué dijo el cliente.` };
    const fecha = typeof r.fecha === "string" ? r.fecha : "";
    if (r.motivo === "otro_dia" && (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha <= dia || fecha > hasta)) return { error: `#${p.numero}: elige para cuándo lo quiere.` };
    devueltos.push({ pedido: p, motivo: r.motivo, fecha: r.motivo === "otro_dia" ? fecha : null });
  }
  return {
    entregados: quedo,
    devueltos,
    porCobrar: Math.round(quedo.reduce((t, p) => t + p.cobra, 0) * 100) / 100,
    numero: quedo.map((p) => p.numero).join(" / "),
  };
}

/** El motivo con que queda la fila del pedido que volvió. */
export const motivoDevuelto = (m: MotivoParte) => MOTIVOS_PARTE.find((x) => x.id === m)!.motivo;
