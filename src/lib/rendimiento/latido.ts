// La parte de cuentas del latido de presencia (21 dic 2026, auditoría de Rendimiento y Jornada): sin React ni base, con prueba.
// El latido (`LatidoPresencia`) avisa cada minuto que la persona usa el sistema y de ahí salen los minutos de Rendimiento y los ratos de la Jornada de asesores
// (de ellos depende su remuneración). Esta auditoría midió con datos reales que el registro es fiel, y de ahí salieron tres mejoras de captura:
//  1) los avisos se alinean a la mitad del minuto del SERVIDOR: antes caían en cualquier segundo y, con el retraso normal de la red o de las otras acciones del
//     servidor, algunos se pasaban al minuto vecino y un minuto trabajado quedaba sin anotar (3,6 % de las acciones reales cayeron en un minuto sin renglón);
//  2) un movimiento del mouse solo cuenta si el puntero de verdad cambió de lugar: el navegador también avisa «movimiento» cuando algo se mueve debajo de un
//     puntero quieto (listas que se actualizan solas) y eso no es la persona;
//  3) cada minuto guarda cuántos segundos hacía del último uso (`uso_hace_seg`) y a qué segundo llegó el aviso (`latido_en`): con eso se puede medir el uso
//     «estricto» (uso dentro del propio minuto) sin la tolerancia de 5 minutos, y revisar cualquier minuto dudoso.

export const MS_MINUTO = 60_000;
/** El segundo del minuto del servidor en que se manda el aviso: lejos de los bordes, para que el retraso no lo cambie de minuto. */
export const SEGUNDO_DEL_LATIDO = 30;
/** Un aviso nunca se manda con menos de esto de diferencia con el anterior. */
const SEPARACION_MINIMA_MS = 20_000;
/** Con un aviso por minuto, el uso «dentro del minuto» es el de los últimos 60 s; 15 s de margen por la red. */
export const USO_ESTRICTO_SEG = 75;

/** Cuántos ms faltan para el próximo segundo `SEGUNDO_DEL_LATIDO` del reloj del servidor; si falta menos de 20 s, el del minuto siguiente. */
export function esperaAlProximoLatido(servidorAhoraMs: number): number {
  const minuto = Math.floor(servidorAhoraMs / MS_MINUTO) * MS_MINUTO;
  let objetivo = minuto + SEGUNDO_DEL_LATIDO * 1000;
  while (objetivo - servidorAhoraMs < SEPARACION_MINIMA_MS) objetivo += MS_MINUTO;
  return objetivo - servidorAhoraMs;
}

/** Cuánto va el reloj del servidor por delante del de esta computadora (ms), tomando la mitad del viaje como el momento en que el servidor miró su reloj. */
export function desfaseConServidor(servidorMs: number, enviadoMs: number, recibidoMs: number): number {
  return Math.round(servidorMs - (enviadoMs + recibidoMs) / 2);
}

/** Los segundos enteros desde el último uso, para guardar (0 a 32767, como cabe en un smallint). */
export function segundosSinUso(ultimoUsoMs: number, ahoraMs: number): number {
  return Math.min(32_767, Math.max(0, Math.floor((ahoraMs - ultimoUsoMs) / 1000)));
}

/** Si un minuto tuvo uso dentro de él (no solo en los 5 minutos anteriores). Sin dato (minutos de antes de guardarlo) no se puede saber: null. */
export function usoDentroDelMinuto(usoHaceSeg: number | null | undefined): boolean | null {
  return typeof usoHaceSeg === "number" ? usoHaceSeg <= USO_ESTRICTO_SEG : null;
}

/** Un movimiento del puntero es de la persona solo si cambió de lugar en la pantalla; el navegador también lo avisa sin que se mueva nada. */
export function punteroSeMovio(antes: { x: number; y: number } | null, ahora: { x: number; y: number }): boolean {
  return !antes || antes.x !== ahora.x || antes.y !== ahora.y;
}
