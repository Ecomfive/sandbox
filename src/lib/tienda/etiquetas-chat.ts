// La etiqueta «REQUERIMIENTO HUMANO» de los chats de iComfly (26 dic 2026, aviso de las asesoras: contestaban desde el sistema y en iComfly el chat seguía con esa
// etiqueta roja). Es una etiqueta de chat como cualquier otra (`listar_etiquetas_chat`, `quitar_etiqueta_chat`): la pone la IA al pasarle el chat al equipo y,
// cuando una persona contesta desde el sistema, nadie la quitaba. Aquí solo está lo puro (con prueba): reconocerla en la lista de etiquetas y armar la llamada
// que la quita con lo que pida el esquema de la herramienta del conector. Lo que toca la red está en `chat-tienda-datos.ts`.

import type { HerramientaConEsquema } from "./flujos-chat";

type Obj = Record<string, unknown>;
const esObjeto = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** Solo esta etiqueta se quita al contestar: ninguna otra del chat. */
export const ETIQUETA_REQUERIMIENTO = /^\s*requerimiento\s+humano\s*$/i;

/** La etiqueta de requerimiento humano dentro de lo que devuelve `listar_etiquetas_chat` (`{ ok, labels: [{ id, name, … }] }`); null si no está. */
export function etiquetaDeRequerimiento(datos: unknown): { id: number; nombre: string } | null {
  const lista = esObjeto(datos) ? (datos.labels ?? datos.etiquetas ?? datos.data) : datos;
  if (!Array.isArray(lista)) return null;
  for (const e of lista) {
    if (!esObjeto(e)) continue;
    const nombre = typeof e.name === "string" ? e.name : typeof e.nombre === "string" ? e.nombre : "";
    const id = Number(e.id);
    if (ETIQUETA_REQUERIMIENTO.test(nombre) && Number.isSafeInteger(id) && id > 0) return { id, nombre: nombre.trim() };
  }
  return null;
}

/** La herramienta del conector que quita una etiqueta de un chat; null si no hay. */
export function herramientaQuitarEtiquetaChat(herramientas: HerramientaConEsquema[]): HerramientaConEsquema | null {
  return (
    herramientas.find((h) => h.name === "quitar_etiqueta_chat") ??
    herramientas.find((h) => /^(quitar|eliminar|remover|remove|delete)_.*(etiqueta|label|tag).*(chat|conversa)/i.test(h.name)) ??
    null
  );
}

function propiedades(h: HerramientaConEsquema): Record<string, { type?: unknown }> {
  const s = h.inputSchema as { properties?: Record<string, { type?: unknown }> } | null | undefined;
  return s && typeof s === "object" && s.properties && typeof s.properties === "object" ? s.properties : {};
}

const ES_CHAT = ["conversation_id", "conversacion_id", "chat_id", "id_conversacion"];
const ES_ID_ETIQUETA = ["label_id", "etiqueta_id", "tag_id", "id_etiqueta", "labelId"];
const ES_IDS_ETIQUETA = ["label_ids", "etiqueta_ids", "tag_ids", "labels_ids"];
const ES_NOMBRE_ETIQUETA = ["label", "label_name", "etiqueta", "nombre_etiqueta", "tag", "tag_name"];

/** Los argumentos para quitarle esa etiqueta a esa conversación, o el motivo por el que no se pueden armar con el esquema de la herramienta. */
export function armarQuitarEtiquetaChat(
  h: HerramientaConEsquema,
  p: { conversacionId: number; etiquetaId: number; etiqueta: string },
): { args: Record<string, unknown> } | { error: string } {
  const props = propiedades(h);
  const llave = (opciones: string[]) => opciones.find((k) => k in props);
  const chat = llave(ES_CHAT);
  if (!chat) return { error: "El esquema de la herramienta no dice a qué chat se le quita la etiqueta." };
  const args: Record<string, unknown> = { [chat]: p.conversacionId };
  const id = llave(ES_ID_ETIQUETA);
  const ids = llave(ES_IDS_ETIQUETA);
  const nombre = llave(ES_NOMBRE_ETIQUETA);
  if (id) args[id] = p.etiquetaId;
  else if (ids) args[ids] = [p.etiquetaId];
  else if (nombre) args[nombre] = p.etiqueta;
  else return { error: "El esquema de la herramienta no dice qué etiqueta se quita." };
  return { args };
}
