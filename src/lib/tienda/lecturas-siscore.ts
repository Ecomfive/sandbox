// Lecturas de SISCORE (Servientrega) que se quedan a medias y cuánto falta para terminar una (31 dic 2026, pedido de Jhokser: 319 pedidos de Oferfy «sin
// movimiento» con guías ya entregadas en SISCORE; la guía #150696 se leyó por última vez hacía 4 días). Sin base y con prueba.
//
// La extensión sube lo que leyó a una dirección firmada **aunque la pestaña de Logística ya no esté**; pero guardarlo en el sistema lo hacía solo esa pestaña.
// Con una tienda grande (Oferfy) la lectura dura varios minutos y Chrome frena los temporizadores de una pestaña tapada: el aviso de avance llegaba tarde, otra
// pantalla daba la lectura por abandonada, y al terminar «Esta lectura ya no está en curso»: el archivo quedaba sin guardar y las guías, viejas.

/** Una lectura en curso que no avanzó en este tiempo se da por abandonada (6 minutos: una pestaña tapada avisa con retraso). */
export const VIVA_MS = 6 * 60_000;

/** Hasta cuándo se busca un archivo sin guardar (el que sube la extensión se borra al guardarlo). */
export const HORAS_PARA_RECUPERAR = 36;

export interface LecturaParaRecuperar {
  estado: string;
  /** Lo que dejó el guardado terminado; sin eso, no se guardó. */
  resumen: unknown;
  inicio: string;
  avance_en: string | null;
}

/**
 * Si vale la pena mirar si esa lectura dejó su archivo sin guardar: no se guardó (`resumen` vacío), se cerró como error (o dejó de avanzar) y es reciente.
 * Una en curso que sigue avanzando no se toca: la pestaña que la lleva la va a guardar.
 */
export function lecturaPorRecuperar(l: LecturaParaRecuperar, ahora: number): boolean {
  if (l.resumen) return false;
  if (l.estado === "listo") return false;
  const inicio = Date.parse(l.inicio);
  if (!Number.isFinite(inicio) || ahora - inicio > HORAS_PARA_RECUPERAR * 3_600_000) return false;
  if (l.estado === "error") return true;
  if (l.estado !== "corriendo") return false;
  const ultimo = Date.parse(l.avance_en ?? l.inicio);
  return Number.isFinite(ultimo) && ahora - ultimo > VIVA_MS;
}

/** Los segundos que faltan al ritmo que lleva (null si todavía no se puede saber). */
export function segundosRestantes(hechos: number, total: number, inicioMs: number, ahoraMs: number): number | null {
  if (!(total > 0) || !(hechos > 0) || hechos >= total) return null;
  const segundos = (ahoraMs - inicioMs) / 1000;
  if (segundos < 6) return null;
  return Math.ceil((total - hechos) / (hechos / segundos));
}

/** «unos 40 s», «unos 3 min», «más de 1 h»: para decirle a quien espera cuánto falta. */
export function textoDeTiempo(segundos: number): string {
  if (segundos < 60) return `unos ${Math.max(5, Math.ceil(segundos / 5) * 5)} s`;
  const minutos = Math.ceil(segundos / 60);
  if (minutos < 60) return `unos ${minutos} min`;
  return `más de ${Math.floor(minutos / 60)} h`;
}

// ── Mañana, tarde y noche (31 dic 2026, pedido de María José): un asesor de cada tienda actualiza Servientrega tres veces al día y se ve cuál falta ──

export const TURNOS_SERVIENTREGA = ["Mañana", "Tarde", "Noche"] as const;
/** Mañana hasta las 12:00, tarde hasta las 18:00 y noche después (hora de Panamá). */
const turnoDe = (iso: string): number => {
  const hora = new Date(Date.parse(iso) - 5 * 3_600_000).getUTCHours();
  return hora < 12 ? 0 : hora < 18 ? 1 : 2;
};

export interface TurnoServientrega {
  turno: (typeof TURNOS_SERVIENTREGA)[number];
  /** La última lectura terminada de ese turno (ISO); null si no se ha hecho. */
  en: string | null;
  por: string | null;
  /** Ya pasó (o es el de ahora) y no se ha leído. */
  falta: boolean;
}

export function turnosDeHoy(lecturas: readonly { fin: string | null; por: string | null }[], ahora: string): TurnoServientrega[] {
  const dia = (iso: string) => new Date(Date.parse(iso) - 5 * 3_600_000).toISOString().slice(0, 10);
  const deHoy = lecturas.filter((l): l is { fin: string; por: string | null } => !!l.fin && dia(l.fin) === dia(ahora)).sort((a, b) => b.fin.localeCompare(a.fin));
  return TURNOS_SERVIENTREGA.map((turno, i) => {
    const l = deHoy.find((x) => turnoDe(x.fin) === i);
    return { turno, en: l?.fin ?? null, por: l?.por ?? null, falta: !l && i <= turnoDe(ahora) };
  });
}

// ── El informe de SISCORE se corta en 3000 guías (31 dic 2026) ──
// Comprobado en la cuenta de Oferfy: el informe de 119 días devolvía exactamente 3000 guías, las más antiguas primero (del 3 de septiembre al 5 de diciembre), y no traía
// ninguna de las 1.000 guías de después: justo las que están en ruta. Desde el 28 de diciembre la lectura pedía hasta 120 días para alcanzar una guía vieja sin cerrar y, desde
// entonces, Oferfy no se actualizaba. La extensión 0.16.3 pide el informe por ventanas; con una anterior se limita el periodo a lo que cabe.

export const LIMITE_INFORME = 3000;
/** La primera versión de la extensión que pide el informe por ventanas de 30 días. */
export const VERSION_INFORME_POR_VENTANAS = "0.16.3";

const partes = (v: string) => v.split(".").map((x) => Number(x) || 0);

/** Si la extensión (su versión «0.16.3») es anterior a la que pide el informe por ventanas. Sin saber la versión, se supone anterior. */
export function extensionSinVentanas(version: string | null | undefined): boolean {
  if (!version) return true;
  const a = partes(version);
  const b = partes(VERSION_INFORME_POR_VENTANAS);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  return false;
}

/** Cuántos días caben en un solo informe sin que SISCORE lo corte (con 20 % de margen), entre 30 y 120, según las guías por día que saca la tienda. */
export function diasQueCaben(guiasPorDia: number): number {
  if (!(guiasPorDia > 0)) return 120;
  return Math.max(30, Math.min(120, Math.floor((LIMITE_INFORME * 0.8) / guiasPorDia)));
}

/** El informe llegó cortado: trae justo el tope de SISCORE y la extensión no lo pidió por ventanas (`ventanas` null o 1). */
export function informeCortado(filas: number, ventanas: number | null | undefined): boolean {
  return (ventanas == null || ventanas <= 1) && filas >= LIMITE_INFORME - 20;
}
