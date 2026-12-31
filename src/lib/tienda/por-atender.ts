// Confirmación › «Por atender» (30 nov 2026, pedido de Jhokser): los chats de WhatsApp de la tienda que esperan a una persona, primero el que lleva más tiempo. Dos listas: «Sin responder» (lo que el conector de iComfly da como
// mensajes del cliente sin contestar) y «Bot desactivado» (los chats cuyo asistente de IA se apagó desde el sistema; iComfly no informa cuáles están apagados). Lógica pura, con prueba; lo que toca la red está en `por-atender-datos.ts`.

import { motivoEnEspanol } from "./fallo-whatsapp";
import { colaTelefono, mensajesDeIcomfly, nombresCoinciden, telefonoParaIcomfly, type MensajeChat } from "./chat-tienda";

export interface ChatPorAtender {
  tiendaId: string;
  tienda: string;
  conversacion: number;
  nombre: string;
  /** El último mensaje (recortado). */
  ultimo: string;
  /** Minutos que lleva el cliente esperando respuesta; null si no espera (o no se pudo comprobar). */
  minutos: number | null;
  /** Cuándo fue ese último mensaje. */
  desde: string | null;
  botApagado: boolean;
  apagadoPor: string | null;
  apagadoEn: string | null;
  /** El bot contestó pero WhatsApp rechazó la respuesta: el cliente no recibió nada. */
  noLlego: string | null;
  /** false = de este chat con el bot apagado no se alcanzó a mirar si espera respuesta. */
  comprobado: boolean;
  /** Los 4 últimos dígitos del teléfono (para cruzarlo con su pedido); null si iComfly no lo dio. */
  cola: string | null;
  /** Cuántos mensajes del cliente esperan respuesta (0 si no espera). */
  cuenta: number;
  /** El número de pedido que aparece en la conversación («hice el pedido #45054»), solo dígitos. */
  citado?: string | null;
  /** Quién lo marcó como leído (o null): ya no está pendiente; se ve solo con «Ver también los leídos». */
  leidoPor?: string | null;
  /** Desde dónde lo marcó (`origen-marca.ts`); null si no se guardó. */
  leidoDesde?: string | null;
  /** El último mensaje del chat es del cliente (false: es nuestro o del bot; undefined: no se sabe). */
  delCliente?: boolean;
  /** Los pedidos de este cliente (por su número), para el número rojo de la lista. */
  pedidoIds?: string[];
  /** Quién lo marcó como no leído (o null): sigue en la lista hasta que alguien lo marque leído o le escriba. */
  noLeidoPor?: string | null;
  noLeidoDesde?: string | null;
  /** Quién escribió el último mensaje (lista «Todos los chats»): el cliente, la IA o una persona del equipo; null si iComfly no lo dice. */
  ultimoDe?: "cliente" | "ia" | "equipo" | null;
  /** Sin ningún pedido que se pueda unir a este chat (lista «Todos los chats»; se calcula aparte y puede faltar). */
  sinPedido?: boolean;
  /** iComfly tiene apagada la respuesta automática (la IA) de este chat. */
  iaApagada?: boolean;
  /** iComfly lo marca como «requiere una persona». */
  pideHumano?: boolean;
}

/** Lo que dice iComfly de la página de conversaciones que entregó: cuántas tiene en total, si hay más y desde dónde seguir. */
export interface PaginaChats {
  total: number | null;
  hayMas: boolean;
  siguiente: string | null;
  /** iComfly dijo que hay más páginas pero no entregó desde dónde seguir (no se puede pedir la siguiente). */
  sinCursor: boolean;
}

