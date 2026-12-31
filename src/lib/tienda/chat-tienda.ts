// Chat de WhatsApp del cliente de tienda con iComfly (13 nov 2026): lo que viene del conector de iComfly, ordenado y con nombres nuestros. Sin red ni base, con prueba
// (`chat-tienda.test.ts`). La lectura y los envíos están en `chat-tienda-datos.ts`.

import { motivoDeFallo } from "./fallo-whatsapp";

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
  /** De un mensaje nuestro que no salió: por qué (null si no se sabe). Sin este campo, el mensaje no falló. */
  fallo?: string | null;
  mediaUrl: string | null;
  mediaTipo: string | null;
  transcripcion: string | null;
  /** Cuándo se envió o recibió (si iComfly lo da o si lo vio el sistema); null si no se sabe. */
  vistoEn: string | null;
  /**
   * La hora es la de la primera vez que el sistema vio el mensaje, no la de iComfly (9 dic 2026): si nadie abrió el chat mientras tanto, el mensaje pudo llegar mucho antes
   * (un mensaje del 7 de diciembre visto el 9 salía «del 9» y la ventana de 24 h salía abierta sin estarlo). Con una hora así no se decide la ventana.
   */
  aprox?: boolean;
  /** Quién del equipo lo mandó: desde el sistema (lo anotamos nosotros) o, si lo escribió directo en iComfly, la persona que iComfly dice (cruzada con nuestros usuarios). */
  autor: string | null;
  /** De dónde sale `autor`: «sistema» = lo mandó desde aquí; «icomfly» = lo escribió directo en iComfly. */
  autorDesde?: "sistema" | "icomfly";
  /**
   * De un mensaje del equipo sin nombre: «flujo» si dice lo mismo que el texto de un flujo de iComfly de la tienda, «persona» si no coincide con ninguno (lo escribió alguien en el panel de iComfly).
   * Sin dato (undefined) si todavía no se leyeron los flujos o no es un texto.
   */
  origenSinNombre?: "flujo" | "persona";
  /** Lo que iComfly dice de quién escribió un mensaje del equipo, tal cual (todavía sin cruzar con nuestros usuarios). */
  remitente?: RemitenteIcomfly | null;
}

/** La persona que iComfly marca como autora de un mensaje del equipo: su nombre o su correo, según lo que traiga. */
export interface RemitenteIcomfly {
  nombre: string | null;
  email: string | null;
}

type Obj = Record<string, unknown>;
const txt = (v: unknown) =>
  typeof v === "string" ? v : v == null ? "" : String(v);
const entero = (v: unknown) =>
  Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : null;

/**
 * Una plantilla de WhatsApp. iComfly la marca siempre como del bot (`sender_type = bot`), la haya mandado un flujo o una persona desde su panel (31 dic 2026, un caso en Oferfy: una
 * plantilla de cortesía la mandó una persona desde iComfly y aquí decía «Bot»). El conector no dice quién: solo el panel de iComfly lo muestra («Enviada por…»).
 */
export const esPlantilla = (m: { tipo: string }) => /^(template|hsm|plantilla)$/i.test(m.tipo);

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

/** Las llaves donde iComfly puede decir quién escribió un mensaje (no se conoce su forma exacta: se prueban estas, de la más precisa a la más general). */
const LLAVES_DE_NOMBRE = [
  "sender_name",
  "created_by_name",
  "sent_by_user_name",
  "enviado_por",
  "respondido_por",
  "agent_name",
  "user_name",
  "sent_by_name",
  "author_name",
  "operator_name",
  "advisor_name",
  "asesor_nombre",
  "responder_name",
  "sent_by",
  "sender",
  "agent",
  "user",
  "author",
  "operator",
  "advisor",
  "asesor",
  "created_by",
  "responder",
  "staff",
] as const;
const LLAVES_DE_CORREO = ["sender_email", "agent_email", "user_email", "sent_by_email", "author_email", "operator_email", "advisor_email"] as const;
/** Una palabra de rol («bot», «agent»…) no es el nombre de una persona. */
const ES_UN_ROL = /^(bot|ai|ia|api|agent|agente|user|usuario|human|humano|system|sistema|contact|contacto|customer|cliente|assistant|asistente|flow|flujo|automation|automatizacion|admin|operator|staff|equipo|team|me|you)$/i;

