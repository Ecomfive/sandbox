// Presencia en iComfly (2 ene 2027, pedido de Jhokser): quiénes están conectados en iComfly, de `empleados_conectados()` del conector, y cuántos minutos suma cada persona. Lo puro,
// con prueba. Conectado es presencia (iComfly abierto, latido de menos de 5 minutos), no uso activo: por eso se muestra aparte del tiempo que mide la extensión.

/** Cada cuántos minutos pregunta el servidor; cada consulta vale lo mismo en minutos. */
export const INTERVALO_PRESENCIA_MIN = 5;

const CORREO = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * Los correos de las personas conectadas en la respuesta de `empleados_conectados` (`empleados[].email`), en minúsculas y sin repetir. Solo el correo: no se guarda ni se anota el nombre,
 * el rol ni el id de iComfly. Lo que no parezca un correo se ignora.
 */
export function leerConectados(datos: unknown): string[] {
  const lista = datos && typeof datos === "object" ? (datos as { empleados?: unknown }).empleados : null;
  if (!Array.isArray(lista)) return [];
  const correos = new Set<string>();
  for (const e of lista.slice(0, 200)) {
    const correo = e && typeof e === "object" ? (e as { email?: unknown }).email : null;
    if (typeof correo !== "string") continue;
    const limpio = correo.trim().toLowerCase();
    if (limpio.length <= 200 && CORREO.test(limpio)) correos.add(limpio);
  }
  return [...correos];
}

/** El minuto de una consulta, con los segundos en cero: así dos tiendas consultadas en la misma vuelta caen en el mismo minuto. */
export function minutoDeConsulta(ahora: Date): string {
  const d = new Date(ahora);
  d.setUTCSeconds(0, 0);
  return d.toISOString();
}

/** Los minutos de presencia de una persona: cada minuto de consulta distinto vale un intervalo (una persona en dos tiendas a la vez cuenta una sola vez). */
export function minutosDePresencia(filas: { minuto: string }[]): number {
  return new Set(filas.map((f) => f.minuto)).size * INTERVALO_PRESENCIA_MIN;
}
