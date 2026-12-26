// Oferta VE atiende por WhatsApp con Lilibot (iComfly no está en Venezuela). La API de Lilibot no deja leer los chats ni su panel se puede incrustar (cabecera
// `frame-ancestors 'self'`), así que desde la ficha del pedido se abre su bandeja en otra pestaña y la extensión «Ecomfive · Lilibot» busca sola el número del cliente. Lógica pura, con su prueba.

/** La cuenta de Oferta VE en Lilibot (sale en cualquier dirección de su panel; no es un secreto). */
export const CUENTA_LILIBOT = "7525176";
/** El país que atiende por Lilibot (Oferta VE): ahí no hay Monday, Servientrega ni iComfly. */
export const PAIS_DE_LILIBOT = "VE";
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

/** Cómo instalar «Ecomfive · Lilibot» en Chrome (carga «descomprimida»: Chrome la lee de una carpeta). */
export const PASOS_INSTALAR_EXTENSION_LILIBOT: string[] = [
  "Descarga el archivo con el botón «Descargar la extensión» (queda en la carpeta Descargas).",
  "Extráelo: clic derecho sobre ecomfive-lilibot.zip › «Extraer todo…» › «Extraer» (con 7-Zip o WinRAR, «Extraer aquí»). Se crea una carpeta nueva dentro de Descargas: ábrela hasta llegar a la que contiene los archivos manifest.json y buscar.js (se llama ecomfive-lilibot). Esa es la que usarás.",
  "Muévela a un lugar donde no la borres (por ejemplo, Documentos): Chrome la lee de ahí cada vez que abre. Si tu programa dejó los archivos sueltos y no ves ninguna carpeta, crea una llamada ecomfive-lilibot y mételos dentro.",
  "En Chrome, escribe chrome://extensions en la barra de direcciones y pulsa Enter.",
  "Arriba a la derecha, activa «Modo de desarrollador».",
  "Pulsa «Cargar descomprimida», elige la carpeta ecomfive-lilibot (la que tiene dentro manifest.json) y «Seleccionar carpeta».",
  "Debe aparecer «Ecomfive · Lilibot» con su versión. Si Chrome avisa, al abrirse, que desactive las extensiones del modo de desarrollador, pulsa «Cancelar»: no la desactives.",
  "Vuelve a esta página y recárgala (F5). Se hace una sola vez por Chrome.",
];

/** Lo que se hace cada vez que se quiere el chat de un cliente. */
export const PASOS_USAR_EXTENSION_LILIBOT: string[] = [
  "Entra a Lilibot en este mismo Chrome (panel.lilibot.co) e inicia sesión con tu cuenta. Con una vez basta: la sesión queda guardada.",
  "En la ficha del pedido, pulsa «Abrir chat en Lilibot».",
  "Se abre la bandeja en otra pestaña, el número del cliente se escribe solo en el buscador y se abre su conversación.",
];

/** La bandeja sin buscar nada (cuando el pedido no trae un teléfono que sirva). */
export const URL_BANDEJA_LILIBOT = `https://panel.lilibot.co/en/inbox?acc=${CUENTA_LILIBOT}`;
