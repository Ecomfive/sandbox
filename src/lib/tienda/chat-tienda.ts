// Chat de WhatsApp del cliente de tienda con iComfly (13 nov 2026): lo que viene del conector de iComfly, ordenado y con nombres nuestros. Sin red ni base, con prueba
// (`chat-tienda.test.ts`). La lectura y los envíos están en `chat-tienda-datos.ts`.

export type QuienChat = "cliente" | "bot" | "equipo";

export interface MensajeChat {
  id: number;
  conversacionId: number | null;
  de: QuienChat;
  /** text, template, image, audio, video, document… */
  tipo: string;
  texto: string;
  /** sent, delivered, read, failed… */
  estado: string | null;
  mediaUrl: string | null;
  mediaTipo: string | null;
  transcripcion: string | null;
  /** Cuándo se envió o recibió (si iComfly lo da o si lo vio el sistema); null si no se sabe. */
  vistoEn: string | null;
  /**
   * La hora es la de la primera vez que el sistema vio el mensaje, no la de iComfly (9 dic 2026): si nadie abrió el chat mientras tanto, el mensaje pudo llegar mucho antes
   * (un mensaje del 7 de diciembre visto el 9 salía «del 9» y la ventana de 24 h salía abierta sin estarlo).
   */
  aprox?: boolean;
  /** Con hora aproximada: lo último que se sabía del chat antes de verlo (el mensaje llegó después de esto). */
  desde?: string | null;
  /** Quién del equipo lo mandó desde el sistema. */
  autor: string | null;
  /** Reacción con emoji (si existe en iComfly o se acaba de poner). */
  reaccion?: string | null;
}

type Obj = Record<string, unknown>;
const txt = (v: unknown) =>
  typeof v === "string" ? v : v == null ? "" : String(v);
const entero = (v: unknown) =>
  Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : null;

/** De quién es un mensaje de iComfly: lo que entra es del cliente; lo que sale, del bot o de una persona. */
export function quienDe(m: {
  direction?: unknown;
  sender_type?: unknown;
}): QuienChat {
  if (txt(m.direction) === "inbound") return "cliente";
  const s = txt(m.sender_type).toLowerCase();
  return s === "bot" ||
    s === "ai" ||
    s === "assistant" ||
    s === "flow" ||
    s === "system" ||
    s === "automation"
    ? "bot"
    : "equipo";
}

const textoSolo = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const fechaIso = (v: unknown) =>
  typeof v === "string" && v.trim() && !Number.isNaN(Date.parse(v)) ? v.trim() : null;

function extraerReaccion(m: Obj): string | null {
  const directa = textoSolo(m.reaccion ?? m.reaction);
  if (directa) return directa;
  const lista = Array.isArray(m.reacciones)
    ? m.reacciones
    : Array.isArray(m.reactions)
      ? m.reactions
      : null;
  if (!lista?.length) return null;
  const ultima = lista[lista.length - 1];
  if (typeof ultima === "string") return ultima.trim() || null;
  if (ultima && typeof ultima === "object") {
    return textoSolo((ultima as Obj).emoji ?? (ultima as Obj).reaction ?? (ultima as Obj).reaccion) || null;
  }
  return null;
}

/** Los mensajes de `ver_conversacion_whatsapp`, del más viejo al más nuevo (por su id). */
export function mensajesDeIcomfly(datos: unknown): MensajeChat[] {
  const lista = Array.isArray((datos as { mensajes?: unknown })?.mensajes)
    ? ((datos as { mensajes: unknown[] }).mensajes as Obj[])
    : [];
  return lista
    .filter((m) => entero(m.id) !== null)
    .map((m) => {
      const fecha =
        fechaIso(m.created_at) ??
        fechaIso(m.timestamp) ??
        fechaIso(m.sent_at) ??
        fechaIso(m.fecha) ??
        fechaIso(m.enviado_en);
      return {
        id: entero(m.id)!,
        conversacionId: entero(m.conversation_id),
        de: quienDe(m),
        tipo: txt(m.message_type) || "text",
        texto: txt(m.content),
        estado: txt(m.status) || null,
        mediaUrl: txt(m.media_url) || null,
        mediaTipo: txt(m.media_type) || null,
        transcripcion: txt(m.transcripcion) || null,
        vistoEn: fecha,
        autor: null,
        reaccion: extraerReaccion(m),
      };
    })
    .sort((a, b) => a.id - b.id);
}

/**
 * Les pone a los mensajes quién los mandó y su reacción guardada, y la hora: **la de iComfly manda** y, si no la da, la de cuando el sistema vio el mensaje (o la de cuando lo mandó una persona desde aquí,
 * que sí es exacta). Una hora «de cuando se vio» queda marcada como aproximada y con lo último que se sabía antes de verlo.
 */
