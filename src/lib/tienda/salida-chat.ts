import { esFallaPasajeraDeIcomfly, limiteDeIcomfly } from "./chat-tienda";

/**
 * La cola de salida del chat (23 dic 2026, pedido de Jhokser: «el envío de los mensajes debería ser inmediato»): un mensaje, archivo o plantilla aparece al instante en el chat como «enviando» y se
 * manda por detrás. Si no sale, qué hacer lo decide esto: esperar y reintentar solo, o dejarlo como «no se envió» para que una persona lo vea (con su motivo).
 */

/** Cuántas veces se reintenta solo una falla pasajera, y cuántos segundos se espera antes de cada reintento. */
export const ESPERAS_DE_REINTENTO_S = [4, 12, 30] as const;
/** Cuántas veces seguidas se espera el límite de seguridad de iComfly antes de rendirse. */
export const MAX_ESPERAS_DE_LIMITE = 5;

export type DecisionTrasError = { accion: "esperar"; segundos: number; porLimite: boolean } | { accion: "fallar" };

/** Un fallo que no depende de iComfly sino de la red de quien escribe: el servidor no contestó. */
const esFallaDeRed = (error: string) => /no se pudo comunicar|failed to fetch|network|fetch failed|load failed/i.test(error);

/**
 * Qué se hace con un envío que dio error. \`intentos\` = cuántos reintentos pasajeros lleva, \`esperasDeLimite\` = cuántas veces esperó el límite de seguridad.
 * Un error de ventana (necesita plantilla) o de otro tipo (teléfono no válido, sin conexión…) no se reintenta: una persona tiene que verlo.
 */
export function decidirTrasError(error: string, necesitaPlantilla: boolean, intentos: number, esperasDeLimite: number): DecisionTrasError {
  if (necesitaPlantilla) return { accion: "fallar" };
  const limite = limiteDeIcomfly(error);
  if (limite) return esperasDeLimite < MAX_ESPERAS_DE_LIMITE ? { accion: "esperar", segundos: limite.esperaSeg, porLimite: true } : { accion: "fallar" };
  const pasajera = esFallaPasajeraDeIcomfly(error) || esFallaDeRed(error) || /no dej[oó] enviar|no respondi[oó] a tiempo/i.test(error);
  if (pasajera && intentos < ESPERAS_DE_REINTENTO_S.length) return { accion: "esperar", segundos: ESPERAS_DE_REINTENTO_S[intentos], porLimite: false };
  return { accion: "fallar" };
}