/** La página que entregó `listar_conversaciones_recientes`: `total`, `hay_mas` y el `siguiente` para pedir los más antiguos. */
export function paginaDe(datos: unknown): PaginaChats {
  const d = (datos ?? {}) as Record<string, unknown>;
  const siguiente = typeof d.siguiente === "string" && d.siguiente.length > 0 && d.siguiente.length <= 600 ? d.siguiente : null;
  const total = typeof d.total === "number" && Number.isFinite(d.total) && d.total >= 0 ? Math.round(d.total) : null;
  return { total, hayMas: d.hay_mas === true && siguiente !== null, siguiente, sinCursor: d.hay_mas === true && siguiente === null };
}

/**
 * Quién escribió el último mensaje según el `last_message_sender` de iComfly: «contact» es el cliente; lo que dice bot, IA o asistente, la IA; cualquier otra cosa, una persona del equipo.
 * Sin dato, null. (iComfly no documenta todos los valores: lo que no se reconoce se toma como equipo.)
 */
export function quienEscribio(remitente: unknown): "cliente" | "ia" | "equipo" | null {
  const r = typeof remitente === "string" ? remitente.trim().toLowerCase() : "";
  if (!r) return null;
  if (r === "contact" || r === "customer" || r === "client" || r === "cliente") return "cliente";
  if (/(^|[^a-z])(bot|ai|ia|assistant|asistente|automation|automatizacion|flow|flujo)([^a-z]|$)/.test(r)) return "ia";
  return "equipo";
}

export type EnEspera = Pick<ChatPorAtender, "conversacion" | "nombre" | "ultimo" | "minutos" | "desde" | "noLlego">;

type Obj = Record<string, unknown>;
const texto = (v: unknown, max = 220) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const numero = (v: unknown) => (v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const lista = (v: unknown) => (Array.isArray(v) ? (v as Obj[]) : []);
const fecha = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null);

/** Un chat de `listar_conversaciones_recientes`: lo que sirve para saber si el cliente espera y cuántos mensajes tiene sin abrir. */
export interface ChatReciente extends EnEspera {
  cola: string | null;
  sinLeer: number;
  espera: boolean;
  /** El último mensaje es del cliente. */
  delCliente: boolean;
  ultimoDe: "cliente" | "ia" | "equipo" | null;
  /** iComfly tiene apagada la respuesta automática de este chat. */
  iaApagada: boolean;
  /** iComfly lo marca como «requiere una persona». */
  pideHumano: boolean;
}

/** iComfly junta en la misma lista otros canales (Instagram, Messenger…). Sin el dato del canal, se toma como WhatsApp. */
const esDeWhatsapp = (c: Obj) => !c.platform || texto(c.platform, 20).toLowerCase() === "whatsapp";

/** Las conversaciones que iComfly dice que son de otro canal: no son «WhatsApp sin responder», aunque vengan entre los pendientes. */
export function deOtroCanal(datos: unknown): Set<number> {
  const salida = new Set<number>();
  for (const c of lista((datos as Obj | null)?.conversaciones)) {
    const id = numero(c.id);
    if (id !== null && !esDeWhatsapp(c)) salida.add(id);
  }
  return salida;
}

/**
 * Los chats recientes de WhatsApp, uno por conversación. «Espera» = iComfly lo da como pendiente de respuesta o el último mensaje es del cliente; uno sin
 * abrir que el bot ya contestó no espera a nadie.
 */
export function recientesDe(datos: unknown, ahora: number): Map<number, ChatReciente> {
  const salida = new Map<number, ChatReciente>();
  for (const c of lista((datos as Obj | null)?.conversaciones)) {
    const conversacion = numero(c.id);
    if (conversacion === null || conversacion <= 0) continue;
    if (!esDeWhatsapp(c)) continue;
    const desde = fecha(c.last_message_at);
    const delCliente = texto(c.last_message_sender, 20).toLowerCase() === "contact";
    const espera = c.pendiente_respuesta === true || delCliente;
    salida.set(conversacion, {
      conversacion,
      nombre: texto(c.display_name, 80),
      ultimo: texto(c.last_message_text),
      minutos: espera && desde ? Math.max(0, Math.round((ahora - Date.parse(desde)) / 60_000)) : null,
      desde,
      noLlego: null,
      cola: colaTelefono(texto(c.phone_number, 40)),
      sinLeer: Math.max(0, numero(c.unread_count) ?? 0),
      espera,
      delCliente,
      ultimoDe: quienEscribio(c.last_message_sender),
      iaApagada: c.respuesta_automatica_desactivada === true,
      pideHumano: (c.requerimiento_humano as Obj | null | undefined)?.activo === true,
    });
  }
  return salida;
}

