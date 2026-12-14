// Test productos › testeo automático (14 dic 2026, pedido de Hernán). El testing se pausó en octubre porque salían
// demasiados productos y se gastaba mucho: ~3.000 USD al mes por ~48 winners, y el 69 % del gasto se iba en perdedores.
// Esto deja listo lo que se puede hacer sin tocar Meta:
//   1. leer de Meta las métricas de cada test en curso (las escribía el equipo a mano),
//   2. avisar cuándo pausar un test que ya se ve perdido (reglas sacadas de 611 tests reales, jun–oct 2026),
//   3. decidir winner o fallido al terminar, con su prioridad (ALTA si CPA < 2, Normal de 2 a 4),
//   4. llevar el cupo del mes (tests y gasto), y
//   5. estimar la probabilidad de winner de un candidato con lo que dicen los tests ya hechos.
// Crear o pausar campañas en Meta NO está aquí: queda para el final, con Jhokser. Lógica pura, con prueba.

import { cpa, cpm, ctr, cvr, efectividad, hookRate, type Resultados } from "@/lib/meta-ads/metricas";

/** El criterio del winner: CPA menor a 4 USD (el mismo de `informe.ts`, confirmado por Hernán el 14 dic 2026). */
export const CPA_WINNER = 4;
/** Prioridad ALTA con CPA menor a 2 USD; de 2 a 4, Normal. */
export const CPA_PRIORIDAD_ALTA = 2;

/** Con este gasto el test ya corrió completo (el presupuesto es de 30 USD y se gastaban 20–24 en las 12 h). */
export const GASTO_TEST_COMPLETO = 20;
/** Una campaña pausada con menos gasto que esto no se decide sola (pudo pausarse por otra razón: anuncio rechazado, error). */
export const GASTO_MINIMO_DECIDIR = 5;

/**
 * Reglas de corte (cuándo pausar). Simuladas con los 611 tests de jun–oct 2026: juntas ahorran ~25 % del gasto y se
 * habrían perdido ~6 de 173 winners. La del CTR es la más segura: a los 6 USD con CTR menor a 2 %, 1 winner de 173.
 */
export const CORTE_CTR = { gasto: 6, ctrMenorA: 2 } as const;
export const CORTE_SIN_COMPRAS = { gasto: 8 } as const;
export const CORTE_CPA = { gasto: 14, cpaMayorA: 7 } as const;

/**
 * Solo se leen los tests de los últimos días: uno que lleva más en «Testeando» quedó olvidado (en dic 2026 había 4 de
 * octubre) y no se decide solo; lo cierra una persona.
 */
export const DIAS_LECTURA_TEST = 3;

