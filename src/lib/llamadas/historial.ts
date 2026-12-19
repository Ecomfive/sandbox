// El historial de Zadarma (/v1/statistics/) y cómo se junta con las llamadas que salieron del sistema (19 dic 2026). Zadarma no sabe qué asesora llamó (todas usan la misma
// SIP): el sistema anota quién pulsó «Llamar» y aquí se le pega lo que dice Zadarma de esa llamada (cuánto duró, si contestó) buscando el mismo número unos minutos después.

export interface FilaHistorial {
  id: string;
  /** El momento de la llamada (ya en hora real, no en la de la cuenta de Zadarma). */
  inicio: number;
  para: string;
  duracion: number;
  disposicion: string;
  costo: number | null;
  /** La SIP desde la que se llamó (en Costa Rica, la del teléfono web de las asesoras). */
  sip: string | null;
}

/** «2026-12-19 14:48:03» en la hora de la cuenta de Zadarma → milisegundos reales, con la diferencia de la cuenta (`desfaseMs` = hora de la cuenta − hora real). */
export function instanteZadarma(texto: string, desfaseMs: number): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(String(texto ?? ""));
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) - desfaseMs;
}

/** Al revés: milisegundos reales → texto en la hora de la cuenta (para pedir un periodo). */
export function textoZadarma(ms: number, desfaseMs: number): string {
  return new Date(ms + desfaseMs).toISOString().slice(0, 19).replace("T", " ");
}

/** La diferencia de la cuenta según /v1/info/timezone/ (`datetime` en su hora y `unixtime`), redondeada a 15 minutos. 0 si no se entiende. */
export function desfaseDeZona(r: { unixtime?: unknown; datetime?: unknown } | null): number {
  const unix = Number(r?.unixtime);
  const local = instanteZadarma(String(r?.datetime ?? ""), 0);
  if (!Number.isFinite(unix) || local === null) return 0;
  const q = 15 * 60000;
  return Math.round((local - unix * 1000) / q) * q;
}

export function filasHistorial(stats: unknown[], desfaseMs: number): FilaHistorial[] {
  const out: FilaHistorial[] = [];
  for (const x of stats) {
    const r = x as Record<string, unknown>;
    const inicio = instanteZadarma(String(r.callstart ?? ""), desfaseMs);
    if (inicio === null) continue;
    const costo = Number(r.cost);
    out.push({
      id: String(r.id ?? `${r.callstart}-${r.to}`),
      inicio,
      para: String(r.to ?? "").replace(/\D/g, ""),
      duracion: Math.max(0, Math.round(Number(r.billseconds ?? r.seconds ?? 0)) || 0),
      disposicion: String(r.disposition ?? ""),
      costo: Number.isFinite(costo) ? costo : null,
      sip: r.sip === undefined || r.sip === null || r.sip === "" ? null : String(r.sip),
    });
  }
  return out;
}

/** Los últimos 8 dígitos (el número sin código de país, en Costa Rica y Panamá). */
const cola = (t: string) => String(t ?? "").replace(/\D/g, "").slice(-8);

/**
 * Junta cada llamada del sistema con su fila del historial: mismo número, desde 2 minutos antes hasta 15 después de pulsar «Llamar» (lo primero que suena es el teléfono de la
 * asesora). Cada fila se usa una sola vez; si hay varias, la más cercana. Devuelve id de llamada → fila.
 */
export function emparejarLlamadas(llamadas: { id: string; telefono: string; solicitadaMs: number }[], filas: FilaHistorial[]): Map<string, FilaHistorial> {
  const usadas = new Set<string>();
  const out = new Map<string, FilaHistorial>();
  for (const l of [...llamadas].sort((a, b) => a.solicitadaMs - b.solicitadaMs)) {
    const c = cola(l.telefono);
    if (c.length < 7) continue;
    const candidatas = filas
      .filter((f) => !usadas.has(f.id) && cola(f.para) === c && f.inicio >= l.solicitadaMs - 2 * 60000 && f.inicio <= l.solicitadaMs + 15 * 60000)
      // Si hay dos (la de Zadarma marcando y la conversación), la que tuvo conversación; después, la más cercana.
      .sort((a, b) => b.duracion - a.duracion || Math.abs(a.inicio - l.solicitadaMs) - Math.abs(b.inicio - l.solicitadaMs));
    if (candidatas[0]) {
      usadas.add(candidatas[0].id);
      out.set(l.id, candidatas[0]);
    }
  }
  return out;
}

const DISPOSICIONES: Record<string, string> = {
  answered: "Contestó",
  busy: "Ocupado",
  cancel: "Cancelada",
  "no answer": "No contestó",
  "call failed": "Falló",
  failed: "Falló",
  "no money": "Sin saldo en Zadarma",
  "unallocated number": "Número no existe",
  "no limit": "Sin límite",
  "no day limit": "Límite del día",
  "line limit": "Líneas ocupadas",
};

export const textoDisposicion = (d: string | null | undefined): string => (d ? (DISPOSICIONES[d.toLowerCase()] ?? d) : "");

/**
 * La duración. El historial de Zadarma la da en minutos cobrados (redondea hacia arriba: 60 = hasta 1 min, 120 = entre 1 y 2 min), así que un múltiplo de 60 se muestra como
 * rango; si algún día llega en segundos exactos (245), «4 min 5 s».
 */
export function textoDuracion(s: number | null | undefined): string {
  if (s === null || s === undefined || s <= 0) return "";
  const m = Math.floor(s / 60);
  if (s % 60 === 0) return m === 1 ? "hasta 1 min" : `${m - 1} a ${m} min`;
  return m ? `${m} min ${s % 60} s` : `${s} s`;
}