/** Cuántos mensajes seguidos del cliente hay al final de un chat (`ver_conversacion_whatsapp`); las notas internas no cuentan como respuesta. */
export function sinContestar(datos: unknown): number {
  let n = 0;
  for (const m of mensajesDeIcomfly(datos).reverse()) {
    if (/note|nota/i.test(m.tipo)) continue;
    if (m.de !== "cliente") break;
    n++;
  }
  return n;
}

/** Lo que se dice para cerrar una conversación: no hay nada que responder. */
const CORTESIA = new Set(
  [
    "gracias", "gracia", "muchas", "mil", "ok", "okey", "okay", "oki", "listo", "lista", "perfecto", "perfecta", "vale", "dale", "genial", "excelente", "entendido", "enterado", "recibido",
    "bien", "bueno", "buenisimo", "claro", "de", "acuerdo", "a", "ti", "usted", "ustedes", "igual", "igualmente", "nada", "por", "todo", "dios", "te", "le", "los", "bendiga", "bendiciones",
    "bendecido", "bendecida", "hasta", "luego", "pronto", "buen", "buena", "buenas", "dia", "dias", "tarde", "tardes", "noche", "noches", "saludos", "atenta", "atento", "mi", "amor",
  ].map((p) => p),
);
const SIN_TILDES = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/**
 * ¿El mensaje es solo de cortesía («gracias», «ok», «listo», «muchas gracias», «dios le bendiga», un emoji)? Sin nada más: una pregunta o un dato («gracias, y cuándo llega») no cuenta.
 * Para no volver a poner en «sin responder» un chat que ya se atendió (11 dic 2026, pedido de Jhokser).
 */
export function esCortesia(mensaje: string | null | undefined): boolean {
  const t = SIN_TILDES(String(mensaje ?? "")).toLowerCase().trim();
  if (!t || t.length > 60) return false;
  if (/^[\p{Extended_Pictographic}\u200d\ufe0f\s!.]+$/u.test(t)) return true;
  const palabras = t.replace(/[\p{Extended_Pictographic}\u200d\ufe0f]/gu, " ").split(/[^a-z]+/).filter(Boolean);
  return palabras.length > 0 && palabras.length <= 8 && palabras.every((p) => CORTESIA.has(p)) && /gracia|ok|oki|listo|lista|perfect|vale|dale|genial|excelente|entendido|enterado|recibido|bien|bueno|claro|acuerdo|bendi|saludos|hasta|buen/.test(t);
}

/**
 * Con el chat ya marcado como leído: ¿lo que el cliente escribió **después** de la marca es solo cortesía? Se miran todos sus mensajes nuevos, no solo el último: si alguno merece
 * respuesta (una pregunta, un dato, una foto, un audio), el chat vuelve. Los nuevos son los de id mayor al último que se había visto (`mensaje`); si no se sabe, los de hora
 * posterior a la marca; y si tampoco hay hora, los del cliente seguidos al final del chat (los que esperan respuesta).
 */