/** Un nombre o un correo suelto: texto limpio, que no sea un rol ni un número de id. */
function textoDePersona(v: unknown): RemitenteIcomfly | null {
  const t = txt(v).replace(/\s+/g, " ").trim().slice(0, 120);
  if (!t || ES_UN_ROL.test(t) || /^\d+$/.test(t)) return null;
  return t.includes("@") ? { nombre: null, email: t.toLowerCase() } : { nombre: t, email: null };
}

/**
 * Quién escribió un mensaje del equipo según iComfly (la persona que lo mandó desde su panel, no el bot). Busca un nombre o un correo en los campos habituales, sea un texto o un objeto
 * `{ name, email }`. null si iComfly no dice quién fue.
 */
export function remitenteDeIcomfly(m: Obj): RemitenteIcomfly | null {
  let nombre: string | null = null;
  let email: string | null = null;
  const sumar = (r: RemitenteIcomfly | null) => {
    if (!r) return;
    nombre ??= r.nombre;
    email ??= r.email;
  };
  for (const llave of LLAVES_DE_NOMBRE) {
    const v = m[llave];
    if (v && typeof v === "object" && !Array.isArray(v)) {
      const o = v as Obj;
      sumar(textoDePersona(o.full_name ?? o.name ?? o.display_name ?? o.nombre ?? o.username));
      sumar(textoDePersona(o.email ?? o.correo));
    } else sumar(textoDePersona(v));
    if (nombre) break;
  }
  for (const llave of LLAVES_DE_CORREO) {
    sumar(textoDePersona(m[llave]));
    if (email) break;
  }
  return nombre || email ? { nombre, email } : null;
}

/** Una persona de nuestro sistema (para reconocer a quien iComfly dice que escribió). */
export interface PersonaDelSistema {
  nombre: string | null;
  email: string | null;
}

const sinAcentos = (t: string) =>
  t
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * Cruza lo que dice iComfly con nuestros usuarios: primero por correo, después por nombre (igual, o todas las palabras del más corto dentro del más largo, solo si una sola persona coincide).
 * Si no es de nuestro sistema, devuelve el nombre tal como lo dice iComfly (o la parte local del correo).
 */
export function personaDelRemitente(r: RemitenteIcomfly, personas: PersonaDelSistema[]): { nombre: string; delSistema: boolean } | null {
  if (r.email) {
    const p = personas.find((x) => x.email && x.email.trim().toLowerCase() === r.email);
    if (p) return { nombre: p.nombre?.trim() || r.email.split("@")[0], delSistema: true };
  }
  if (r.nombre) {
    const buscado = sinAcentos(r.nombre);
    const palabrasBuscado = buscado.split(" ").filter(Boolean);
    const iguales = personas.filter((p) => p.nombre && sinAcentos(p.nombre) === buscado);
    const candidatas =
      iguales.length === 1
        ? iguales
        : personas.filter((p) => {
            if (!p.nombre) return false;
            const palabrasP = sinAcentos(p.nombre).split(" ").filter(Boolean);
            const [corto, largo] = palabrasBuscado.length <= palabrasP.length ? [palabrasBuscado, palabrasP] : [palabrasP, palabrasBuscado];
            // Una sola palabra (un primer nombre) solo vale como primera palabra del otro; con más, todas tienen que estar.
            return corto.length === 1 ? largo[0] === corto[0] : corto.every((w) => largo.includes(w));
          });
    if (candidatas.length === 1) return { nombre: candidatas[0].nombre!.trim(), delSistema: true };
    return { nombre: r.nombre, delSistema: false };
  }
  return r.email ? { nombre: r.email.split("@")[0], delSistema: false } : null;
}

/**
 * A los mensajes del equipo que nadie anotó desde el sistema les pone la persona que iComfly dice que los escribió (cruzada con nuestros usuarios). Quita `remitente` de todos: el correo
 * de iComfly se queda en el servidor y al navegador solo llega el nombre.
 */
