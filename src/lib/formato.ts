import { simboloDeMoneda } from "@/lib/moneda/simbolo";
import { monedaDePais } from "@/lib/moneda/tipo-cambio";

const MONEDA_POR_PAIS: Record<string, { locale: string; currency: string; timeZone: string }> = {
  CR: { locale: "es-CR", currency: "CRC", timeZone: "America/Costa_Rica" },
  PA: { locale: "es-PA", currency: "USD", timeZone: "America/Panama" },
  MX: { locale: "es-MX", currency: "MXN", timeZone: "America/Mexico_City" },
  HN: { locale: "es-HN", currency: "HNL", timeZone: "America/Tegucigalpa" },
  // Venezuela en dólares: así se vende allá (sin cambiar `MONEDA_POR_PAIS`, que también da USD).
  VE: { locale: "es-VE", currency: "USD", timeZone: "America/Caracas" },
};

/**
 * 9520682 -> "₡9 520 682,00" (CR), "$9,520,682.00" (PA) o "MX$9,520,682.00" (MX), según el país, con el símbolo de `simboloDeMoneda` (el peso
 * mexicano es «MX$» para no confundirlo con el dólar). Un país que no está en la lista usa su moneda (`monedaDePais`), no la de Panamá.
 */
export function formatearMoneda(valor: number, codigoPais: string): string {
  const config = MONEDA_POR_PAIS[codigoPais?.toUpperCase()] ?? { locale: "es", currency: monedaDePais(codigoPais ?? "PA"), timeZone: "America/Panama" };
  const partes = new Intl.NumberFormat(config.locale, {
    style: "currency",
    currency: config.currency,
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).formatToParts(valor);
  return partes.map((p) => (p.type === "currency" ? simboloDeMoneda(config.currency) : p.value)).join("");
}

const MESES_CORTOS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/** "2026-09-17" -> "17 sep 2026". Sin pasar por Date, evita corrimientos de zona horaria. */
export function formatearFecha(fechaIso: string): string {
  const [anio, mes, dia] = fechaIso.slice(0, 10).split("-");
  const mesTexto = MESES_CORTOS[Number(mes) - 1] ?? mes;
  return `${Number(dia)} ${mesTexto} ${anio}`;
}

/** "2026-09-08" -> "08/09/2026". Sin pasar por Date, evita corrimientos de zona horaria. */
export function formatearFechaNumerica(fechaIso: string): string {
  const [anio, mes, dia] = fechaIso.slice(0, 10).split("-");
  return `${dia}/${mes}/${anio}`;
}

/** "2026-09-01" (o cualquier fecha de ese mes) -> "sep 2026", para periodos mensuales. */
export function formatearMes(fechaIso: string): string {
  const [anio, mes] = fechaIso.slice(0, 10).split("-");
  const mesTexto = MESES_CORTOS[Number(mes) - 1] ?? mes;
  return `${mesTexto} ${anio}`;
}

/** "2026-09-17T12:25:05" -> "17 sep 2026, 12:25". */
export function formatearFechaHora(fechaHoraIso: string | null): string {
  if (!fechaHoraIso) return "—";
  const [fecha, hora] = fechaHoraIso.split("T");
  if (!fecha) return "—";
  if (!hora) return formatearFecha(fecha);
  return `${formatearFecha(fecha)}, ${hora.slice(0, 5)}`;
}

/** Para timestamptz reales (con zona horaria), como "cuándo se subió este archivo". Hora local del país: el servidor corre en UTC. */
export function formatearFechaHoraCompleta(isoConZona: string, codigoPais: string): string {
  const config = MONEDA_POR_PAIS[codigoPais] ?? MONEDA_POR_PAIS.PA;
  return new Intl.DateTimeFormat(config.locale, {
    timeZone: config.timeZone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(isoConZona));
}

/**
 * La fecha y hora de un registro venga como venga (22 dic 2026: el historial del pedido salía 5 horas adelantado): con zona (lo que guarda la base, en UTC) se
 * pasa a la hora del país; sin zona ya es hora local y se muestra tal cual.
 */
export function formatearMomento(iso: string | null, codigoPais: string): string {
  if (!iso) return "—";
  return /(Z|[+-]\d{2}(:?\d{2})?)$/i.test(iso) && iso.includes(":") ? formatearFechaHoraCompleta(iso.replace(" ", "T").replace(/([+-]\d{2})(\d{2})?$/, (_, h, m) => `${h}:${m ?? "00"}`), codigoPais) : formatearFechaHora(iso);
}

/** "hace 7 h", "hace 5 d", "hace 1 min" — para actividad reciente (último ingreso, historial de
 * una ficha). Con más de 30 días muestra la fecha corta en vez de seguir contando semanas o meses. */
export function formatearTiempoRelativo(isoConZona: string): string {
  const segundos = Math.max(0, (Date.now() - new Date(isoConZona).getTime()) / 1000);
  if (segundos < 60) return "hace un momento";
  const minutos = Math.floor(segundos / 60);
  if (minutos < 60) return `hace ${minutos} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  if (dias < 30) return `hace ${dias} d`;
  return formatearFecha(isoConZona.slice(0, 10));
}