export function soloCortesiaDesde(mensajes: readonly MensajeChat[], marca: { en: string | null; mensaje: number | null }): boolean {
  const delCliente = mensajes.filter((m) => m.de === "cliente" && !/note|nota/i.test(m.tipo));
  const enMs = Date.parse(marca.en ?? "");
  let nuevos: MensajeChat[];
  if (marca.mensaje !== null) nuevos = delCliente.filter((m) => m.id > marca.mensaje!);
  else if (Number.isFinite(enMs) && delCliente.every((m) => m.vistoEn && Number.isFinite(Date.parse(m.vistoEn)))) nuevos = delCliente.filter((m) => Date.parse(m.vistoEn!) > enMs);
  else {
    nuevos = [];
    for (const m of [...mensajes].reverse()) {
      if (/note|nota/i.test(m.tipo)) continue;
      if (m.de !== "cliente") break;
      nuevos.unshift(m);
    }
  }
  return nuevos.length > 0 && nuevos.every((m) => esCortesia(m.texto));
}

/** Lo que en un mensaje del cliente suena a consulta o a un pedido: un signo de pregunta o las palabras con que se pregunta, se reclama o se pide un cambio. */
const SUENA_A_CONSULTA = /cuando|cuanto|donde|cual\b|cuales|puedo|pueden|puedes|podria|podrian|podemos|quiero|queria|quisiera|necesito|necesitaria|ayuda|cambiar|cambio\b|cancelar|cancelen|anular|reclamo|problema|error\b|equivoc|garantia|devol|reembols|factura|rastre|numero de guia|no (me )?(ha )?(llego|llega|han|he recib)|no recib|todavia no|aun no|demor|tard(a|o)|urgente|molest|queja/;
export const sueleSerConsulta = (texto: string | null | undefined): boolean => {
  const t = SIN_TILDES(String(texto ?? "")).toLowerCase();
  return /[?¿]/.test(t) || SUENA_A_CONSULTA.test(t);
};

/**
 * ¿Hay algo que el cliente pidió o preguntó **antes** de esos «ok gracias» finales y que ninguna persona ha contestado? (31 dic 2026, pedido de Jhokser: leer los mensajes anteriores, no solo el último.)
 * Se miran los mensajes del cliente desde la última vez que una persona del equipo le escribió (o desde el principio del chat): si alguno es una consulta, un pedido o algo que no es texto (una foto, un
 * audio, un documento), el chat sigue pendiente aunque el bot ya haya respondido y lo último sea solo cortesía. Lo que el cliente contesta a una pregunta del bot («casa blanca cerca del súper») no cuenta.
 */
export function consultaSinPersonaAntes(mensajes: readonly MensajeChat[]): boolean {
  const reales = mensajes.filter((m) => !/note|nota/i.test(m.tipo));
  let i = reales.length - 1;
  while (i >= 0 && reales[i].de === "cliente") i--; // la cola de mensajes del cliente (los «ok gracias»)
  for (; i >= 0; i--) {
    const m = reales[i];
    if (escribioUnaPersona(m)) return false;
    if (m.de !== "cliente") continue;
    // Una foto, un audio, un video o un documento (aunque traiga un pie de foto) es algo que una persona debe ver; un sticker o una reacción no.
    if (!/^(text|button|interactive|reaction|sticker)?$/i.test(m.tipo ?? "")) return true;
    const texto = m.texto?.trim() ?? "";
    if (!esCortesia(texto) && sueleSerConsulta(texto)) return true;
  }
  return false;
}

/**
 * ¿Lo que el cliente escribió sin respuesta (sus mensajes seguidos al final del chat) es solo cortesía («ok gracias»)? Para marcar el chat como leído solo al abrirlo (16 dic 2026,
 * pedido de Jhokser): una pregunta, un dato, una foto o un audio no cuentan, ahí manda una persona. Y desde el 31 dic 2026 tampoco si, antes de esos «gracias», quedó una consulta que ninguna
 * persona respondió (aunque el bot sí): `consultaSinPersonaAntes`.
 */
export const soloCortesiaAlFinal = (mensajes: readonly MensajeChat[]): boolean => soloCortesiaDesde(mensajes, { en: null, mensaje: null }) && !consultaSinPersonaAntes(mensajes);

