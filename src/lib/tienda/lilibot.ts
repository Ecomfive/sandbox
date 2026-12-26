// Oferta VE atiende por WhatsApp con Lilibot (iComfly no está en Venezuela). La API de Lilibot no deja leer los chats ni su panel se puede incrustar (cabecera
// `frame-ancestors 'self'`), así que desde la ficha del pedido se abre su bandeja en otra pestaña y la extensión «Ecomfive · Lilibot» busca sola el número del cliente. Lógica pura, con su prueba.

/** La cuenta de Oferta VE en Lilibot (sale en cualquier dirección de su panel; no es un secreto). */
export const CUENTA_LILIBOT = "7525176";
export const RUTA_ZIP_LILIBOT = "/extensiones/ecomfive-lilibot.zip";
/** La versión de la extensión de la carpeta `extension/ecomfive-lilibot` (la prueba la compara con su manifiesto). */
export const VERSION_EXTENSION_LILIBOT = "0.1.0";

/**
 * Los dígitos con los que se busca el chat: los últimos 10 (en Venezuela, el código de operadora y el número: 412 1234567), sin el 0 ni el +58 que unos clientes escriben y otros no.
 * Lilibot guarda el teléfono completo con el código del país y su buscador encuentra por cualquier parte del número. Null si no hay un número que sirva (menos de 7 dígitos).
 */
export function digitosParaBuscar(telefono: string | null | undefined): string | null {
  const d = String(telefono ?? "").replace(/\D/g, "");
  if (d.length < 7) return null;
  return d.length > 10 ? d.slice(-10) : d.replace(/^0+/, "") || null;
}

/** La dirección que abre la bandeja de Lilibot y le pide a la extensión que busque ese número. Null si el teléfono no sirve. */
export function urlChatLilibot(telefono: string | null | undefined): string | null {
  const d = digitosParaBuscar(telefono);
  return d ? `https://panel.lilibot.co/en/inbox?acc=${CUENTA_LILIBOT}#ecomfive-buscar=${d}` : null;
}

/** La bandeja sin buscar nada (cuando el pedido no trae un teléfono que sirva). */
export const URL_BANDEJA_LILIBOT = `https://panel.lilibot.co/en/inbox?acc=${CUENTA_LILIBOT}`;
