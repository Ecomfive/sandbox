// Pedidos de tienda › Jornada de asesores: de qué tipo es cada cosa que una persona hizo (lo que guarda `historial_auditoria`) para contar «Qué logró este día».
// Sin base ni React, con prueba.

export type CategoriaAccion = "conf" | "etq" | "msj" | "otra";

export const NOMBRE_CATEGORIA: Record<CategoriaAccion, string> = {
  conf: "Pedidos confirmados",
  etq: "Etiquetas y gestiones del pedido",
  msj: "Mensajes a clientes",
  otra: "Otras acciones",
};

const CONFIRMAR = new Set(["atc_confirmar", "atc_levantar_espera"]);
const MENSAJE = new Set(["chat_tienda_mensaje", "chat_tienda_media", "chat_tienda_plantilla", "chat_tienda_iniciar", "enviar_mensaje_dato_confirmacion_ia"]);

/** Confirmar (o levantar la espera) cuenta como confirmado; un mensaje al cliente, como mensaje; las etiquetas y lo demás que se hace sobre un pedido (anular, preparar, guía…), como gestión. */
export function categoriaDeAccion(accion: string): CategoriaAccion {
  if (CONFIRMAR.has(accion)) return "conf";
  if (MENSAJE.has(accion)) return "msj";
  if (accion === "etiquetas_shopify" || accion.startsWith("atc_")) return "etq";
  return "otra";
}

/** El número de pedido que una acción dejó en su detalle («Kenku #1840: …» o «Oferfy 148860: …»). */
export function pedidoDeDetalle(detalle: string | null | undefined): string | null {
  const m = /\s(#?[A-Za-z]{0,3}\d{3,8}):/.exec(detalle ?? "");
  return m ? m[1] : null;
}