/** La fecha de test más vieja que todavía se lee, «AAAA-MM-DD», contando desde hoy. */
export function fechaMinimaLectura(hoy: string): string {
  const d = new Date(`${hoy}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - DIAS_LECTURA_TEST);
  return d.toISOString().slice(0, 10);
}

/** Un test en curso que ya no se lee porque es viejo (con fecha de test anterior a la mínima). */
export const esTestOlvidado = (fechaTest: string | null, hoy: string): boolean => fechaTest !== null && fechaTest < fechaMinimaLectura(hoy);

export interface CampanaDeTest {
  /** La cuenta publicitaria, «act_123». */
  act: string | null;
  /** El id de la campaña en Meta. */
  campanaId: string | null;
  /** El nombre exacto de la campaña que el link filtraba. */
  nombre: string | null;
}

/**
 * Lo que dice el link de la campaña que el equipo pega en el test (un link de Ads Manager): la cuenta (`act=`), el id
 * (`selected_campaign_ids=`) y el nombre (el filtro «SEARCH_BY_CAMPAIGN_GROUP_NAME»). También acepta solo el id.
 */
export function campanaDeUrl(texto: string | null | undefined): CampanaDeTest {
  const vacio: CampanaDeTest = { act: null, campanaId: null, nombre: null };
  let t = (texto ?? "").trim();
  if (!t) return vacio;
  // Pegado sin «https://» (pasa al copiar de la barra del navegador).
  if (/^(www\.)?(adsmanager\.|business\.)?facebook\.com\//i.test(t)) t = `https://${t}`;
  if (/^\d{6,25}$/.test(t)) return { ...vacio, campanaId: t };
  let url: URL;
  try {
    url = new URL(t);
  } catch {
    return vacio;
  }
  const act = url.searchParams.get("act")?.match(/^(?:act_)?(\d{5,25})$/)?.[1];
  const campanaId = url.searchParams.get("selected_campaign_ids")?.split(",")[0]?.match(/^\d{6,25}$/)?.[0] ?? null;
  return { act: act ? `act_${act}` : null, campanaId, nombre: nombreDelFiltro(url.searchParams.get("filter_set")) };
}

/** «SEARCH_BY_CAMPAIGN_GROUP_NAME-STRING_SET␞CONTAINS_ALL␞["NOMBRE"]» → «NOMBRE». Solo el primer nombre. */
function nombreDelFiltro(filtro: string | null): string | null {
  if (!filtro || !/CAMPAIGN_GROUP_NAME/.test(filtro)) return null;
  // El valor viene como ["NOMBRE"] o, en la variante STRING, como "[\"NOMBRE\"]": se quita la envoltura de afuera.
  const valor = (filtro.split("\u001e").pop() ?? "").replace(/\\"/g, '"').replace(/^"\[/, "[").replace(/\]"$/, "]");
  const nombre = valor.match(/"([^"]+)"/)?.[1] ?? valor.replace(/^[\s["]+|[\s\]"]+$/g, "");
  const limpio = nombre.trim();
  return limpio && limpio.length <= 300 ? limpio : null;
}

export interface MetricasTest {
  gasto: number;
  compras: number;
  cpa: number | null;
  ctr: number | null;
  hookRate: number | null;
  cpm: number | null;
  cvr: number | null;
  efectividad: number | null;
}

const dos = (n: number | null): number | null => (n === null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100);
/** Las columnas de porcentaje son numeric(5,2): nada por encima de 999.99. */
const pct = (n: number | null): number | null => (n === null ? null : Math.min(999.99, dos(n) ?? 0));

/** Las métricas del test con las mismas fórmulas de Anuncios Meta (las que coinciden con la hoja «Control de Testing»). */
export function metricasDe(r: Resultados): MetricasTest {
  return {
    gasto: dos(r.gasto) ?? 0,
    compras: Math.round(r.compras),
    cpa: dos(cpa(r)),
    ctr: pct(ctr(r)),
    hookRate: pct(hookRate(r)),
    cpm: dos(cpm(r)),
    cvr: pct(cvr(r)),
    efectividad: pct(efectividad(r)),
  };
}

const usd = (n: number) => `${n.toFixed(2).replace(".", ",")} USD`;
const porc = (n: number) => `${n.toFixed(1).replace(".", ",")} %`;

/** Por qué pausar un test que todavía corre; null si va bien (o si todavía no gastó lo suficiente para saber). */
export function alertaCorte(m: Pick<MetricasTest, "gasto" | "compras" | "cpa" | "ctr">): string | null {
  if (m.gasto >= CORTE_CTR.gasto && m.ctr !== null && m.ctr < CORTE_CTR.ctrMenorA) return `CTR de ${porc(m.ctr)} con ${usd(m.gasto)} gastados (menos de ${CORTE_CTR.ctrMenorA} %)`;
  if (m.gasto >= CORTE_SIN_COMPRAS.gasto && m.compras === 0) return `Sin compras con ${usd(m.gasto)} gastados`;
  if (m.gasto >= CORTE_CPA.gasto && m.cpa !== null && m.cpa > CORTE_CPA.cpaMayorA) return `CPA de ${usd(m.cpa)} con ${usd(m.gasto)} gastados (más de ${CORTE_CPA.cpaMayorA} USD)`;
  return null;
}

