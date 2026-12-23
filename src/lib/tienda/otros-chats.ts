// Los chats de otro número de un pedido (22 dic 2026, pedido de Jhokser): cuándo un chat que una asesora quitó de arriba del chat del pedido vuelve a salir. Sin red ni base, con prueba.
// #3126 de Kenku: el cliente seguía escribiendo desde el otro número y, como el chat estaba quitado, la ficha no lo mostraba ni dejaba responder.

import type { MensajeChat } from "./chat-tienda";
import { esCortesia } from "./por-atender";

/** Lo que el sistema guardó de un chat cuando alguien lo marcó como leído o como no leído. */
export interface MarcaDeLectura {
  atendidoEn: string | null;
  atendidoMensaje: number | null;
  noLeidoEn: string | null;
}

const esNota = (m: MensajeChat) => /note|nota/i.test(m.tipo);
const hora = (m: MensajeChat) => (m.vistoEn && !m.aprox ? Date.parse(m.vistoEn) : NaN);

/**
 * Los mensajes del cliente que esperan respuesta: los seguidos al final del chat, menos los que alguien ya marcó como leídos. Si lo único nuevo es cortesía («gracias», «ok») no
 * esperan nada, como en la lista de «Por atender». Un chat marcado a mano como no leído cuenta al menos uno.
 */
export function mensajesSinResponder(mensajes: readonly MensajeChat[], marca: MarcaDeLectura): MensajeChat[] {
  const seguidos: MensajeChat[] = [];
  for (const m of [...mensajes].reverse()) {
    if (esNota(m)) continue;
    if (m.de !== "cliente") break;
    seguidos.unshift(m);
  }
  if (!seguidos.length) return [];
  const atendido = Date.parse(marca.atendidoEn ?? "");
  let nuevos = seguidos;
  if (marca.atendidoMensaje !== null) nuevos = seguidos.filter((m) => m.id > marca.atendidoMensaje!);
  // Sin la hora exacta de un mensaje no se sabe si es posterior a la marca: no se cuenta.
  else if (Number.isFinite(atendido)) nuevos = seguidos.filter((m) => hora(m) > atendido);
  const noLeido = !!marca.noLeidoEn && (!Number.isFinite(atendido) || Date.parse(marca.noLeidoEn) > atendido);
  if (nuevos.length && nuevos.every((m) => esCortesia(m.texto)) && !noLeido) return [];
  if (!nuevos.length) return noLeido ? seguidos.slice(-1) : [];
  return nuevos;
}

/**
 * Cómo está un chat de otro número del pedido: cuántos mensajes del cliente esperan respuesta y si sale arriba del chat. Un chat que nadie quitó sale siempre. Uno quitado vuelve a salir
 * solo si el cliente escribió **después** de que lo quitaron (`descartadoEn`); si no se sabe cuándo se quitó (se quitó antes de guardar la fecha), vuelve a salir mientras tenga
 * mensajes sin responder.
 */
export function estadoDeOtroChat(
  mensajes: readonly MensajeChat[],
  marca: MarcaDeLectura,
  descarte: { descartado: boolean; descartadoEn: string | null },
): { pendientes: number; arriba: boolean } {
  let sin = mensajesSinResponder(mensajes, marca);
  if (descarte.descartado) {
    const desde = Date.parse(descarte.descartadoEn ?? "");
    if (Number.isFinite(desde)) {
      const alguienLoMarcoDespues = !!marca.noLeidoEn && Date.parse(marca.noLeidoEn) > desde;
      sin = sin.filter((m) => hora(m) > desde || alguienLoMarcoDespues);
    }
  }
  return { pendientes: sin.length, arriba: !descarte.descartado || sin.length > 0 };
}

/** Un número que se muestra en la lista del pedido, una sola vez (por sus dígitos). */
export function sinRepetirNumeros<T extends { telefono: string | null }>(lista: readonly T[]): T[] {
  const vistos = new Set<string>();
  return lista.filter((x) => {
    const digitos = (x.telefono ?? "").replace(/\D/g, "");
    if (!digitos) return true;
    if (vistos.has(digitos)) return false;
    vistos.add(digitos);
    return true;
  });
}

/** Agrega un teléfono a los que el pedido tuvo como principal, sin repetirlo (por sus dígitos), con un tope. */
export function conTelefonoAnterior(actuales: readonly string[] | null | undefined, nuevo: string | null | undefined, tope = 5): string[] {
  const lista = (actuales ?? []).filter((x) => typeof x === "string" && x.trim());
  const digitos = (x: string) => x.replace(/\D/g, "");
  if (!nuevo || !digitos(nuevo)) return lista.slice(-tope);
  return [...lista.filter((x) => digitos(x) !== digitos(nuevo)), nuevo].slice(-tope);
}