/**
 * ¿Alguien marcó el chat como leído y el cliente no ha vuelto a escribir? Con la hora del último mensaje se compara con la marca; sin hora, vale mientras
 * iComfly no cuente mensajes sin abrir. Un mensaje nuestro o del bot que WhatsApp no entregó (los recordatorios automáticos) no es el cliente escribiendo: no
 * vuelve a poner en la lista un chat que ya se marcó (11 dic 2026: pasaba cada vez que el flujo reintentaba y fallaba).
 */
export function yaAtendido(c: { minutos: number | null; desde: string | null; noLlego?: string | null; delCliente?: boolean }, sinLeer: number, atendidoEn: string | null | undefined, ahora: number): boolean {
  const marca = Date.parse(atendidoEn ?? "");
  if (!Number.isFinite(marca)) return false;
  if (c.noLlego && c.delCliente === false) return true;
  if (c.desde) return Date.parse(c.desde) <= marca;
  // Los minutos vienen redondeados: medio minuto de margen.
  if (c.minutos !== null) return ahora - c.minutos * 60_000 <= marca + 30_000;
  return sinLeer === 0;
}

/** Lo que se guardó de un chat marcado como no leído. */
export interface MarcaNoLeido {
  tiendaId: string;
  tienda: string;
  conversacion: number;
  por: string;
  /** Desde dónde se marcó (`origen-marca.ts`). */
  desde?: string | null;
  nombre: string | null;
  telefono: string | null;
}

/**
 * Los chats marcados como no leídos vuelven a la lista: el que ya estaba solo se señala; el que no (ya contestado o viejo) se agrega con lo que se sepa de
 * él y cuenta como un mensaje.
 */
export function conNoLeidos(chats: ChatPorAtender[], marcas: readonly MarcaNoLeido[], recientes: ReadonlyMap<string, ChatReciente>): ChatPorAtender[] {
  const llave = (c: { tiendaId: string; conversacion: number }) => `${c.tiendaId}:${c.conversacion}`;
  const porLlave = new Map(marcas.map((m) => [llave(m), m]));
  const salida = chats.map((c) => {
    const m = porLlave.get(llave(c));
    if (!m) return c;
    porLlave.delete(llave(c));
    return { ...c, noLeidoPor: m.por, noLeidoDesde: m.desde ?? null, cuenta: Math.max(1, c.cuenta) };
  });
  for (const m of porLlave.values()) {
    const r = recientes.get(llave(m));
    salida.push({
      tiendaId: m.tiendaId,
      tienda: m.tienda,
      conversacion: m.conversacion,
      nombre: r?.nombre || m.nombre || "",
      ultimo: r?.ultimo ?? "",
      minutos: null,
      desde: r?.desde ?? null,
      noLlego: null,
      cola: r?.cola ?? colaTelefono(m.telefono),
      cuenta: Math.max(1, r?.sinLeer ?? 0),
      botApagado: false,
      apagadoPor: null,
      apagadoEn: null,
      comprobado: true,
      noLeidoPor: m.por,
      noLeidoDesde: m.desde ?? null,
    });
  }
  return salida;
}

/** Los 4 últimos dígitos del teléfono que da el chat (`ver_conversacion_whatsapp`). */
export function colaDeConversacion(datos: unknown): string | null {
  return colaTelefono(texto((datos as { contacto?: Obj } | null)?.contacto?.phone_number, 40));
}

/**
 * El número de pedido que se nombra en la conversación (el más reciente), solo dígitos. Solo cuenta si lo acompaña la palabra «pedido» u «orden»: así no se
 * confunde con una casa «#12», un precio o un teléfono.
 */
export function pedidoCitado(mensajes: readonly { texto: string }[]): string | null {
  const patron = /\b(?:pedido|orden|order)\b[^\d\n]{0,20}(\d{3,7})(?!\d)/gi;
  for (const m of [...mensajes].reverse()) {
    const hallados = [...m.texto.matchAll(patron)];
    if (hallados.length) return hallados.at(-1)![1];
  }
  return null;
}