export type Decision = "winner" | "fallido";

/**
 * El resultado del test, cuando ya se puede dar: con el gasto completo (20 USD o más) decide el CPA; con la campaña
 * pausada, también, salvo que casi no haya gastado o que vaya ganando (un winner a medias lo confirma una persona).
 */
export function decisionTest(m: Pick<MetricasTest, "gasto" | "cpa">, campanaActiva: boolean): Decision | null {
  const gana = m.cpa !== null && m.cpa < CPA_WINNER;
  if (m.gasto >= GASTO_TEST_COMPLETO) return gana ? "winner" : "fallido";
  if (campanaActiva || m.gasto < GASTO_MINIMO_DECIDIR) return null;
  return gana ? null : "fallido";
}

export type Prioridad = "alta" | "normal";

/** La prioridad de un winner por su CPA; null si no es winner (o no tiene CPA). */
export function prioridadDe(cpaTest: number | null): Prioridad | null {
  if (cpaTest === null || cpaTest >= CPA_WINNER) return null;
  return cpaTest < CPA_PRIORIDAD_ALTA ? "alta" : "normal";
}

export const ETIQUETA_PRIORIDAD: Record<Prioridad, string> = { alta: "ALTA", normal: "Normal" };

/** Los estados que cuentan para el cupo del mes: lo que se lanzó a Meta (en curso o ya con resultado). */
const ESTADOS_DEL_CUPO = new Set(["testeando", "winner", "enviado_a_compras", "fallido"]);

export interface UsoMes {
  tests: number;
  gasto: number;
}

/** Cuántos tests y cuánto gasto lleva el mes «AAAA-MM» (por la fecha del test). */
export function usoDelMes(tests: { fechaTest: string | null; estado: string; gasto: number | null }[], mes: string): UsoMes {
  let n = 0;
  let gasto = 0;
  for (const t of tests) {
    if (!t.fechaTest?.startsWith(mes) || !ESTADOS_DEL_CUPO.has(t.estado)) continue;
    n++;
    gasto += t.gasto ?? 0;
  }
  return { tests: n, gasto: Math.round(gasto * 100) / 100 };
}

export interface Tope {
  /** Máximo de tests al mes; null = sin tope. */
  tests: number | null;
  /** Máximo de gasto al mes en USD; null = sin tope. */
  gasto: number | null;
}

/** Lo que queda del cupo; null en lo que no tiene tope. */
export function cupoRestante(uso: UsoMes, tope: Tope): { tests: number | null; gasto: number | null; agotado: boolean } {
  const tests = tope.tests === null ? null : Math.max(0, tope.tests - uso.tests);
  const gasto = tope.gasto === null ? null : Math.max(0, Math.round((tope.gasto - uso.gasto) * 100) / 100);
  // Un test gasta ~20 USD: con menos que eso ya no alcanza para otro.
  return { tests, gasto, agotado: tests === 0 || (gasto !== null && gasto < GASTO_TEST_COMPLETO) };
}

// ── Probabilidad de winner de un candidato ─────────────────────────────────────────────────────────────────────────

/** Normaliza una categoría para comparar «Cocina 🍳» con «cocina»: sin emojis, acentos ni mayúsculas. */
export function claveCategoria(c: string | null | undefined): string | null {
  const k = (c ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}/ ]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return k || null;
}

/** El tramo de precio de la oferta: los precios que se usan son 29,99 · 34,99 · 39,99 · 49,99. */
export function tramoPrecio(p: number | null | undefined): string | null {
  if (p === null || p === undefined || !Number.isFinite(p) || p <= 0) return null;
  if (p < 32) return "hasta 31,99";
  if (p < 37) return "32 a 36,99";
  if (p < 45) return "37 a 44,99";
  return "45 o más";
}

interface Conteo {
  tests: number;
  winners: number;
}