export function conLoNuestro(
  mensajes: MensajeChat[],
  nuestros: Map<number, { vistoEn: string | null; autor: string | null; reaccion?: string | null }>,
): MensajeChat[] {
  const unidos = mensajes.map((m) => {
    const n = nuestros.get(m.id);
    if (!n) return m;
    const deIcomfly = m.vistoEn;
    return {
      ...m,
      vistoEn: deIcomfly || n.vistoEn || null,
      aprox: !deIcomfly && !!n.vistoEn && n.autor === null,
      autor: n.autor,
      reaccion: m.reaccion ?? n.reaccion ?? null,
    };
  });
  return unidos.map((m) => {
    if (!m.aprox || !m.vistoEn) return m;
    const t = Date.parse(m.vistoEn);
    let cota: number | null = null;
    for (const o of unidos) {
      if (o.id >= m.id || !o.vistoEn) continue;
      const to = Date.parse(o.vistoEn);
      if (Number.isFinite(to) && to < t && (cota === null || to > cota)) cota = to;
    }
    return { ...m, desde: cota === null ? null : new Date(cota).toISOString() };
  });
}

/** El código de país para WhatsApp (Panamá 507, Costa Rica 506…). */
const PREFIJO: Record<string, string> = {
  PA: "507",
  CR: "506",
  MX: "52",
  CO: "57",
  HN: "504",
  GT: "502",
  SV: "503",
  NI: "505",
  EC: "593",
  VE: "58",
};

/**
 * El teléfono como lo pide iComfly: solo dígitos, con el código del país («50768481958»). Un número local de Panamá o Costa Rica (8 dígitos) toma el código
 * del país del pedido; uno que ya trae el código se deja. null si no parece un teléfono.
 */
export function telefonoParaIcomfly(
  telefono: string | null | undefined,
  codigoPais: string,
): string | null {
  let d = String(telefono ?? "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length < 7) return null;
  const prefijo = PREFIJO[codigoPais.toUpperCase()] ?? "";
  if (prefijo && d.startsWith(prefijo) && d.length > prefijo.length + 6)
    return d;
  if (prefijo && (d.length === 7 || d.length === 8)) return `${prefijo}${d}`;
  return d.length >= 10 ? d : null;
}

/** Los 4 últimos dígitos de un teléfono (el del pedido, o el oculto de iComfly: «•••••••5732»); null si no tiene. */
export function colaTelefono(v: string | null | undefined): string | null {
  const d = String(v ?? "").replace(/\D/g, "");
  return d.length >= 4 ? d.slice(-4) : null;
}

const palabras = (t: string | null | undefined) =>
  new Set(
    String(t ?? "")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length >= 3),
  );

/** Un chat con mensajes sin responder: los 4 dígitos que deja ver iComfly, el nombre del contacto, cuántos son y de qué tienda es. */
export interface ChatPendiente {
  cola: string | null;
  nombre: string;
  cuenta: number;
  tiendaId?: string;
  /** Los pedidos de ese cliente, si el servidor los encontró por su número. */
  pedidoIds?: string[];
}

/**
 * El numerito rojo de WhatsApp de cada pedido de la lista: cuántos mensajes del cliente esperan respuesta. iComfly da el número oculto, así que un chat va
 * con los pedidos (de su tienda) cuyo teléfono termina en esos 4 dígitos Y cuyo cliente comparte una palabra del nombre con el contacto (Hernán: que
 * coincidan los dos). Si el nombre no coincide («prd», «🙂»), ninguno. Un mismo cliente con varios pedidos lo lleva en todos.
 */
export function pendientesPorPedido(filas: { id: string; cliente: string | null; colaTel?: string | null; tiendaId?: string }[], chats: ChatPendiente[]): Record<string, number> {
  const porCola = new Map<string, { id: string; cliente: string | null; tiendaId?: string }[]>();
  for (const f of filas) if (f.colaTel) porCola.set(f.colaTel, [...(porCola.get(f.colaTel) ?? []), f]);
  const res: Record<string, number> = {};
  const enPantalla = new Set(filas.map((f) => f.id));
  for (const ch of chats) {
    if (ch.cuenta <= 0) continue;
    // Encontrados por el número completo: esos y ya, sin mirar el nombre.
    if (ch.pedidoIds?.length) {
      for (const id of ch.pedidoIds) if (enPantalla.has(id)) res[id] = Math.max(res[id] ?? 0, ch.cuenta);
      continue;
    }
    if (!ch.cola) continue;
    const delContacto = palabras(ch.nombre);
    if (!delContacto.size) continue;
    for (const f of porCola.get(ch.cola) ?? [])
      if ((!ch.tiendaId || !f.tiendaId || ch.tiendaId === f.tiendaId) && [...palabras(f.cliente)].some((w) => delContacto.has(w))) res[f.id] = Math.max(res[f.id] ?? 0, ch.cuenta);
  }
  return res;
}