/** La llave de un chat: su tienda y su conversación. */
export const llaveDeChat = (c: { tiendaId: string; conversacion: number }) => `${c.tiendaId}:${c.conversacion}`;

export interface PedidoDeUnCliente {
  id: string;
  tiendaId: string;
  nombre: string | null;
  cola: string | null;
  /** El teléfono normalizado del cliente. */
  clave: string | null;
  fecha: string;
}

/**
 * Los pedidos del cliente de cada chat, del más reciente al más viejo. Con el número completo del chat (`clave`) manda el número: el nombre de WhatsApp no
 * suele ser el del pedido («ACD», un emoji). Sin él, los de su tienda cuyo teléfono termina en los mismos 4 dígitos y cuyo nombre comparte una palabra con
 * el del contacto. El chat sin pedidos no aparece.
 */
export function pedidosDeCadaChat(chats: readonly (Pick<ChatPorAtender, "tiendaId" | "conversacion" | "cola" | "nombre"> & { clave?: string | null })[], pedidos: readonly PedidoDeUnCliente[]): Map<string, string[]> {
  const porClave = new Map<string, string[]>();
  const porCola = new Map<string, PedidoDeUnCliente[]>();
  for (const p of [...pedidos].sort((a, b) => b.fecha.localeCompare(a.fecha))) {
    if (p.clave) porClave.set(`${p.tiendaId}:${p.clave}`, [...(porClave.get(`${p.tiendaId}:${p.clave}`) ?? []), p.id]);
    if (p.cola) porCola.set(`${p.tiendaId}:${p.cola}`, [...(porCola.get(`${p.tiendaId}:${p.cola}`) ?? []), p]);
  }
  const salida = new Map<string, string[]>();
  for (const c of chats) {
    const suyos = c.clave
      ? (porClave.get(`${c.tiendaId}:${c.clave}`) ?? [])
      : c.cola
        ? (porCola.get(`${c.tiendaId}:${c.cola}`) ?? []).filter((p) => nombresCoinciden(p.nombre, c.nombre)).map((p) => p.id)
        : [];
    if (suyos.length) salida.set(llaveDeChat(c), [...new Set(suyos)]);
  }
  return salida;
}

/**
 * Los pendientes viejos no vienen en las recientes y iComfly no dice su canal. Comprobado el 3 dic 2026 en las tres tiendas: 287 chats de WhatsApp, todos con
 * número completo; los 13 sin número eran de Instagram o Facebook. Así que sale el que se abrió, no trae número (`sinNumero`) y las recientes no lo dan como
 * de WhatsApp (`deWhatsapp`). El que aún no se ha abierto se queda.
 */
export function sinOtrosCanales<T extends { tiendaId: string; conversacion: number; cola: string | null }>(chats: readonly T[], sinNumero: ReadonlySet<string>, deWhatsapp: { has(llave: string): boolean }): T[] {
  return chats.filter((c) => !!c.cola || deWhatsapp.has(llaveDeChat(c)) || !sinNumero.has(llaveDeChat(c)));
}

/** Los más antiguos primero (los que no esperan, al final; entre ellos, el apagado más reciente arriba). */
export function ordenarPorEspera<T extends { minutos: number | null; apagadoEn?: string | null }>(chats: readonly T[]): T[] {
  return [...chats].sort((a, b) => {
    if (a.minutos === null && b.minutos === null) return (b.apagadoEn ?? "").localeCompare(a.apagadoEn ?? "");
    if (a.minutos === null) return 1;
    if (b.minutos === null) return -1;
    return b.minutos - a.minutos;
  });
}