export function conRemitentes(mensajes: MensajeChat[], personas: PersonaDelSistema[]): MensajeChat[] {
  return mensajes.map((m) => {
    const { remitente, ...resto } = m;
    if ((m.de !== "equipo" && !(m.de === "bot" && esPlantilla(m))) || m.autor || !remitente) return resto;
    const p = personaDelRemitente(remitente, personas);
    return p ? { ...resto, autor: p.nombre, autorDesde: "icomfly" as const } : resto;
  });
}

const fechaIso = (v: unknown) =>
  typeof v === "string" && v.trim() && !Number.isNaN(Date.parse(v)) ? v.trim() : null;

export const SIN_MOTIVO = "iComfly no dio el motivo: míralo en su chat.";

/**
 * A cada mensaje que no salió, su razón: la que traiga, la que ya se había visto (`sabidos`, por id) o, solo al último, la que iComfly dice ahora (`delUltimo`).
 * El último sin razón lo dice; los anteriores sin razón se quedan en «no salió».
 */
export function ponerMotivos(mensajes: MensajeChat[], sabidos: Record<string, string>, delUltimo: string | null): MensajeChat[] {
  const ultimo = [...mensajes].reverse().find((m) => m.fallo !== undefined)?.id;
  return mensajes.map((m) =>
    m.fallo === undefined ? m : { ...m, fallo: m.fallo ?? sabidos[m.id] ?? (m.id === ultimo ? (delUltimo ?? SIN_MOTIVO) : null) },
  );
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
      const de = quienDe(m);
      const noSalio = de !== "cliente" && /^(failed|error|undelivered)$/i.test(txt(m.status));
      const motivo = noSalio ? motivoDeFallo(m) : null;
      return {
        id: entero(m.id)!,
        conversacionId: entero(m.conversation_id),
        de,
        tipo: txt(m.message_type) || "text",
        texto: txt(m.content),
        estado: txt(m.status) || null,
        mediaUrl: txt(m.media_url) || null,
        mediaTipo: txt(m.media_type) || null,
        transcripcion: txt(m.transcripcion) || null,
        vistoEn: fecha,
        autor: null,
        // Solo de lo que escribió una persona (no el bot): quién dice iComfly que fue. Una plantilla viene como del bot aunque la mande una persona: si iComfly algún día trae el nombre, se lee.
        ...(de === "equipo" || (de === "bot" && /^(template|hsm|plantilla)$/i.test(txt(m.message_type))) ? { remitente: remitenteDeIcomfly(m) } : {}),
        ...(noSalio ? { fallo: motivo } : {}),
      };
    })
    .sort((a, b) => a.id - b.id);
}

/**
 * Les pone a los mensajes quién los mandó y la hora: **la de iComfly manda** y, si no la da, la de cuando el sistema vio el mensaje (o la de cuando lo mandó una persona desde aquí,
 * que sí es exacta). Una hora «de cuando se vio» queda marcada como aproximada y con lo último que se sabía antes de verlo.
 */
