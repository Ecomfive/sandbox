import { PAISES_FESTIVOS, festivosDe, type CodigoPaisFestivo, type Festivo } from "./datos";

// El aviso de días festivos: el calendario (.ics) para importar en Google Calendar, el enlace «Añadir» de cada día y el correo. Puro, con prueba.

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const partes = (fecha: string) => {
  const [a, m, d] = fecha.split("-").map(Number);
  return { a, m, d };
};

/** «viernes 1 de enero». El día de la semana se calcula en UTC para que no dependa de la zona de quien lo ve. */
export function fechaEnPalabras(fecha: string): string {
  const { a, m, d } = partes(fecha);
  return `${DIAS[new Date(Date.UTC(a, m - 1, d)).getUTCDay()]} ${d} de ${MESES[m - 1]}`;
}

export function esFinDeSemana(fecha: string): boolean {
  const { a, m, d } = partes(fecha);
  const dia = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return dia === 0 || dia === 6;
}

/** AAAAMMDD del día siguiente: en un evento de día completo el fin no cuenta («exclusivo»). */
function diaSiguiente(fecha: string): string {
  const { a, m, d } = partes(fecha);
  const s = new Date(Date.UTC(a, m - 1, d + 1));
  return `${s.getUTCFullYear()}${String(s.getUTCMonth() + 1).padStart(2, "0")}${String(s.getUTCDate()).padStart(2, "0")}`;
}

const sinGuiones = (fecha: string) => fecha.replaceAll("-", "");

const nombrePais = (pais: CodigoPaisFestivo) => PAISES_FESTIVOS.find((p) => p.codigo === pais)?.nombre ?? pais;

export function textoDeNota(h: Festivo): string {
  const base = h.tipo === "bancario" ? "Feriado bancario: los bancos cierran, pero no es feriado laboral de ley." : h.tipo === "confirmar" ? "Por confirmar." : "";
  return [base, h.nota ?? ""].filter(Boolean).join(" ");
}

/** El nombre que se ve en el calendario: lo bancario y lo por confirmar lo dicen, para que nadie dé por libre un día que no lo es. */
export function titulo(h: Festivo): string {
  return h.tipo === "bancario" ? `${h.nombre} (feriado bancario)` : h.tipo === "confirmar" ? `${h.nombre} (por confirmar)` : h.nombre;
}

// ── Calendario (.ics) ───────────────────────────────────────────────────────────────────────────────────────────

const escaparIcs = (t: string) => t.replaceAll("\\", "\\\\").replaceAll(";", "\;").replaceAll(",", "\\,").replace(/\r?\n/g, "\\n");

/** Las líneas de un .ics no pasan de 75 bytes: lo largo se continúa en la línea siguiente con un espacio. */
export function plegarLinea(linea: string): string {
  const enc = new TextEncoder();
  if (enc.encode(linea).length <= 75) return linea;
  const salida: string[] = [];
  let actual = "";
  let bytes = 0;
  for (const c of linea) {
    const b = enc.encode(c).length;
    const tope = salida.length === 0 ? 75 : 74;
    if (bytes + b > tope) {
      salida.push(actual);
      actual = "";
      bytes = 0;
    }
    actual += c;
    bytes += b;
  }
  if (actual) salida.push(actual);
  return salida.join("\r\n ");
}

