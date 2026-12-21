// Fechas en hora de Panamá, rápidas (21 dic 2026, velocidad de Gestión de tienda): `toLocaleDateString(…, { timeZone })` arma un formateador nuevo en cada
// llamada (~0,2 ms aquí y más en Vercel) y las páginas lo llamaban miles de veces (1 a 1,5 s por página). Panamá está siempre en UTC−5 (no cambia de hora),
// así que el día se calcula con una resta; los textos con formato usan un formateador guardado. El resultado es el mismo (comprobado con 5.000 fechas).

const CINCO_HORAS = 5 * 3_600_000;

/** El día (AAAA-MM-DD) en Panamá de un momento (ISO, milisegundos o fecha); «Invalid Date» si no es una fecha, como `toLocaleDateString`. */
export function diaEnPanama(x: string | number | Date = new Date()): string {
  const ms = x instanceof Date ? x.getTime() : typeof x === "number" ? x : Date.parse(x);
  if (Number.isNaN(ms)) return "Invalid Date";
  return new Date(ms - CINCO_HORAS).toISOString().slice(0, 10);
}

const FORMATEADORES = new Map<string, Intl.DateTimeFormat>();

/**
 * Igual que `fecha.toLocaleString(idioma, opciones)` (o `toLocaleDateString` / `toLocaleTimeString` con las mismas opciones explícitas), con el formateador
 * guardado por idioma y opciones.
 */
export function formatoFecha(x: string | number | Date, idioma: string, opciones: Intl.DateTimeFormatOptions): string {
  const d = x instanceof Date ? x : new Date(x);
  if (Number.isNaN(d.getTime())) return "Invalid Date";
  const clave = `${idioma}|${JSON.stringify(opciones)}`;
  let f = FORMATEADORES.get(clave);
  if (!f) {
    f = new Intl.DateTimeFormat(idioma, opciones);
    FORMATEADORES.set(clave, f);
  }
  return f.format(d);
}