/**
 * «Sin responder» = todo chat que espera a una persona: lo que iComfly cuenta como pendiente más los chats con el bot desactivado cuyo último mensaje es del
 * cliente y nadie contestó (iComfly no siempre los cuenta, 2 dic 2026). Sin repetir ninguno y del que más lleva esperando al que menos.
 */
export function unirEnEspera<T extends { tiendaId: string; conversacion: number; minutos: number | null; apagadoEn?: string | null }>(sinResponder: readonly T[], botApagado: readonly T[]): T[] {
  const llave = (c: { tiendaId: string; conversacion: number }) => `${c.tiendaId}:${c.conversacion}`;
  const ya = new Set(sinResponder.map(llave));
  return ordenarPorEspera([...sinResponder, ...botApagado.filter((c) => c.minutos !== null && !ya.has(llave(c)))]);
}

/**
 * Lo que responde `mensajes_sin_responder`: los pendientes y las respuestas que no llegaron (una sola fila por conversación). `total` es el que dice iComfly,
 * sin los de otro canal (`otros`, o el que el mismo pendiente diga).
 */
export function sinResponderDe(datos: unknown, otros: ReadonlySet<number> = new Set()): { total: number; entregados: number; chats: EnEspera[] } {
  const d = (datos ?? {}) as Obj;
  const porId = new Map<number, EnEspera>();
  const deWhatsapp = (m: Obj) => esDeWhatsapp(m) && !otros.has(numero(m.conversation_id) ?? 0);
  const anota = (m: Obj, noLlego: string | null) => {
    const conversacion = numero(m.conversation_id);
    if (conversacion === null || conversacion <= 0 || !deWhatsapp(m)) return;
    const antes = porId.get(conversacion);
    const minutos = numero(m.minutos_sin_respuesta);
    porId.set(conversacion, {
      conversacion,
      nombre: antes?.nombre || texto(m.display_name, 80),
      ultimo: antes?.ultimo || texto(m.ultimo_mensaje),
      minutos: antes?.minutos ?? (minutos === null ? null : Math.max(0, Math.round(minutos))),
      desde: antes?.desde ?? fecha(m.last_message_at),
      noLlego: noLlego ?? antes?.noLlego ?? null,
    });
  };
  for (const m of lista(d.pendientes)) anota(m, null);
  for (const m of lista(d.respuestas_que_no_llegaron)) anota(m, motivoEnEspanol(null, texto(m.motivo_del_fallo, 160) || null) ?? "WhatsApp rechazó la respuesta.");
  const chats = ordenarPorEspera([...porId.values()]);
  const todos = lista(d.pendientes);
  const entregados = todos.filter(deWhatsapp).length;
  const fuera = todos.length - entregados;
  return { total: Math.max((numero(d.total) ?? 0) - fuera, entregados), entregados, chats };
}

/** Por qué no llegó la respuesta de un chat, según `mensajes_sin_responder`; null si no está en la lista o no lo dice. */
export function motivoDeNoLlegada(datos: unknown, conversacion: number): string | null {
  const suyas = lista((datos as Obj | null)?.respuestas_que_no_llegaron).filter((m) => numero(m.conversation_id) === conversacion);
  const razon = suyas.map((m) => texto(m.motivo_del_fallo, 300)).filter(Boolean).pop();
  return razon ? motivoEnEspanol(null, razon) : null;
}

/** Lo último de un chat, según `ver_conversacion_whatsapp`: si el último mensaje es del cliente, cuánto lleva esperando. */
export function ultimoDeConversacion(datos: unknown, ahora: number): Pick<ChatPorAtender, "nombre" | "ultimo" | "minutos" | "desde"> {
  const d = (datos ?? {}) as Obj;
  const m = lista(d.mensajes)
    .filter((x) => numero(x.id) !== null)
    .sort((a, b) => numero(b.id)! - numero(a.id)!)[0];
  const desde = fecha(m?.created_at);
  const delCliente = m?.direction === "inbound";
  return {
    nombre: texto((d.contacto as Obj | undefined)?.display_name, 80),
    ultimo: texto(m?.content),
    minutos: delCliente && desde ? Math.max(0, Math.floor((ahora - Date.parse(desde)) / 60_000)) : null,
    desde,
  };
}