/** El calendario de un país y año para importar en Google Calendar (Configuración › Importar y exportar) o abrir en cualquier otra aplicación. Eventos de día completo y «libres» (no bloquean). */
export function calendarioIcs(pais: CodigoPaisFestivo, anio: number, ahora: Date = new Date()): string {
  const sello = ahora.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lineas = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Ecomfive//Dias festivos//ES", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${escaparIcs(`Días festivos ${nombrePais(pais)} ${anio}`)}`, "X-WR-TIMEZONE:UTC"];
  for (const h of festivosDe(pais, anio)) {
    const nota = textoDeNota(h);
    lineas.push(
      "BEGIN:VEVENT",
      `UID:festivo-${pais}-${h.fecha}@ecomfive.io`,
      `DTSTAMP:${sello}`,
      `DTSTART;VALUE=DATE:${sinGuiones(h.fecha)}`,
      `DTEND;VALUE=DATE:${diaSiguiente(h.fecha)}`,
      `SUMMARY:${escaparIcs(titulo(h))}`,
      ...(nota ? [`DESCRIPTION:${escaparIcs(nota)}`] : []),
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  }
  lineas.push("END:VCALENDAR");
  return lineas.map(plegarLinea).join("\r\n") + "\r\n";
}

/** El enlace que abre Google Calendar con ese día ya escrito, para añadirlo con un clic. */
export function enlaceGoogleCalendar(h: Festivo, pais: CodigoPaisFestivo): string {
  const q = new URLSearchParams({ action: "TEMPLATE", text: titulo(h), dates: `${sinGuiones(h.fecha)}/${diaSiguiente(h.fecha)}`, details: `${textoDeNota(h)}${textoDeNota(h) ? " · " : ""}Día festivo de ${nombrePais(pais)}`, trp: "false" });
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}

// ── Correo ───────────────────────────────────────────────────────────────────────────────────────────────────────

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** El primer nombre para saludar; lo escribe una persona: en el correo va escapado. */
const primerNombre = (nombre: string | null | undefined) => (nombre ?? "").trim().split(/\s+/)[0] ?? "";

export interface CorreoFestivos {
  asunto: string;
  html: string;
  /** Cuántos días trae (0 = ese año todavía no está cargado para ese país). */
  dias: number;
  adjunto: { nombre: string; contenido: string };
}

export function correoDeFestivos(
  pais: CodigoPaisFestivo,
  anio: number,
  nombre: string | null | undefined,
  ahora: Date = new Date(),
  /** `confirmarPais`: el primer envío (17 dic 2026), para que cada persona compruebe que su país está bien antes del aviso de enero. */
  opciones: { confirmarPais?: boolean; /** Reenvío con la lista corregida (19 dic 2026: Venezuela sin feriados bancarios): reemplaza la anterior. */ corregida?: boolean } = {},
): CorreoFestivos {
  const lista = festivosDe(pais, anio);
  const pn = primerNombre(nombre);
  const filas = lista
    .map((h) => {
      const nota = textoDeNota(h);
      const finde = esFinDeSemana(h.fecha) ? ' <span style="color:#6b7280">(cae en fin de semana)</span>' : "";
      const marca = h.tipo === "feriado" ? "" : `<span style="color:#b45309"> · ${h.tipo === "bancario" ? "bancario" : "por confirmar"}</span>`;
      return `<tr>
  <td style="padding:6px 12px 6px 0;white-space:nowrap;vertical-align:top;border-bottom:1px solid #e5e7eb">${esc(fechaEnPalabras(h.fecha))}</td>
  <td style="padding:6px 12px 6px 0;vertical-align:top;border-bottom:1px solid #e5e7eb"><strong>${esc(h.nombre)}</strong>${marca}${finde}${nota ? `<br><span style="color:#6b7280;font-size:12px">${esc(nota)}</span>` : ""}</td>
  <td style="padding:6px 0;vertical-align:top;border-bottom:1px solid #e5e7eb;white-space:nowrap"><a href="${esc(enlaceGoogleCalendar(h, pais))}" style="color:#2563eb;font-size:12px">Añadir a Google Calendar</a></td>
</tr>`;
    })
    .join("\n");
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.5;color:#111827;max-width:680px">
<p>Hola${pn ? ` ${esc(pn)}` : ""},</p>
${
  opciones.confirmarPais
    ? `<p style="background:#fef3c7;border:1px solid #f59e0b;border-radius:6px;padding:10px 12px"><strong>Antes de enero, confírmanos algo:</strong> en el sistema te marcamos en <strong>${esc(nombrePais(pais))}</strong> para este aviso. Si es correcto, no tienes que hacer nada; si no, responde a este correo diciéndonos en qué país estás. Revisa también que las fechas de abajo coincidan con lo que conoces.</p>`
    : ""
}${
  opciones.corregida
    ? `<p style="background:#ede9fe;border:1px solid #8b5cf6;border-radius:6px;padding:10px 12px"><strong>Lista corregida:</strong> esta reemplaza la que te enviamos antes. Quitamos los días que eran solo feriados bancarios; aquí quedan los días festivos no laborables. Si ya habías añadido la lista anterior a tu calendario, borra los días que ya no aparecen aquí.</p>`
    : ""
}<p>Estos son los <strong>días festivos de ${esc(nombrePais(pais))} en ${anio}</strong>: ${lista.length} fechas para que las tengas presentes al planificar el año.</p>
<table style="border-collapse:collapse;width:100%;font-size:14px">${filas}</table>
<p style="margin-top:16px"><strong>Para tenerlos en tu calendario:</strong> toca «Añadir a Google Calendar» en cada día, o importa todos de una vez con el archivo adjunto (<em>dias-festivos-${pais.toLowerCase()}-${anio}.ics</em>): en Google Calendar, Configuración › Importar y exportar › Importar, y eliges tu calendario.</p>
<p style="color:#6b7280;font-size:12px">Fechas según los calendarios publicados a ${esc(MESES[ahora.getUTCMonth()])} de ${ahora.getUTCFullYear()}. Lo marcado «por confirmar» o «bancario» no es necesariamente un día libre de ley; si el gobierno cambia alguna fecha, te avisaremos.</p>
</div>`;
  return {
    asunto: `${opciones.corregida ? "Corregido · " : ""}${opciones.confirmarPais ? "Confirma tu país · " : ""}Días festivos ${anio} · ${nombrePais(pais)}`,
    html,
    dias: lista.length,
    adjunto: { nombre: `dias-festivos-${pais.toLowerCase()}-${anio}.ics`, contenido: calendarioIcs(pais, anio, ahora) },
  };
}
