/**
 * Qué se hace con un chat que tiene la IA apagada cuando se quiere prenderla en los confirmados (23 dic 2026). Se prende solo si su último pedido está confirmado, el cliente no dejó un mensaje por
 * responder y no hay una conversación en curso (algo nuestro en la última hora). Un chat cuyo último mensaje es del cliente pero solo de cortesía («gracias», «ok», un emoji: todos sus mensajes
 * seguidos al final) cuenta como cerrado y también se prende. Un pedido cancelado cuenta igual que uno confirmado (23 dic 2026, pedido de Jhokser: ya no hay nada que gestionar ahí). Sin pedido o con
 * el pedido por gestionar (nuevo, en novedad), queda como está para que lo vean las asesoras.
 */
export const MS_CONVERSACION_EN_CURSO = 3_600_000;

export type DecisionPrenderIA = "prender" | "sin_pedido" | "no_confirmado" | "mensaje_por_responder" | "en_curso";

export function decidirPrenderIA(e: { pedidoConfirmado: boolean | null; /** El último pedido está cancelado: se trata como cerrado. */ pedidoCancelado?: boolean; ultimoEsDelCliente: boolean; /** Todo lo que el cliente escribió seguido al final es cortesía. */ soloCortesia?: boolean; nuestroHaceMs: number | null }): DecisionPrenderIA {
  if (e.pedidoConfirmado === null) return "sin_pedido";
  if (!e.pedidoConfirmado && !e.pedidoCancelado) return "no_confirmado";
  // El cliente cerró la conversación con un agradecimiento: no hay nada que responder ni conversación en curso.
  if (e.ultimoEsDelCliente) return e.soloCortesia ? "prender" : "mensaje_por_responder";
  // Sin la hora del último mensaje nuestro no se sabe cuánto hace: se deja como está.
  if (e.nuestroHaceMs === null || e.nuestroHaceMs < MS_CONVERSACION_EN_CURSO) return "en_curso";
  return "prender";
}
