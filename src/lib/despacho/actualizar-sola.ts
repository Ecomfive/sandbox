// Cada cuánto se actualiza sola la app del delivery mientras la tiene abierta en la pantalla (31 dic 2026). Regla pura; prueba en `actualizar-sola.test.ts`.

/** Lo que el sistema ya tiene (notas, avisos, precios, pedidos pistoleados): cada minuto. */
export const CADA_SISTEMA_MS = 60_000;
/** Leer su tablero de Monday: más espaciado, porque Monday tiene un tope de consultas al día y son varios deliverys con la app abierta. */
export const CADA_MONDAY_MS = 5 * 60_000;

/** Qué toca al pasar el reloj. Leer Monday también vuelve a pedir la ruta, así que basta con uno de los dos. */
export function tocaActualizar(ahora: number, ultimaMonday: number, ultimaRuta: number): "monday" | "sistema" | null {
  if (ahora - ultimaMonday >= CADA_MONDAY_MS) return "monday";
  return ahora - Math.max(ultimaRuta, ultimaMonday) >= CADA_SISTEMA_MS ? "sistema" : null;
}
