import { detalleDeLimiteDeIcomfly, duracionCorta, esFallaPasajeraDeIcomfly, explicarLimiteDeIcomfly, limiteDeIcomfly, type ReglasDeLimite } from "./chat-tienda";

/**
 * La cola de salida del chat (23 dic 2026, pedido de Jhokser: «el envío de los mensajes debería ser inmediato»): un mensaje, archivo o plantilla aparece al instante en el chat como «enviando» y se
 * manda por detrás. Si no sale, qué hacer lo decide esto: esperar y reintentar solo, o dejarlo como «no se envió» para que una persona lo vea (con su motivo).
 */

/** Cuántas veces se reintenta solo una falla pasajera, y cuántos segundos se espera antes de cada reintento. */
export const ESPERAS_DE_REINTENTO_S = [4, 12, 30] as const;
/**
 * Cuántas veces se espera el límite de seguridad de iComfly (con la espera exacta que dice) antes de rendirse y mostrar el motivo real (23 dic 2026, pedido de Jhokser: dos reintentos
 * automáticos; la primera espera ya suele alcanzar).
 */
export const MAX_ESPERAS_DE_LIMITE = 2;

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

/** Por qué un mensaje está esperando: antes de mandarlo (se sabe que va a chocar con el límite), por el aviso de iComfly o por una falla pasajera. */
export type MotivoDeEspera = "racha" | "limite" | "falla";

/**
 * La razón de la espera, dicha a quien escribe (23 dic 2026, pedido de Jhokser: «que indique la razón de por qué dura un poco más enviándose»). El mensaje se envía solo cuando se cumple el tiempo.
 * `error` es el aviso de iComfly cuando la espera vino de él.
 */
export function razonDeEspera(motivo: MotivoDeEspera, reglas: ReglasDeLimite, error?: string): string {
  if (motivo === "falla") return "iComfly está lento o no contestó: se vuelve a intentar solo.";
  const d = detalleDeLimiteDeIcomfly(error);
  if (d && !d.sinRespuesta && !d.rafaga) return "iComfly limita los mensajes seguidos a este cliente. Se envía solo cuando se pueda.";
  const racha = d?.sinRespuesta && d.unoCadaSeg ? { mensajes: d.sinRespuesta, cadaSeg: d.unoCadaSeg } : !d || !d.rafaga ? reglas.sinRespuesta : null;
  if (racha) return `El cliente no ha respondido tus últimos ${racha.mensajes} mensajes: iComfly deja pasar 1 cada ${duracionCorta(racha.cadaSeg)} al mismo número. Se envía solo cuando se cumpla.`;
  return `iComfly deja máximo ${d!.rafaga!.mensajes} mensajes cada ${duracionCorta(d!.rafaga!.cadaSeg)} al mismo número. Se envía solo cuando se pueda.`;
}

/** El error de un envío como lo lee una persona: el límite de iComfly se explica con todo lo que dice; lo demás, tal cual. */
export const textoDeError = (error: string | null | undefined): string => (limiteDeIcomfly(error) ? explicarLimiteDeIcomfly(error) : (error ?? ""));

/** El mismo error en una línea corta (el aviso que sale en cualquier pantalla). */
export function motivoCortoDeFallo(error: string): string {
  const d = detalleDeLimiteDeIcomfly(error);
  if (!d) return error.replace(/\s+/g, " ").slice(0, 160);
  return d.sinRespuesta ? `iComfly limita los mensajes seguidos: el cliente no ha respondido los últimos ${d.sinRespuesta}. Intenta de nuevo en un par de minutos.` : "iComfly limita los mensajes seguidos a este cliente. Intenta de nuevo en un par de minutos.";
}