/** ¿Los dos nombres comparten una palabra (de 3 letras o más, sin acentos)? Para no confundir dos clientes con los mismos 4 últimos dígitos. */
export function nombresCoinciden(a: string | null | undefined, b: string | null | undefined): boolean {
  const otras = palabras(b);
  return [...palabras(a)].some((w) => otras.has(w));
}

const HORA = 3_600_000;
const DIA = 24 * HORA;

/** Un mensaje nuestro que no es plantilla y que iComfly marcó como fallido: WhatsApp lo rechazó (lo normal, por pasar las 24 h). */
const fallido = (m: MensajeChat) => m.de !== "cliente" && m.tipo.toLowerCase() !== "template" && /^(failed|error|undelivered)$/i.test(m.estado ?? "");

/**
 * La ventana de 24 horas de WhatsApp: dentro de ella se escribe libre; fuera, solo plantillas. Se decide con lo que se sabe del último mensaje del cliente:
 * - Si iComfly dio su hora, esa manda.
 * - Si no, se usa la de cuando lo vio el sistema, pero esa puede ser tarde (9 dic 2026: un mensaje del 7 visto el 9). Si entre lo último que se sabía del chat y ese momento pasó más de una hora y desde lo
 *   último que se sabía ya van 24 h, no se puede afirmar que siga abierta: «sin_saber».
 * - Si después de él se mandó algo que no es plantilla y iComfly lo marcó fallido, WhatsApp ya dijo que está cerrada.
 * Sin hora de ningún lado, «sin_saber» (se deja escribir y, si WhatsApp lo rechaza, el chat se cierra solo).
 */
export function ventana24(
  mensajes: MensajeChat[],
  ahora: number,
): "abierta" | "cerrada" | "sin_saber" {
  const ultimo = [...mensajes].reverse().find((m) => m.de === "cliente");
  if (!ultimo) return "cerrada";
  if (mensajes.some((m) => m.id > ultimo.id && fallido(m))) return "cerrada";
  if (!ultimo.vistoEn) return "sin_saber";
  const t = Date.parse(ultimo.vistoEn);
  if (!Number.isFinite(t)) return "sin_saber";
  if (ahora - t >= DIA) return "cerrada";
  if (ultimo.aprox) {
    // Algo posterior con hora exacta (iComfly o nosotros) dice hasta cuándo pudo llegar.
    const techos = mensajes.filter((m) => m.id > ultimo.id && !m.aprox && m.vistoEn).map((m) => Date.parse(m.vistoEn!)).filter(Number.isFinite);
    if (techos.length && ahora - Math.min(...techos) >= DIA) return "cerrada";
    const d = ultimo.desde ? Date.parse(ultimo.desde) : NaN;
    if (Number.isFinite(d) && t - d > HORA && ahora - d >= DIA) return "sin_saber";
  }
  return "abierta";
}

/** Si un error de iComfly al mandar texto es por la ventana de 24 h (entonces hace falta una plantilla). */
export const esErrorDeVentana = (error: string) =>
  /24 ?h|ventana|window|re-?engagement|131047|fuera de la ventana|plantilla/i.test(
    error,
  );

/** Las variables de una plantilla ({{1}}, {{2}}…) en orden, sin repetir. */
export function variablesDePlantilla(cuerpo: string): number[] {
  return [
    ...new Set(
      [...cuerpo.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1])),
    ),
  ].sort((a, b) => a - b);
}

/** El cuerpo de una plantilla con sus variables puestas (lo que verá el cliente). */
export function rellenarPlantilla(cuerpo: string, valores: string[]): string {
  return cuerpo.replace(
    /\{\{\s*(\d+)\s*\}\}/g,
    (_, n) => valores[Number(n) - 1] || `{{${n}}}`,
  );
}

/** ¿Es la plantilla «personalizada» / «personalizado» donde el asesor escribe un mensaje libre? */
export const esPlantillaPersonalizada = (p: { nombre: string } | null | undefined): boolean =>
  !!p && /^personalizad[ao]/i.test(p.nombre.trim());

/** Encuentra la plantilla «personalizada» (o «personalizado») aprobada dentro de una lista. */
export function buscarPlantillaPersonalizada<T extends { nombre: string }>(lista: readonly T[]): T | null {
  return (
    lista.find((p) => /^personalizad[ao]$/i.test(p.nombre.trim())) ??
    lista.find((p) => esPlantillaPersonalizada(p)) ??
    null
  );
}