export function conLoNuestro(
  mensajes: MensajeChat[],
  nuestros: Map<number, { vistoEn: string | null; autor: string | null }>,
): MensajeChat[] {
  return mensajes.map((m) => {
    const n = nuestros.get(m.id);
    if (!n) return m;
    const deIcomfly = m.vistoEn;
    return {
      ...m,
      vistoEn: deIcomfly || n.vistoEn || null,
      aprox: !deIcomfly && !!n.vistoEn && n.autor === null,
      autor: n.autor,
      ...(n.autor ? { autorDesde: "sistema" as const } : {}),
    };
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

const DIA = 24 * 3_600_000;

/**
 * Cómo quedó en el chat el WhatsApp de una guía (10 dic 2026, pedido de Hernán): iComfly acepta el mensaje escrito aunque ya pasaron las 24 h y WhatsApp lo rechaza después («no salió»), así que no basta
 * mirar la respuesta al enviar. `fallido`: lo que se mandó con ese número de guía quedó rechazado; `ok`: algún mensaje con la guía (texto o plantilla) salió; `sin_mensaje`: no se ve ninguno.
 */
export function avisoDeGuia(mensajes: MensajeChat[], guia: string): "ok" | "fallido" | "sin_mensaje" {
  const suyos = mensajes.filter((m) => m.de !== "cliente" && guia && m.texto.includes(guia));
  if (!suyos.length) return "sin_mensaje";
  return suyos.some((m) => !/^(failed|error|undelivered)$/i.test(m.estado ?? "")) ? "ok" : "fallido";
}

/** Un mensaje nuestro que no es plantilla y que iComfly marcó como fallido: WhatsApp lo rechazó (lo normal, por pasar las 24 h). */
const fallido = (m: MensajeChat) => m.de !== "cliente" && m.tipo.toLowerCase() !== "template" && /^(failed|error|undelivered)$/i.test(m.estado ?? "");

/**
 * La ventana de 24 horas de WhatsApp: dentro de ella se escribe libre; fuera, solo plantillas. Solo se decide con la hora **exacta** del último mensaje del cliente (la de iComfly): si no se tiene, «sin_hora»
 * y el chat deja solo plantillas (10 dic 2026: la hora «vista por el sistema» dejó abierta una ventana que llevaba 2 días cerrada y el primer mensaje escrito no salió). Si después de ese mensaje se mandó algo que no es
 * plantilla y iComfly lo marcó fallido, WhatsApp ya dijo que está cerrada. Sin mensaje del cliente, cerrada.
 */
export function ventana24(
  mensajes: MensajeChat[],
  ahora: number,
): "abierta" | "cerrada" | "sin_hora" {
  const ultimo = [...mensajes].reverse().find((m) => m.de === "cliente");
  if (!ultimo) return "cerrada";
  if (mensajes.some((m) => m.id > ultimo.id && fallido(m))) return "cerrada";
  if (!ultimo.vistoEn || ultimo.aprox) return "sin_hora";
  const t = Date.parse(ultimo.vistoEn);
  if (!Number.isFinite(t)) return "sin_hora";
  return ahora - t < DIA ? "abierta" : "cerrada";
}

/**
 * El último mensaje del cliente tiene hora exacta y es de hace menos de 24 h, **sin mirar si algo nuestro falló** (23 dic 2026, aviso de Jhokser: con la ventana abierta, iComfly a veces
 * contestaba «pasaron más de 24 horas» y el mensaje salía al tercer intento). `ventana24` da por cerrada la ventana si un mensaje nuestro quedó fallido; aquí, para decidir si vale la pena
 * reintentar, solo importa cuándo escribió el cliente.
 */
export function ventanaAbiertaPorHora(mensajes: MensajeChat[], ahora: number): boolean {
  const ultimo = [...mensajes].reverse().find((m) => m.de === "cliente");
  if (!ultimo || !ultimo.vistoEn || ultimo.aprox) return false;
  const t = Date.parse(ultimo.vistoEn);
  return Number.isFinite(t) && ahora - t < DIA;
}

/**
 * Una falla de la conexión con iComfly que pasa sola (23 dic 2026): su servidor lento o caído (502 a 504) o que no contestó a tiempo. Son los textos de `llamar` (`icomfly.ts`); un error que
 * dice otra cosa (teléfono no válido, ventana, límite de seguridad) no es de este tipo.
 */
export const esFallaPasajeraDeIcomfly = (error: string | null | undefined) => /est[aá] lento o ca[ií]do|tard[oó] demasiado en responder/i.test(error ?? "");

const sinAdornos = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();

/**
 * Si un texto que se mandó y dio error en realidad salió (23 dic 2026): antes de volver a mandarlo tras una falla pasajera, se mira la conversación. Cuenta como «salió» un mensaje nuestro (no del
 * cliente) con el mismo texto que no esté fallido y que se haya visto desde `desde` (ms); sin hora no se sabe, y entonces se da por salido: mandar dos veces el mismo mensaje es peor que no reintentar.
 */
export function yaSalioElMensaje(mensajes: MensajeChat[], texto: string, desde: number): boolean {
  const buscado = sinAdornos(texto);
  return mensajes
    .slice(-8)
    .some((m) => m.de !== "cliente" && m.tipo.toLowerCase() === "text" && !/^(failed|error|undelivered)$/i.test(m.estado ?? "") && sinAdornos(m.texto) === buscado && (!m.vistoEn || !Number.isFinite(Date.parse(m.vistoEn)) || Date.parse(m.vistoEn) >= desde));
}

/** Si un error de iComfly al mandar texto es por la ventana de 24 h (entonces hace falta una plantilla). */
/**
 * El límite de seguridad del conector de iComfly (16 dic 2026, una asesora de Oferfy: «Límite de seguridad del conector (no es una falla ni una caída de iComfly)… cada 2 min al mismo
 * número. Espera ~38s…»). Lo pone iComfly, no el sistema: frena los mensajes seguidos al mismo cliente y el cupo del conector. Devuelve cuántos segundos esperar (por defecto 30, entre 1 y
 * 180) o null si el error es otro.
 */
export function limiteDeIcomfly(error: string | null | undefined): { esperaSeg: number } | null {
  const e = error ?? "";
  if (!/l[ií]mite de seguridad|vas muy r[aá]pido/i.test(e)) return null;
  const s = Number(e.match(/espera\s*~?\s*(\d+)\s*s/i)?.[1] ?? 30);
  return { esperaSeg: Math.min(Math.max(Number.isFinite(s) ? s : 30, 1), 180) };
}

/** El aviso de ese límite para una persona, con los segundos que faltan. */
export const textoLimiteIcomfly = (segundos: number) =>
  `iComfly limita los mensajes seguidos al mismo cliente (no es una falla del sistema ni de iComfly). Podrás enviar de nuevo en ${segundos} s; lo escrito queda en el cuadro.`;

/**
 * Lo que dice el límite de seguridad de iComfly, entendido (23 dic 2026, pedido de Jhokser, #44767 de Nuvo: «el cliente no ha respondido los últimos 2 mensajes; a partir del 3.º seguido sin
 * respuesta va 1 mensaje cada 2 min al mismo número. Espera ~27s. Cupo del conector en las últimas 24 h: quedan 1.834 de 2.000 mensajes; 161 de 200 contactos nuevos del tope base…»).
 * Hay dos reglas: una por racha sin respuesta del cliente y otra de ráfaga («máximo 3 mensajes cada 2 min al mismo número»). Cada dato que no aparezca queda en null.
 */
export interface DetalleDeLimite {
  esperaSeg: number | null;
  /** «no ha respondido los últimos N mensajes». */
  sinRespuesta: number | null;
  /** «a partir del N.º seguido sin respuesta…». */
  apartirDel: number | null;
  /** «1 mensaje cada N min» (tras la racha sin respuesta). */
  unoCadaSeg: number | null;
  /** «máximo N mensajes cada M min al mismo número». */
  rafaga: { mensajes: number; cadaSeg: number } | null;
  cupoMensajes: { quedan: number; total: number } | null;
  cupoContactos: { quedan: number; total: number } | null;
}

const numeroDeTexto = (s: string) => Number(s.replace(/[.,\s]/g, ""));
const aSegundos = (n: number, unidad: string) => (/^m/i.test(unidad) ? n * 60 : n);

export function detalleDeLimiteDeIcomfly(error: string | null | undefined): DetalleDeLimite | null {
  const e = error ?? "";
  if (!limiteDeIcomfly(e)) return null;
  const espera = e.match(/espera\s*~?\s*(\d+)\s*s/i);
  const sinResp = e.match(/no ha respondido (?:los )?[uú]ltimos? (\d+) mensajes?/i);
  const desde = e.match(/a partir del (\d+)/i);
  const uno = e.match(/\b1 mensaje cada (\d+)\s*(min|s)/i);
  const maximo = e.match(/m[aá]ximo (\d+) mensajes? cada (\d+)\s*(min|s)/i);
  const cupo = e.match(/quedan ([\d.,]+) de ([\d.,]+) mensajes/i);
  const contactos = e.match(/([\d.,]+) de ([\d.,]+) contactos nuevos/i);
  return {
    esperaSeg: espera ? Number(espera[1]) : null,
    sinRespuesta: sinResp ? Number(sinResp[1]) : null,
    apartirDel: desde ? Number(desde[1]) : null,
    unoCadaSeg: uno ? aSegundos(Number(uno[1]), uno[2]) : null,
    rafaga: maximo ? { mensajes: Number(maximo[1]), cadaSeg: aSegundos(Number(maximo[2]), maximo[3]) } : null,
    cupoMensajes: cupo ? { quedan: numeroDeTexto(cupo[1]), total: numeroDeTexto(cupo[2]) } : null,
    cupoContactos: contactos ? { quedan: numeroDeTexto(contactos[1]), total: numeroDeTexto(contactos[2]) } : null,
  };
}

const conMiles = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
export const duracionCorta = (seg: number) => (seg >= 60 && seg % 60 === 0 ? `${seg / 60} min` : `${seg} s`);

/**
 * El límite explicado a una persona, sin los términos del conector (23 dic 2026): por qué no salió el mensaje, cuánto falta y cómo van los cupos de 24 h. Es lo que se ve cuando el envío ya no se
 * reintenta solo.
 */
export function explicarLimiteDeIcomfly(error: string | null | undefined): string {
  const d = detalleDeLimiteDeIcomfly(error);
  if (!d) return error ?? "";
  const partes: string[] = [];
  if (d.sinRespuesta && d.unoCadaSeg) partes.push(`El cliente no ha respondido tus últimos ${d.sinRespuesta} mensajes y, desde el ${d.apartirDel ?? d.sinRespuesta + 1}.º seguido, iComfly deja pasar 1 cada ${duracionCorta(d.unoCadaSeg)} al mismo número.`);
  else if (d.rafaga) partes.push(`iComfly deja máximo ${d.rafaga.mensajes} mensajes cada ${duracionCorta(d.rafaga.cadaSeg)} al mismo número.`);
  else partes.push("iComfly limita los mensajes seguidos al mismo cliente.");
  if (d.esperaSeg) partes.push(`Faltaban ~${d.esperaSeg} s para poder enviar.`);
  if (d.cupoMensajes) {
    const c = d.cupoContactos ? ` y de contactos nuevos, ${conMiles(d.cupoContactos.quedan)} de ${conMiles(d.cupoContactos.total)}` : "";
    partes.push(`Cupo de las últimas 24 h: quedan ${conMiles(d.cupoMensajes.quedan)} de ${conMiles(d.cupoMensajes.total)} mensajes${c}${d.cupoMensajes.quedan === 0 ? " (se acabó: se libera de a poco)" : " (el cupo no es el problema)"}.`);
  }
  partes.push("No es una falla del sistema ni de iComfly: protege la calidad del número en Meta.");
  return partes.join(" ");
}

/** Las reglas del límite que se conocen; se actualizan con lo que iComfly dice en sus avisos. */
export interface ReglasDeLimite {
  /** Tras `mensajes` nuestros seguidos sin respuesta del cliente, solo pasa 1 cada `cadaSeg`. */
  sinRespuesta: { mensajes: number; cadaSeg: number };
  /** Como mucho `mensajes` cada `cadaSeg` al mismo número; null mientras iComfly no la haya dicho. */
  rafaga: { mensajes: number; cadaSeg: number } | null;
}

/** Lo que dijo iComfly el 23 dic 2026 en el pedido #44767: 2 mensajes sin respuesta y desde el 3.º, 1 cada 2 min. */
export const REGLAS_DE_LIMITE: ReglasDeLimite = { sinRespuesta: { mensajes: 2, cadaSeg: 120 }, rafaga: null };

/** Las reglas con lo que dice un aviso de límite (si no dice nada nuevo, las mismas). */
export function aprenderReglasDeLimite(reglas: ReglasDeLimite, error: string | null | undefined): ReglasDeLimite {
  const d = detalleDeLimiteDeIcomfly(error);
  if (!d) return reglas;
  return {
    sinRespuesta: d.sinRespuesta && d.unoCadaSeg ? { mensajes: d.sinRespuesta, cadaSeg: d.unoCadaSeg } : reglas.sinRespuesta,
    rafaga: d.rafaga ?? reglas.rafaga,
  };
}

/** Un mensaje que salió de este sistema, con hora exacta y que no falló: los únicos que cuenta el límite del conector (lo que mandan los flujos o el bot de iComfly no pasa por él). */
const nuestroDeSalida = (m: MensajeChat) => m.de === "equipo" && !!m.autor && m.autorDesde !== "icomfly" && !fallido(m) && !/note|nota/i.test(m.tipo);
const horaExacta = (m: MensajeChat) => (m.vistoEn && !m.aprox ? Date.parse(m.vistoEn) : Number.NaN);

/**
 * Cuántos segundos hay que esperar antes de mandar otro mensaje a este cliente para no chocar con el límite de iComfly (0 = ya se puede), calculado con la conversación que se ve y con lo que
 * esta página mandó después (`locales`, en ms). Solo cuenta lo que salió de aquí con hora exacta: si dudamos, no se espera (el aviso real de iComfly corrige con la espera exacta).
 */
export function esperaPrevista(mensajes: readonly MensajeChat[], ahora: number, reglas: ReglasDeLimite = REGLAS_DE_LIMITE, locales: readonly number[] = []): number {
  const racha: number[] = [...locales];
  for (const m of [...mensajes].reverse()) {
    if (/note|nota/i.test(m.tipo)) continue;
    if (m.de === "cliente") break;
    if (!nuestroDeSalida(m)) continue;
    const t = horaExacta(m);
    if (Number.isFinite(t)) racha.push(t);
  }
  let faltaMs = 0;
  if (racha.length >= reglas.sinRespuesta.mensajes) faltaMs = Math.max(faltaMs, Math.max(...racha) + reglas.sinRespuesta.cadaSeg * 1000 - ahora);
  if (reglas.rafaga) {
    const { mensajes: n, cadaSeg } = reglas.rafaga;
    const recientes = [...locales, ...mensajes.filter(nuestroDeSalida).map(horaExacta)].filter((t) => Number.isFinite(t) && ahora - t < cadaSeg * 1000).sort((a, b) => b - a);
    if (recientes.length >= n) faltaMs = Math.max(faltaMs, recientes[n - 1] + cadaSeg * 1000 - ahora);
  }
  return faltaMs > 0 ? Math.min(Math.ceil(faltaMs / 1000) + 1, 180) : 0;
}

/**
 * Si un error es de la ventana de 24 h de WhatsApp (entonces solo sirve una plantilla). **No** lo es el límite de seguridad ni la falla pasajera de iComfly, aunque su texto diga «24 h»
 * (23 dic 2026: el aviso del límite habla del «cupo de las últimas 24 h» y se tomaba por la ventana: el mensaje no se reintentaba y decía «pasaron más de 24 horas»).
 */
export const esErrorDeVentana = (error: string) =>
  !limiteDeIcomfly(error) &&
  !esFallaPasajeraDeIcomfly(error) &&
  !/cupo del conector/i.test(error) &&
  /24 ?h|ventana|window|re-?engagement|131047|fuera de la ventana|plantilla/i.test(error);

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

/**
 * Cómo está la ventana de 24 h **solo por la hora** del último mensaje del cliente (23 dic 2026): «cerrada» únicamente si esa hora es exacta y ya pasaron 24 h; sin hora exacta, «sin_hora».
 * Sirve para decir la verdad en el aviso: «pasaron más de 24 horas» solo cuando se sabe.
 */
export function ventanaPorHora(mensajes: MensajeChat[], ahora: number): "abierta" | "cerrada" | "sin_hora" {
  const ultimo = [...mensajes].reverse().find((m) => m.de === "cliente");
  if (!ultimo) return "cerrada";
  if (!ultimo.vistoEn || ultimo.aprox) return "sin_hora";
  const t = Date.parse(ultimo.vistoEn);
  if (!Number.isFinite(t)) return "sin_hora";
  return ahora - t < DIA ? "abierta" : "cerrada";
}

/** El aviso cuando iComfly o WhatsApp rechazan por la ventana de 24 h y se sabe (o no) que de verdad se cerró. */
export const mensajeDeVentanaCerrada = (ventana: "abierta" | "cerrada" | "sin_hora"): string =>
  ventana === "cerrada"
    ? "Pasaron más de 24 horas desde el último mensaje del cliente: WhatsApp solo deja mandar una plantilla."
    : "WhatsApp rechazó el mensaje por la ventana de 24 h (no se pudo comprobar la hora del último mensaje del cliente): solo deja mandar una plantilla.";
