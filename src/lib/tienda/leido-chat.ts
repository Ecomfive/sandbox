// Marcar un chat como leído o no leído en iComfly (28 dic 2026, aviso de Jhokser: los chats que las asesoras contestan desde el sistema seguían «sin leer» en iComfly,
// y eso descuadra el conteo de no leídos de iComfly contra lo que de verdad se respondió). Aquí solo está lo puro (con prueba): reconocer la herramienta del conector
// y armar la llamada con lo que pida su esquema, igual que `etiquetas-chat.ts`. Lo que toca la red está en `chat-tienda-datos.ts`.

import type { HerramientaConEsquema } from "./flujos-chat";

const ES_CHAT = ["conversation_id", "conversacion_id", "chat_id", "id_conversacion"];
/** Parámetros que dicen «marcar como leído» (valor = leído). */
const ES_LEIDO = ["leido", "read", "is_read", "isRead", "marcar_leido", "mark_as_read", "mark_read", "as_read"];
/** Parámetros que dicen «marcar como no leído» (valor = lo contrario). */
const ES_NO_LEIDO = ["no_leido", "unread", "is_unread", "isUnread", "marcar_no_leido", "mark_as_unread", "mark_unread", "as_unread"];

function propiedades(h: HerramientaConEsquema): Record<string, unknown> {
  const s = h.inputSchema as { properties?: Record<string, unknown> } | null | undefined;
  return s && typeof s === "object" && s.properties && typeof s.properties === "object" ? s.properties : {};
}

/** Una función que solo sirve para marcar como NO leído (28 dic 2026): el nombre dice «no leído» y no trae un parámetro para elegir. */
const SOLO_NO_LEIDO = /(no_?leid|unread)/i;

/**
 * La herramienta del conector que marca un chat como leído o, con `leido = false`, como no leído; null si no hay. Para «no leído» se prefiere una función propia
 * (`marcar_chat_no_leido`, `mark_unread`…) y, si no la hay, la misma de «leído» si trae un parámetro para decidirlo.
 */
export function herramientaMarcarLeido(herramientas: HerramientaConEsquema[], leido = true): HerramientaConEsquema | null {
  if (!leido) {
    const propia = herramientas.find((h) => SOLO_NO_LEIDO.test(h.name) && /(chat|conversa|mark|marcar)/i.test(h.name));
    if (propia) return propia;
  }
  return (
    herramientas.find((h) => h.name === "marcar_chat_leido") ??
    herramientas.find((h) => /^(marcar|mark|set)_.*(leid|read)/i.test(h.name) && /(chat|conversa)/i.test(h.name)) ??
    null
  );
}

/**
 * Los argumentos para marcar ese chat. Sin la herramienta (no se pudo leer la lista) se manda lo que siempre se mandó; con ella, lo que pida su esquema. Si el
 * esquema no deja decir a qué chat o qué hacer, devuelve el motivo con los nombres de sus parámetros (queda en el registro para ajustarlo).
 */
export function armarMarcarLeido(
  h: HerramientaConEsquema | null,
  p: { conversacionId: number; leido: boolean },
): { args: Record<string, unknown> } | { error: string } {
  if (!h) return { args: { conversation_id: p.conversacionId, leido: p.leido } };
  const props = propiedades(h);
  const nombres = Object.keys(props);
  const llave = (opciones: string[]) => opciones.find((k) => k in props);
  const chat = llave(ES_CHAT);
  if (!chat) return { error: `El esquema de «${h.name}» no dice a qué chat se aplica (parámetros: ${nombres.join(", ") || "ninguno"}).` };
  const args: Record<string, unknown> = { [chat]: p.conversacionId };
  // Una función propia de «no leído» no pide nada más: llamarla es marcarlo.
  if (SOLO_NO_LEIDO.test(h.name)) {
    if (p.leido) return { error: `«${h.name}» solo marca como no leído.` };
    return { args };
  }
  const leido = llave(ES_LEIDO);
  const noLeido = llave(ES_NO_LEIDO);
  if (leido) args[leido] = p.leido;
  else if (noLeido) args[noLeido] = !p.leido;
  else if (!p.leido) return { error: `«${h.name}» no deja marcar un chat como no leído (parámetros: ${nombres.join(", ") || "ninguno"}).` };
  return { args };
}
