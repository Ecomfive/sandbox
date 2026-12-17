// Pedidos de tienda › Jornada de asesores: las cuentas de fechas y horas en la zona de los horarios. Los horarios del equipo están escritos en hora de Venezuela
// (UTC−4) y el sistema mide en hora de Panamá (UTC−5): todo se compara y se muestra en UNA sola zona (la de `jornada_reglas.zona`), para que la diferencia de una
// hora no cambie lo que se ve. Las dos zonas no tienen horario de verano, así que basta un desfase fijo en minutos. Sin base ni React, con prueba.

export const OFFSET_ZONA = { "America/Caracas": -240, "America/Panama": -300 } as const;
export type ZonaHorarios = keyof typeof OFFSET_ZONA;
export const ZONA_POR_DEFECTO: ZonaHorarios = "America/Caracas";
export const NOMBRE_ZONA: Record<ZonaHorarios, string> = { "America/Caracas": "Venezuela", "America/Panama": "Panamá" };

export const esZona = (z: unknown): z is ZonaHorarios => typeof z === "string" && z in OFFSET_ZONA;

const MINUTO = 60_000;
const DIA = 1440;

/** Un tramo de trabajo dentro de un día: minutos desde la medianoche de la zona, [desde, hasta). */
export type Tramo = [number, number];

/** AAAA-MM-DD de un instante en la zona. */
export function fechaEnZona(instante: number | string | Date, zona: ZonaHorarios): string {
  const t = typeof instante === "number" ? instante : new Date(instante).getTime();
  return new Date(t + OFFSET_ZONA[zona] * MINUTO).toISOString().slice(0, 10);
}

/** Minutos desde la medianoche de la zona de un instante. */
export function minutoDelDia(instante: number | string | Date, zona: ZonaHorarios): number {
  const t = typeof instante === "number" ? instante : new Date(instante).getTime();
  const m = Math.floor(t / MINUTO) + OFFSET_ZONA[zona];
  return ((m % DIA) + DIA) % DIA;
}

/** El instante (ms) en que empieza un día de la zona. */
export function inicioDelDia(fecha: string, zona: ZonaHorarios): number {
  return Date.parse(`${fecha}T00:00:00Z`) - OFFSET_ZONA[zona] * MINUTO;
}

export function sumarDias(fecha: string, dias: number): string {
  return new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * DIA * MINUTO).toISOString().slice(0, 10);
}

/** 0 = lunes … 6 = domingo. */
export function diaDeSemana(fecha: string): number {
  return (new Date(`${fecha}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** El lunes de la semana de una fecha. */
export function lunesDe(fecha: string): string {
  return sumarDias(fecha, -diaDeSemana(fecha));
}

/** Qué ciclo de la rotación toca esa semana (0 o 1): cuenta las semanas desde `ancla`, un lunes. Sin ancla o con un solo ciclo, siempre 0. */
export function cicloDeSemana(lunes: string, ancla: string | null, ciclos: number): 0 | 1 {
  if (ciclos < 2 || !ancla) return 0;
  const semanas = Math.round((Date.parse(`${lunes}T00:00:00Z`) - Date.parse(`${lunesDe(ancla)}T00:00:00Z`)) / (7 * DIA * MINUTO));
  return (((semanas % 2) + 2) % 2) as 0 | 1;
}

/**
 * Reparte los tramos (instantes) en días de la zona: uno que cruza la medianoche se parte en dos. Devuelve los minutos desde la medianoche de cada día.
 */
export function partirTramos(tramos: { desde: string; hasta: string }[], zona: ZonaHorarios): Map<string, Tramo[]> {
  const porDia = new Map<string, Tramo[]>();
  for (const t of tramos) {
    let desde = new Date(t.desde).getTime();
    const hasta = new Date(t.hasta).getTime();
    if (Number.isNaN(desde) || Number.isNaN(hasta) || hasta <= desde) continue;
    while (desde < hasta) {
      const fecha = fechaEnZona(desde, zona);
      const finDelDia = inicioDelDia(fecha, zona) + DIA * MINUTO;
      const corte = Math.min(hasta, finDelDia);
      const lista = porDia.get(fecha) ?? porDia.set(fecha, []).get(fecha)!;
      lista.push([minutoDelDia(desde, zona), minutoDelDia(desde, zona) + Math.round((corte - desde) / MINUTO)]);
      desde = corte;
    }
  }
  return porDia;
}

/** «7:55» (24 horas, como el prototipo aprobado). */
export function hm(minutos: number): string {
  const m = Math.round(minutos);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;
}

/** «1 h 07 min», «45 min». */
export function dur(minutos: number): string {
  const m = Math.round(Math.abs(minutos));
  if (m < 60) return `${m} min`;
  const r = m % 60;
  return `${Math.floor(m / 60)} h${r ? ` ${String(r).padStart(2, "0")} min` : ""}`;
}

/** «07:30» → 450; null si no es una hora. */
export function minutosDeHora(texto: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(texto.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  return h <= 23 && mi <= 59 ? h * 60 + mi : null;
}

/** 450 → «07:30», para un campo de hora. */
export function horaDeMinutos(minutos: number): string {
  return `${String(Math.floor(minutos / 60)).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}`;
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** «14 dic». */
export function fechaCorta(fecha: string): string {
  return `${Number(fecha.slice(8, 10))} ${MESES[Number(fecha.slice(5, 7)) - 1]}`;
}

/** «14 – 20 dic», o «30 nov – 6 dic» si cruza de mes. */
export function etiquetaSemana(lunes: string): string {
  const domingo = sumarDias(lunes, 6);
  return lunes.slice(5, 7) === domingo.slice(5, 7) ? `${Number(lunes.slice(8, 10))} – ${fechaCorta(domingo)}` : `${fechaCorta(lunes)} – ${fechaCorta(domingo)}`;
}

/**
 * Qué horario toca un día: antes de `cambioDesde` rige el «horario anterior» (ciclo 2); desde esa fecha, el actual, que si rota es el ciclo 0 o 1 de su semana.
 */
export function cicloDelDia(fecha: string, lunes: string, ancla: string | null, ciclos: number, cambioDesde: string | null): 0 | 1 | 2 {
  if (cambioDesde !== null && fecha < cambioDesde) return 2;
  return cicloDeSemana(lunes, ancla, ciclos);
}

/** Cuántos minutos hay que sumarle a una hora escrita en la zona `de` para verla en la zona `a` (Venezuela → Panamá: −60). */
export const desfaseEntreZonas = (de: ZonaHorarios, a: ZonaHorarios): number => OFFSET_ZONA[a] - OFFSET_ZONA[de];

/** Una hora del día (minutos desde la medianoche) pasada de una zona a otra, sin salirse del mismo día. */
export const horaEnOtraZona = (minutos: number | null, de: ZonaHorarios, a: ZonaHorarios): number | null =>
  minutos === null ? null : Math.min(DIA - 1, Math.max(0, minutos + desfaseEntreZonas(de, a)));
