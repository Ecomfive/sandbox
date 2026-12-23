/**
 * Qué se hace con un chat que tiene la IA apagada cuando se quiere prenderla en los confirmados (23 dic 2026). Se prende solo si su último pedido está confirmado, el cliente no dejó un mensaje por
 * responder y no hay una conversación en curso (algo nuestro en la última hora). Sin pedido o con el pedido por gestionar, queda como está para que lo vean las asesoras.
 */
export const MS_CONVERSACION_EN_CURSO = 3_600_000;

export type DecisionPrenderIA = "prender" | "sin_pedido" | "no_confirmado" | "mensaje_por_responder" | "en_curso";

export function decidirPrenderIA(e: { pedidoConfirmado: boolean | null; ultimoEsDelCliente: boolean; nuestroHaceMs: number | null }): DecisionPrenderIA {
  if (e.pedidoConfirmado === null) return "sin_pedido";
  if (!e.pedidoConfirmado) return "no_confirmado";
  if (e.ultimoEsDelCliente) return "mensaje_por_responder";
  // Sin la hora del último mensaje nuestro no se sabe cuánto hace: se deja como está.
  if (e.nuestroHaceMs === null || e.nuestroHaceMs < MS_CONVERSACION_EN_CURSO) return "en_curso";
  return "prender";
}