/** El teléfono completo de un contacto, listo para escribirle; null si iComfly lo da oculto («•••1958») o no parece un número. */
export function telefonoCompleto(telefono: string | null | undefined, codigoPais: string): string | null {
  const t = String(telefono ?? "").trim();
  if (!t || !/^[+\d\s().-]+$/.test(t)) return null;
  const limpio = telefonoParaIcomfly(t, codigoPais);
  return limpio && limpio.length >= 10 ? limpio : null;
}

/** «12 min», «5 h», «3 d 4 h». */
export function textoEspera(minutos: number): string {
  if (minutos < 60) return `${minutos} min`;
  const h = Math.floor(minutos / 60);
  if (h < 24) return `${h} h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} d ${h % 24} h` : `${d} d`;
}

/** Cuánto aprieta la espera: pasada una hora, atención; pasadas 24 (WhatsApp ya solo deja mandar plantillas), urgente. */
export const urgenciaDeEspera = (minutos: number | null): "urgente" | "atencion" | "normal" => (minutos === null ? "normal" : minutos >= 1440 ? "urgente" : minutos >= 60 ? "atencion" : "normal");

/** Quien escribe un envío automático del sistema (guías, Confirmación con IA…) no es una persona del equipo. */
const AUTOR_AUTOMATICO = /^(sistema\b|confirmaci[oó]n con ia)/i;

/** ¿Este mensaje lo escribió una persona del equipo (desde el sistema o directo en iComfly)? El bot, un flujo y los envíos automáticos no cuentan; sin saber quién lo escribió, tampoco. */
export function escribioUnaPersona(m: Pick<MensajeChat, "de" | "autor" | "origenSinNombre">): boolean {
  if (m.de === "cliente") return false;
  if (m.autor) return !AUTOR_AUTOMATICO.test(m.autor.trim());
  return m.origenSinNombre === "persona";
}

/**
 * ¿Se puede marcar este chat como leído sin que lo mire una persona? (28 dic 2026, pedido de Jhokser: Kenku tenía chats «sin responder» que eran solo un «Ok» o un «Gracias».)
 * Solo cuando **una persona del equipo** fue la última en responderle al cliente: su último mensaje es de una persona y llegó, o lo último del cliente, seguido, es solo cortesía y antes le había
 * respondido una persona. Un chat que solo atendió el bot («solo_bot») **no se marca** (28 dic 2026, aviso del equipo: el bot dice «la modificación ya quedó lista» y a veces no lo está; alguien tiene
 * que verlo). Tampoco con una pregunta, un dato, una foto o un audio sin responder, ni con una respuesta nuestra que WhatsApp rechazó.
 */
export function decidirMarcarLeido(mensajes: readonly MensajeChat[]): "marcar" | "pide_persona" | "solo_bot" | "sin_mensajes" {
  const reales = mensajes.filter((m) => !/note|nota/i.test(m.tipo));
  const ultimo = reales.at(-1);
  if (!ultimo) return "sin_mensajes";
  if (ultimo.de === "cliente") {
    if (!soloCortesiaAlFinal(mensajes)) return "pide_persona";
    // Lo último que se le dijo antes de esos mensajes del cliente: si fue el bot, nadie lo ha visto.
    let i = reales.length - 1;
    while (i >= 0 && reales[i].de === "cliente") i--;
    return i >= 0 && !escribioUnaPersona(reales[i]) ? "solo_bot" : "marcar";
  }
  if (/fail/i.test(ultimo.estado ?? "") || ultimo.fallo) return "pide_persona";
  return escribioUnaPersona(ultimo) ? "marcar" : "solo_bot";
}
