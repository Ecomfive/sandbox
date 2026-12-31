/**
 * Desde dónde se marcó un chat como leído o no leído (31 dic 2026, pedido de Jhokser: una asesora vio un chat con una respuesta del cliente que no salía como pendiente, y no había
 * cómo saber si lo marcó alguien con el botón de la lista, dentro del chat o si se marcó solo). Hasta hoy solo se guardaba quién.
 *  - `chat`: el botón «Marcar como leído / no leído» dentro del chat abierto.
 *  - `lista`: el botón de una fila de la lista (Por atender o el logo de WhatsApp de Pedidos).
 *  - `masivo`: «Marcar leídos» (los de la lista que ya estaban atendidos).
 *  - `automatico`: se marcó solo al abrir el chat, porque lo único que dejó el cliente era cortesía («ok, gracias»).
 */
export const ORIGENES_DE_MARCA = ["chat", "lista", "masivo", "automatico"] as const;
export type OrigenDeMarca = (typeof ORIGENES_DE_MARCA)[number];

export const esOrigenDeMarca = (v: unknown): v is OrigenDeMarca => typeof v === "string" && (ORIGENES_DE_MARCA as readonly string[]).includes(v);

const TEXTO: Record<OrigenDeMarca, string> = {
  chat: "dentro del chat",
  lista: "con el botón de la lista",
  masivo: "con «Marcar leídos»",
  automatico: "solo, al abrir el chat (era cortesía)",
};

/** Cómo se dice en pantalla («dentro del chat»); vacío si no se guardó. */
export const textoDeOrigen = (v: string | null | undefined): string => (esOrigenDeMarca(v) ? TEXTO[v] : "");
