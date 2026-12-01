// «Actualizar este pedido» (1 dic 2026, pedido de Hernán). Una asesora habla con el cliente y necesita lo último que Servientrega (SISCORE) o Monday
// tienen de ese pedido. Aquí, sin base y con prueba, lo que hace posible leer UNA sola guía de SISCORE con el mismo lector de siempre: el lector abre el
// rastreo de cada guía del informe salvo las que vienen en `saltar` con el mismo estado, así que para una guía se manda como «saltadas» todas las demás.

/** Cada cuánto se considera vieja la lectura de un pedido abierto: pasado esto, al abrir la ficha se vuelve a leer sola (si se puede sin pedir nada). */
export const MINUTOS_LECTURA_VIEJA = 15;
/** Una guía leída sola al abrir la ficha no se vuelve a leer sola antes de esto (por navegador). */
export const MINUTOS_ENTRE_LECTURAS_SOLAS = 10;
/** El lector acepta hasta tantas guías en `saltar` (la extensión corta ahí). */
export const MAX_SALTAR = 20_000;

/** Los días del informe que hay que pedir a SISCORE para que traiga la guía: desde su emisión (con un día de margen), entre 3 y 120 (el tope del lector). */
export function diasParaGuia(fechaEmision: string | null, ahora: Date = new Date()): number {
  const t = fechaEmision && /^\d{4}-\d{2}-\d{2}/.test(fechaEmision) ? Date.parse(fechaEmision.slice(0, 10) + "T00:00:00Z") : NaN;
  if (!Number.isFinite(t)) return 120;
  const dias = Math.ceil((ahora.getTime() - t) / 86_400_000) + 2;
  return Math.min(120, Math.max(3, dias));
}

/**
 * Las guías que el lector no debe rastrear: todas las de la tienda con su estado actual, menos `objetivo`. Una guía cuyo estado ya cambió en SISCORE se
 * rastrea de todos modos (el lector compara el estado), y una nueva (que no está aquí) también: así lo que cambió no se pierde.
 */
export function guiasASaltar(guias: { guia: string; estado: string | null }[], objetivo: string): Record<string, string> {
  const salida: Record<string, string> = {};
  let n = 0;
  for (const g of guias) {
    if (g.guia === objetivo || !g.estado || !/^[0-9A-Za-z-]{4,40}$/.test(g.guia)) continue;
    if (n >= MAX_SALTAR) break;
    salida[g.guia] = g.estado.slice(0, 200);
    n++;
  }
  return salida;
}

/** ¿La lectura es vieja? Sin fecha de lectura, sí. */
export function lecturaVieja(leidaEn: string | null | undefined, ahora: number = Date.now(), minutos = MINUTOS_LECTURA_VIEJA): boolean {
  const t = leidaEn ? Date.parse(leidaEn) : NaN;
  return !Number.isFinite(t) || ahora - t > minutos * 60_000;
}

/** ¿Un pedido con esta entrega sigue abierto (vale la pena volver a leerlo)? Entregado o devuelto ya no cambia. */
export const entregaAbierta = (grupo: string | null | undefined) => grupo !== "entregado" && grupo !== "devuelto" && grupo !== "rechazado" && grupo !== "cancelado";
