// Respuestas rápidas de tiempos de entrega para el chat de tienda (2 dic 2026):
// Ciudad = 24 a 48 horas después de confirmado; Servientrega = a partir de 2 días después de confirmado.

export type TipoEntregaChat = "ciudad" | "servientrega";

export interface RespuestaEntregaChat {
  tipo: TipoEntregaChat;
  etiqueta: string;
  texto: string;
}

function saludoConNombre(nombreCliente: string | null | undefined): string {
  const primero = (nombreCliente ?? "").trim().split(/\s+/)[0] ?? "";
  return primero ? `Hola ${primero.charAt(0).toUpperCase()}${primero.slice(1).toLowerCase()} 👋` : "Hola 👋";
}

/** Mensaje listo para enviar al cliente según el tipo de entrega. */
export function mensajeTiempoEntrega(tipo: TipoEntregaChat, nombreCliente: string | null | undefined): string {
  const saludo = saludoConNombre(nombreCliente);
  if (tipo === "ciudad") {
    return `${saludo} El tiempo estimado de entrega para Ciudad es de 24 a 48 horas después de confirmado tu pedido. Nuestro repartidor se comunicará contigo antes de llegar.`;
  }
  return `${saludo} Tu pedido será enviado con Servientrega. A partir de 2 días después de la confirmación, Servientrega se comunicará contigo para realizar la entrega de tu pedido.`;
}

/** Opciones rápidas para el chat, ordenadas poniendo primero la que corresponde a la zona del pedido. */
export function respuestasEntregaChat(
  zona: "ciudad" | "interior" | null | undefined,
  nombreCliente: string | null | undefined,
): RespuestaEntregaChat[] {
  const ciudad: RespuestaEntregaChat = {
    tipo: "ciudad",
    etiqueta: "Ciudad (24–48 h)",
    texto: mensajeTiempoEntrega("ciudad", nombreCliente),
  };
  const servientrega: RespuestaEntregaChat = {
    tipo: "servientrega",
    etiqueta: "Servientrega (+2 días)",
    texto: mensajeTiempoEntrega("servientrega", nombreCliente),
  };
  return zona === "interior" ? [servientrega, ciudad] : [ciudad, servientrega];
}
