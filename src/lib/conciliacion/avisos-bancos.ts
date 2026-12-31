// Conciliación bancaria › Control: el aviso de que falta un archivo o de que falló una lectura (30 dic 2026). Lógica pura, con prueba; la base la lee `avisos-bancos-servidor.ts`.

export const FUENTES_BANCO = ["general", "bac", "mipos", "yappy", "mipos_detalle", "servientrega"] as const;
export type FuenteBanco = (typeof FUENTES_BANCO)[number];

export const NOMBRE_FUENTE_BANCO: Record<FuenteBanco, string> = {
  general: "Banco General",
  bac: "BAC Oceans",
  mipos: "BAC punto de venta",
  yappy: "Yappy",
  mipos_detalle: "MiPOS",
  servientrega: "Servientrega",
};

/** Días sin datos nuevos antes de avisar. Tres cubren el fin de semana; Servientrega manda su informe cada semana. */
export const DIAS_PREDETERMINADOS: Record<FuenteBanco, number> = { general: 3, bac: 3, mipos: 4, yappy: 3, mipos_detalle: 4, servientrega: 9 };

export interface AjustesAvisos {
  personas: string[];
  dias: Record<FuenteBanco, number>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const diasValidos = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 60;

/** Lo guardado en `fin_config`, con lo que falte en su valor de siempre. */
export function leerAjustesAvisos(v: unknown): AjustesAvisos {
  const o = (v && typeof v === "object" ? v : {}) as { personas?: unknown; dias?: Record<string, unknown> };
  const dias = { ...DIAS_PREDETERMINADOS };
  for (const f of FUENTES_BANCO) if (diasValidos(o.dias?.[f])) dias[f] = o.dias![f] as number;
  return { personas: Array.isArray(o.personas) ? [...new Set(o.personas.filter((p): p is string => typeof p === "string" && UUID.test(p)))].slice(0, 20) : [], dias };
}

const DIA = 86_400_000;
export const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / DIA);

export interface EstadoFuente {
  fuente: FuenteBanco;
  /** El último día con datos; null si nunca se cargó. */
  ultima: string | null;
  dias: number | null;
  limite: number;
  falta: boolean;
}

export function estadoDeFuentes(ultimas: Partial<Record<FuenteBanco, string | null>>, ajustes: AjustesAvisos, hoy: string): EstadoFuente[] {
  return FUENTES_BANCO.map((fuente) => {
    const ultima = ultimas[fuente] ?? null;
    const dias = ultima ? Math.max(0, diasEntre(ultima, hoy)) : null;
    const limite = ajustes.dias[fuente];
    return { fuente, ultima, dias, limite, falta: dias === null || dias > limite };
  });
}

export interface CorridaTarea {
  tarea: string;
  inicio: string;
  fin: string | null;
  ok: boolean | null;
}

/** Las lecturas automáticas de las que depende el cruce. */
export const TAREAS_VIGILADAS: Record<string, string> = { monday: "Monday (comprobantes de los repartidores)", conciliacion: "Conciliación del día", "shopify-ventas": "Pedidos de Shopify" };
/** Sin fin después de esto, la cortó el servidor. */
const CORTADA_MS = 15 * 60_000;
const SIN_CORRER_MS = 27 * 3_600_000;

/** Qué lecturas están mal ahora: la última falló o se cortó, o no corren desde ayer. Recibe la última corrida de cada una. */
export function lecturasConFalla(ultimas: readonly CorridaTarea[], ahora: number): string[] {
  return Object.entries(TAREAS_VIGILADAS).flatMap(([clave, nombre]) => {
    const u = ultimas.find((x) => x.tarea === clave);
    if (!u) return [];
    const inicio = Date.parse(u.inicio);
    if (u.ok === false) return [`${nombre}: la última lectura falló`];
    if (!u.fin && ahora - inicio > CORTADA_MS) return [`${nombre}: la última lectura no terminó`];
    if (ahora - inicio > SIN_CORRER_MS) return [`${nombre}: no se lee desde ayer`];
    return [];
  });
}

const dia = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** Un solo aviso al día con todo lo que falta; null si no falta nada. */
export function textoDelAviso(fuentes: readonly EstadoFuente[], fallas: readonly string[]): { titulo: string; texto: string } | null {
  const faltan = fuentes.filter((f) => f.falta);
  if (!faltan.length && !fallas.length) return null;
  const partes = [...faltan.map((f) => `${NOMBRE_FUENTE_BANCO[f.fuente]}: ${f.ultima ? `último dato del ${dia(f.ultima)}` : "sin ningún archivo"}`), ...fallas];
  const titulo = faltan.length ? `Bancos: ${faltan.length === 1 ? "falta un archivo" : `faltan ${faltan.length} archivos`}` : fallas.length === 1 ? "Bancos: falló una lectura" : `Bancos: fallaron ${fallas.length} lecturas`;
  return { titulo, texto: `${partes.join(" · ")}.`.slice(0, 480) };
}

/** Se avisa una vez al día y desde las 9 a. m. de Panamá, cuando ya se pudo subir lo de ayer. */
export const tocaAvisar = (ultimoDia: string | null, hoy: string, ahora: number) => ultimoDia !== hoy && new Date(ahora - 5 * 3_600_000).getUTCHours() >= 9;