export interface TasasHistoricas {
  /** De cada test con resultado, cuántos ganaron (0 a 1). */
  base: number;
  total: number;
  porCategoria: Map<string, Conteo & { nombre: string }>;
  porPrecio: Map<string, Conteo>;
}

const ES_WINNER = new Set(["winner", "enviado_a_compras"]);

/** Las tasas de winner de los tests ya terminados (winner o fallido), por categoría y por tramo de precio. */
export function tasasHistoricas(tests: { estado: string; categoria: string | null; oferta: number | null }[]): TasasHistoricas {
  const porCategoria = new Map<string, Conteo & { nombre: string }>();
  const porPrecio = new Map<string, Conteo>();
  let total = 0;
  let winners = 0;
  for (const t of tests) {
    const gano = ES_WINNER.has(t.estado);
    if (!gano && t.estado !== "fallido") continue;
    total++;
    if (gano) winners++;
    const k = claveCategoria(t.categoria);
    if (k) {
      const c = porCategoria.get(k) ?? { tests: 0, winners: 0, nombre: t.categoria!.trim() };
      c.tests++;
      if (gano) c.winners++;
      porCategoria.set(k, c);
    }
    const tp = tramoPrecio(t.oferta);
    if (tp) {
      const c = porPrecio.get(tp) ?? { tests: 0, winners: 0 };
      c.tests++;
      if (gano) c.winners++;
      porPrecio.set(tp, c);
    }
  }
  return { base: total ? winners / total : 0, total, porCategoria, porPrecio };
}

/** Cuántos tests «imaginarios» a la tasa general se suman a cada grupo: con pocos tests, la tasa del grupo se acerca a la general. */
const SUAVIZADO = 10;
/** Con menos tests terminados que esto, no se estima nada. */
export const MINIMO_TESTS_PARA_ESTIMAR = 30;

export interface Estimacion {
  /** Probabilidad de winner, de 0 a 100. */
  porcentaje: number;
  /** Qué la explica, en palabras: «Cocina: 25 de 55 ganaron (45 %)». */
  motivos: string[];
}

const tasaSuavizada = (c: Conteo, base: number) => (c.winners + SUAVIZADO * base) / (c.tests + SUAVIZADO);

/**
 * La probabilidad de que un candidato salga winner, por su categoría y su precio de venta comparados con los tests ya
 * hechos. Parte de la tasa general y la ajusta por cada dato que tenga; null si todavía no hay historia suficiente.
 */
export function probabilidadWinner(candidato: { categoria: string | null; precioVenta: number | null }, tasas: TasasHistoricas): Estimacion | null {
  if (tasas.total < MINIMO_TESTS_PARA_ESTIMAR || tasas.base <= 0) return null;
  let p = tasas.base;
  const motivos: string[] = [`Promedio de todos los tests: ${Math.round(tasas.base * 100)} %`];
  const cat = tasas.porCategoria.get(claveCategoria(candidato.categoria) ?? "");
  if (cat) {
    p *= tasaSuavizada(cat, tasas.base) / tasas.base;
    motivos.push(`${cat.nombre}: ${cat.winners} de ${cat.tests} ganaron (${Math.round((cat.winners / cat.tests) * 100)} %)`);
  } else if (candidato.categoria) {
    motivos.push(`${candidato.categoria}: sin tests de esa categoría`);
  }
  const tramo = tramoPrecio(candidato.precioVenta);
  const pre = tramo ? tasas.porPrecio.get(tramo) : undefined;
  if (tramo && pre) {
    p *= tasaSuavizada(pre, tasas.base) / tasas.base;
    motivos.push(`Precio ${tramo} USD: ${pre.winners} de ${pre.tests} ganaron (${Math.round((pre.winners / pre.tests) * 100)} %)`);
  }
  return { porcentaje: Math.round(Math.min(0.9, Math.max(0.02, p)) * 100), motivos };
}
