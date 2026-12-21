import { diaEnPanama } from "@/lib/dia-panama";
// Pedidos programados por el cliente (30 nov 2026, pedido de Beatriz, idea de la app de Jorge; prototipo aprobado por Hernán): el cliente dice «para el
// 15», «para el 30», «lo quiero para enero». El pedido queda vivo en Shopify con «novedad» (despacho no lo prepara) y con la fecha que pidió, guardada en
// el sistema (`tienda_programados`, migración 0376). La vista «Programados» de Pedidos de tienda los ordena de la fecha más próxima a la más lejana para
// que la asesora contacte al cliente cerca de esa fecha y recupere la venta. Al confirmar cuenta como recuperado; al anular, como perdido. Reglas puras,
// con prueba (`programados.test.ts`): las fechas son días de Panamá en texto AAAA-MM-DD.

/** Hasta cuánto se puede programar (un año). */
export const MAX_DIAS_PROGRAMADO = 366;

const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

const aFecha = (iso: string) => new Date(`${iso}T12:00:00Z`);
const aIso = (d: Date) => d.toISOString().slice(0, 10);
export const sumarDias = (iso: string, n: number) => aIso(new Date(aFecha(iso).getTime() + n * 86_400_000));
export const diasEntre = (desde: string, hasta: string) => Math.round((aFecha(hasta).getTime() - aFecha(desde).getTime()) / 86_400_000);
const ultimoDiaDelMes = (anio: number, mes: number) => new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();

/** Hoy en Panamá (AAAA-MM-DD). */
export const hoyPanama = (ahora = new Date()) => diaEnPanama(ahora);

/** «lun 15 dic»; con el año si no es el de `hoy` («vie 15 ene 2027»). */
export function textoFecha(iso: string, hoy?: string): string {
  const d = aFecha(iso);
  const base = `${DIAS[d.getUTCDay()]} ${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`;
  return hoy && hoy.slice(0, 4) !== iso.slice(0, 4) ? `${base} ${iso.slice(0, 4)}` : base;
}

/** Cuánto falta: «pasó hace 3 días», «pasó ayer», «hoy», «mañana», «en 15 días». */
export function faltaTexto(iso: string, hoy: string): string {
  const n = diasEntre(hoy, iso);
  if (n < -1) return `pasó hace ${-n} días`;
  if (n === -1) return "pasó ayer";
  if (n === 0) return "hoy";
  if (n === 1) return "mañana";
  return `en ${n} días`;
}

/** La fecha que se guarda: AAAA-MM-DD válida, desde hoy y hasta un año. Si no, el error en palabras. */
export function leerFechaProgramada(v: unknown, hoy: string): { fecha: string } | { error: string } {
  const t = typeof v === "string" ? v.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || aIso(aFecha(t)) !== t) return { error: "Elige para cuándo lo quiere el cliente." };
  const n = diasEntre(hoy, t);
  if (n < 0) return { error: "Esa fecha ya pasó: elige una de hoy en adelante." };
  if (n > MAX_DIAS_PROGRAMADO) return { error: "Se programa hasta un año adelante." };
  return { fecha: t };
}

/**
 * Los atajos de la ficha: «El 15», «El 30 (fin de mes)», «En una semana» y «El próximo mes» (el día 1). El 15 y el 30 son los próximos desde mañana
 * (si el 15 de este mes ya pasó, el del mes que viene); en febrero, el 30 es el último día.
 */
export function atajosFecha(hoy: string): { etiqueta: string; fecha: string }[] {
  const manana = sumarDias(hoy, 1);
  const [a, m] = hoy.split("-").map(Number);
  const delMes = (anio: number, mes0: number, dia: number) => aIso(new Date(Date.UTC(anio, mes0, Math.min(dia, ultimoDiaDelMes(anio, mes0)), 12)));
  const proximo = (dia: number) => {
    const este = delMes(a, m - 1, dia);
    return este >= manana ? este : delMes(a, m, dia);
  };
  return [
    { etiqueta: "El 15", fecha: proximo(15) },
    { etiqueta: "El 30 (fin de mes)", fecha: proximo(30) },
    { etiqueta: "En una semana", fecha: sumarDias(hoy, 7) },
    { etiqueta: "El próximo mes", fecha: delMes(a, m, 1) },
  ];
}

/** La línea de la cronología: «Novedad: el cliente lo quiere para el lun 15 dic — para el 15, no antes». */
export function lineaProgramado(fecha: string, dijo: string | null, hoy?: string, cambio = false): string {
  const por = dijo?.trim() ? ` — ${dijo.trim()}` : "";
  return `${cambio ? "Nueva fecha" : "Novedad"}: el cliente lo quiere para el ${textoFecha(fecha, hoy)}${por}`.slice(0, 1000);
}

export type ResultadoProgramado = "recuperado" | "perdido";

/** Una fila de la vista «Programados». */
export interface FilaProgramado {
  ordenId: string;
  fecha: string;
  numero: string;
  tienda: string;
  cliente: string | null;
  producto: string | null;
  total: number | null;
  dijo: string | null;
  asesora: string | null;
}

/** Ordenadas de la fecha más próxima a la más lejana (las que ya pasaron, arriba); a igual fecha, por número de pedido. */
export function ordenarProgramados<T extends { fecha: string; numero: string }>(filas: T[]): T[] {
  return [...filas].sort((x, y) => x.fecha.localeCompare(y.fecha) || x.numero.localeCompare(y.numero, "es", { numeric: true }));
}

/** Qué pasó con un programado cuyo pedido ya no está en novedad: anulado o devuelto = perdido; lo demás (confirmado, en ruta, entregado) = recuperado. */
export function resultadoDePedido(p: { cancelado: boolean; conNovedad: boolean }): ResultadoProgramado | null {
  if (p.cancelado) return "perdido";
  if (p.conNovedad) return null;
  return "recuperado";
}

/** Las tarjetas de arriba: cuántos hay, cuánto suman, cuántos son de esta semana (hasta 7 días, las vencidas incluidas). */
export function resumenProgramados(filas: { fecha: string; total: number | null }[], hoy: string): { total: number; venta: number; semana: number } {
  return {
    total: filas.length,
    venta: Math.round(filas.reduce((s, f) => s + (f.total ?? 0), 0) * 100) / 100,
    semana: filas.filter((f) => diasEntre(hoy, f.fecha) <= 7).length,
  };
}
