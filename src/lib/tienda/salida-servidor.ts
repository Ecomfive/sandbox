import { esFallaPasajeraDeIcomfly, limiteDeIcomfly, type MensajeChat } from "./chat-tienda";

/**
 * Los mensajes del chat que no salieron y el servidor sigue reintentando solo (31 dic 2026, pedido de Jhokser: «que si el asesor envía un mensaje y cierra, se reintente las veces que haga
 * falta, y si no sale, que quede una señal visible»). Aquí van las reglas puras: cuándo se vuelve a intentar y cuándo se deja para que una persona lo vea.
 */

/** Cuántas horas se sigue intentando antes de dejarlo como «no salió» para una persona. */
export const HORAS_MAXIMAS_DE_REINTENTO = 24;
/** Los segundos que se espera antes de cada reintento del servidor (después del último se repite cada dos horas). La asesora ya reintentó sola en los primeros segundos. */
export const ESPERAS_DEL_SERVIDOR_S = [120, 300, 900, 1_800, 3_600] as const;
const DESPUES_DE_LAS_ESPERAS_S = 7_200;
/** Un error que no se reconoce como pasajero se intenta pocas veces antes de pasarlo a una persona. */
export const MAX_INTENTOS_DE_ERROR_DESCONOCIDO = 3;

export type DecisionDelServidor = { accion: "reintentar"; enSegundos: number } | { accion: "fallar"; motivo: string };

export const esDeRed = (error: string) => /no se pudo comunicar|failed to fetch|network|fetch failed|load failed|timeout|timed out/i.test(error);

/**
 * Qué hace el servidor con un envío que dio error. `intentos` = cuántas veces ya lo intentó el servidor, `creadoEn` y `ahora` en milisegundos.
 * Una ventana cerrada (hace falta una plantilla) no se reintenta: una persona tiene que escoger la plantilla.
 */
export function decidirReintentoDelServidor(error: string, necesitaPlantilla: boolean, intentos: number, creadoEn: number, ahora: number): DecisionDelServidor {
  if (necesitaPlantilla) return { accion: "fallar", motivo: "Pasaron más de 24 horas desde el último mensaje del cliente: hace falta mandarle una plantilla." };
  if (ahora - creadoEn >= HORAS_MAXIMAS_DE_REINTENTO * 3_600_000) return { accion: "fallar", motivo: `No salió en ${HORAS_MAXIMAS_DE_REINTENTO} horas de intentos. Último error: ${error}`.slice(0, 400) };
  const limite = limiteDeIcomfly(error);
  if (limite) return { accion: "reintentar", enSegundos: Math.max(30, limite.esperaSeg + 5) };
  const pasajero = esFallaPasajeraDeIcomfly(error) || esDeRed(error) || /no dej[oó] enviar|no respondi[oó] a tiempo/i.test(error);
  if (!pasajero && intentos + 1 >= MAX_INTENTOS_DE_ERROR_DESCONOCIDO) return { accion: "fallar", motivo: error.slice(0, 400) };
  return { accion: "reintentar", enSegundos: ESPERAS_DEL_SERVIDOR_S[intentos] ?? DESPUES_DE_LAS_ESPERAS_S };
}

/**
 * Si el error no dice si el mensaje salió o no (iComfly lento o caído, la red): puede haber salido. Con esos errores un archivo o una plantilla no se manda otra vez sin antes mirar el chat.
 * Un límite de seguridad, una ventana cerrada o un rechazo claro de iComfly sí aseguran que no salió.
 */
export function esErrorIncierto(error: string): boolean {
  if (limiteDeIcomfly(error)) return false;
  return esFallaPasajeraDeIcomfly(error) || esDeRed(error) || /no respondi[oó] a tiempo/i.test(error);
}

/**
 * Antes de reintentar un archivo o una plantilla tras un error incierto: ¿hay algo nuestro que no sea texto en el chat desde que se intentó? `desde` en milisegundos. Un mensaje sin hora se
 * cuenta (no se sabe cuándo salió). Si hay algo, no se puede saber si es este mismo: se deja a una persona en vez de mandarlo dos veces.
 */
export function haySalidaNuestraSinTexto(mensajes: MensajeChat[], desde: number): boolean {
  return mensajes
    .slice(-10)
    .some((m) => m.de !== "cliente" && m.tipo.toLowerCase() !== "text" && m.tipo.toLowerCase() !== "note" && !/^(failed|error|undelivered)$/i.test(m.estado ?? "") && (!m.vistoEn || !Number.isFinite(Date.parse(m.vistoEn)) || Date.parse(m.vistoEn) >= desde));
}

/** Un mensaje sin enviar, como lo ve la pantalla (no lleva el teléfono). */
export interface SalidaPendienteVista {
  id: string;
  clave: string;
  tipo: "texto" | "archivo" | "plantilla";
  tiendaId: string;
  pedidoId: string | null;
  conversacion: number | null;
  /** `pendiente`: el servidor sigue reintentando. `fallido`: una persona tiene que verlo. */
  estado: "pendiente" | "fallido";
  intentos: number;
  error: string | null;
  creadoEn: string;
  proximoIntento: string;
  texto: string;
  cliente: string | null;
  por: string | null;
}

/** Lo que dice la señal del pedido o de la lista según el estado de sus mensajes sin enviar. */
export function textoDeSalidaPendiente(s: Pick<SalidaPendienteVista, "estado">, cuantos = 1): string {
  const uno = cuantos === 1;
  return s.estado === "fallido"
    ? uno
      ? "Un mensaje no se pudo enviar: hay que verlo"
      : `${cuantos} mensajes no se pudieron enviar: hay que verlos`
    : uno
      ? "Un mensaje está por enviarse: se reintenta solo"
      : `${cuantos} mensajes están por enviarse: se reintentan solos`;
}

/** Las que corresponden a un chat: por pedido o por conversación de una tienda. */
export function salidasDe(todas: SalidaPendienteVista[], destino: { pedido: string } | { tienda: string; conversacion: number }): SalidaPendienteVista[] {
  return "pedido" in destino ? todas.filter((s) => s.pedidoId === destino.pedido) : todas.filter((s) => s.tiendaId === destino.tienda && s.conversacion === destino.conversacion);
}
