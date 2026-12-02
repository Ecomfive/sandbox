// Confirmación › «Por atender» (30 nov 2026, pedido de Jhokser): los chats de WhatsApp de la tienda que esperan a una persona, primero el que lleva más tiempo. Dos listas: «Sin responder» (lo que el conector de iComfly da como
// mensajes del cliente sin contestar) y «Bot desactivado» (los chats cuyo asistente de IA se apagó desde el sistema; iComfly no informa cuáles están apagados). Lógica pura, con prueba; lo que toca la red está en `por-atender-datos.ts`.

import { telefonoParaIcomfly } from "./chat-tienda";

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
}

export type EnEspera = Pick<ChatPorAtender, "conversacion" | "nombre" | "ultimo" | "minutos" | "desde" | "noLlego">;

type Obj = Record<string, unknown>;
const texto = (v: unknown, max = 220) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const numero = (v: unknown) => (v !== null && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null);
const lista = (v: unknown) => (Array.isArray(v) ? (v as Obj[]) : []);
const fecha = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null);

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

/** Lo que responde `mensajes_sin_responder`: los pendientes y las respuestas que no llegaron (una sola fila por conversación). `total` es el que dice iComfly. */
export function sinResponderDe(datos: unknown): { total: number; chats: EnEspera[] } {
  const d = (datos ?? {}) as Obj;
  const porId = new Map<number, EnEspera>();
  const anota = (m: Obj, noLlego: string | null) => {
    const conversacion = numero(m.conversation_id);
    if (conversacion === null || conversacion <= 0) return;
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
  for (const m of lista(d.respuestas_que_no_llegaron)) anota(m, texto(m.motivo_del_fallo, 160) || "WhatsApp rechazó la respuesta.");
  const chats = ordenarPorEspera([...porId.values()]);
  return { total: Math.max(numero(d.total) ?? 0, lista(d.pendientes).length), chats };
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
