// Pedidos Dropi › Cierre de mes (19 dic 2026, migración 1052): cerrar un mes marca cada orden terminada con su cierre y guarda la foto de
// las cifras. Aquí están los nombres, la lectura de lo que devuelve la base y las revisiones que se muestran antes de cerrar. Sin React,
// para poder probarlo.

import type { SupabaseClient } from "@supabase/supabase-js";

const MESES_CORTOS = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];

/** «2026-09-01» → «CIERRE SEP-2026» (como la marca de la hoja). */
export function etiquetaCierre(mes: string): string {
  const m = Number(mes.slice(5, 7));
  return `CIERRE ${MESES_CORTOS[m - 1] ?? "?"}-${mes.slice(0, 4)}`;
}

/** «2026-09-01» → «septiembre de 2026». */
export function nombreMes(mes: string): string {
  return new Date(`${mes.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString("es-PA", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** Un mes se puede cerrar cuando ya terminó: el mes en curso no. `hoyPanama` es «AAAA-MM-DD». */
export function mesTerminado(mes: string, hoyPanama: string): boolean {
  return mes.slice(0, 7) < hoyPanama.slice(0, 7);
}

export interface PrevioCierre {
  /** Entregadas de este mes (o de meses ya cerrados, que estaban en camino) que todavía no tienen cierre: entran. */
  entregadas: number;
  devueltas: number;
  /** Siniestros anotados para este mes: entran. */
  siniestrosDelMes: number;
  siniestrosOtroMes: number;
  siniestrosSinDecidir: number;
  /** Siguen en camino: quedan «Pendiente» y entran al cierre del mes en que terminen. */
  enCamino: number;
  /** Sin terminar y con más de 30 días: la lectura diaria ya no las actualiza. */
  viejasSinTerminar: number;
  yaMarcadas: number;
}

const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0)) || 0;

export function leerPrevio(crudo: unknown): PrevioCierre {
  const r = (crudo ?? {}) as Record<string, unknown>;
  return {
    entregadas: num(r.entregadas),
    devueltas: num(r.devueltas),
    siniestrosDelMes: num(r.siniestros_del_mes),
    siniestrosOtroMes: num(r.siniestros_otro_mes),
    siniestrosSinDecidir: num(r.siniestros_sin_decidir),
    enCamino: num(r.en_camino),
    viejasSinTerminar: num(r.viejas_sin_terminar),
    yaMarcadas: num(r.ya_marcadas),
  };
}

export interface CierreGuardado {
  mes: string;
  cerradoEn: string;
  cerradoPor: string | null;
  ordenesMarcadas: number;
  entregadas: number;
  devueltas: number;
  siniestros: number;
  costeProductos: number | null;
  /** El resumen del mes al cerrar (lo que muestra Pedidos Dropi › Resumen). */
  resumen: Record<string, unknown>;
}

export function leerCierre(f: Record<string, unknown>): CierreGuardado {
  return {
    mes: String(f.mes).slice(0, 10),
    cerradoEn: String(f.cerrado_en ?? ""),
    cerradoPor: typeof f.cerrado_por === "string" ? f.cerrado_por : null,
    ordenesMarcadas: num(f.ordenes_marcadas),
    entregadas: num(f.entregadas),
    devueltas: num(f.devueltas),
    siniestros: num(f.siniestros),
    costeProductos: f.coste_productos === null || f.coste_productos === undefined ? null : num(f.coste_productos),
    resumen: (f.resumen ?? {}) as Record<string, unknown>,
  };
}

export interface MovimientoTardio {
  id: string;
  fecha: string;
  tipo: string;
  monto: number;
  descripcion: string | null;
  referencia: string;
  guia: string | null;
  estado: string;
}

export function leerTardios(crudo: unknown): { total: number; filas: MovimientoTardio[] } {
  const r = (crudo ?? {}) as Record<string, unknown>;
  const filas = Array.isArray(r.filas) ? (r.filas as Record<string, unknown>[]) : [];
  return {
    total: num(r.total),
    filas: filas.map((f) => ({
      id: String(f.dropi_id ?? ""),
      fecha: String(f.fecha ?? ""),
      tipo: String(f.tipo ?? ""),
      monto: num(f.monto),
      descripcion: typeof f.descripcion === "string" ? f.descripcion : null,
      referencia: String(f.ref ?? ""),
      guia: typeof f.guia === "string" ? f.guia : null,
      estado: String(f.estado ?? ""),
    })),
  };
}

/** Una cosa para mirar antes de cerrar. `aviso`: conviene arreglarla pero no impide cerrar. */
export interface Revision {
  id: string;
  nivel: "ok" | "info" | "aviso";
  texto: string;
  /** A dónde ir a arreglarlo. */
  href?: string;
  etiquetaHref?: string;
}

export interface DatosRevision {
  previo: PrevioCierre;
  /** Alertas del Seguimiento de guías de ese mes (cuántas guías de cada una). */
  alertas: Partial<Record<string, number>>;
  /** Unidades de productos que no se pudieron costear y entregadas sin el detalle de sus productos (null = no se calcula). */
  costos: { unidadesSinCosto: number; ordenesSinDetalle: number } | null;
  /** Meses anteriores con pedidos que todavía no se cerraron. */
  mesesAnterioresAbiertos: string[];
  mes: string;
}

const n = (v: number) => v.toLocaleString("es");

/** Lo que se muestra en «Antes de cerrar»: lo que entra, lo que se queda y lo que conviene revisar. */
export function revisionesDeCierre(d: DatosRevision): Revision[] {
  const { previo: p } = d;
  const lista: Revision[] = [];
  lista.push({ id: "entran", nivel: "ok", texto: `Entran al cierre: ${n(p.entregadas)} entregadas, ${n(p.devueltas)} devueltas y ${n(p.siniestrosDelMes)} siniestros anotados para este mes.` });
  if (p.enCamino > 0) lista.push({ id: "en_camino", nivel: "info", texto: `${n(p.enCamino)} órdenes siguen en camino: quedan «Pendiente» y entran al cierre del mes en que terminen.` });
  if (p.siniestrosSinDecidir > 0)
    lista.push({ id: "siniestros", nivel: "aviso", texto: `${n(p.siniestrosSinDecidir)} siniestros sin decidir: no entran a ningún cierre hasta que anotes en qué mes se cuentan.`, href: "/pedidos-dropi/seguimiento", etiquetaHref: "Decidirlos" });
  if (p.siniestrosOtroMes > 0) lista.push({ id: "siniestros_otro", nivel: "info", texto: `${n(p.siniestrosOtroMes)} siniestros están anotados para otro mes y no entran a este.` });
  const nombresAlerta: [string, string][] = [
    ["sin_pago", "entregadas sin pago"],
    ["pago_distinto", "entregadas con un pago distinto del esperado"],
    ["pagada_y_cobrada", "pagadas y luego cobradas de vuelta"],
    ["cobro_sin_pago", "cobros sin pago anterior"],
    ["pagada_sin_entregar", "pagadas sin estar entregadas"],
    ["devolucion_por_confirmar", "devoluciones por confirmar en bodega"],
    ["devolucion_sin_llegada", "devoluciones que no llegaron a bodega"],
    ["sin_guia", "terminadas sin número de guía"],
  ];
  for (const [codigo, nombre] of nombresAlerta) {
    const cuantas = d.alertas[codigo] ?? 0;
    if (cuantas > 0) lista.push({ id: `alerta_${codigo}`, nivel: "aviso", texto: `${n(cuantas)} ${nombre} (Seguimiento).`, href: `/pedidos-dropi/seguimiento?mes=${d.mes}&alerta=${codigo}`, etiquetaHref: "Verlas" });
  }
  if (d.costos && d.costos.unidadesSinCosto > 0)
    lista.push({ id: "costos", nivel: "aviso", texto: `${n(d.costos.unidadesSinCosto)} unidades entregadas sin costo de producto: el coste del mes queda incompleto.`, href: `/pedidos-dropi/costos?mes=${d.mes}`, etiquetaHref: "Corregir" });
  if (d.costos && d.costos.ordenesSinDetalle > 0)
    lista.push({ id: "detalle", nivel: "aviso", texto: `${n(d.costos.ordenesSinDetalle)} entregadas sin el detalle de sus productos: en Actualizar Dropi (Panamá) pulsa «Traer historial completo».`, href: "/publicaciones-dropi/actualizar", etiquetaHref: "Actualizar Dropi" });
  if (p.viejasSinTerminar > 0)
    lista.push({ id: "viejas", nivel: "aviso", texto: `${n(p.viejasSinTerminar)} órdenes llevan más de 30 días sin terminar y la lectura diaria ya no las actualiza: con «Traer historial completo» se vuelven a leer.`, href: "/publicaciones-dropi/actualizar", etiquetaHref: "Actualizar Dropi" });
  if (d.mesesAnterioresAbiertos.length > 0)
    lista.push({ id: "anteriores", nivel: "info", texto: `Meses anteriores sin cerrar: ${d.mesesAnterioresAbiertos.map(etiquetaCierre).join(", ")}. Sus órdenes esperan su propio cierre y no entran a este.` });
  return lista;
}

/** Lee lo que la base devuelve de `dropi_cierre_previo`. Un error se devuelve como valor (con la 1052 sin correr, un aviso claro). */
export async function cargarPrevioCierre(supabase: SupabaseClient, paisId: string, mes: string): Promise<PrevioCierre | { error: string }> {
  const { data, error } = await supabase.rpc("dropi_cierre_previo", { p_pais: paisId, p_mes: mes });
  if (error) return { error: /dropi_cierre_previo|schema cache|does not exist/i.test(error.message) ? "Falta correr en Supabase la migración 1052 (Cierre de mes)." : `No se pudo leer el cierre: ${error.message}` };
  return leerPrevio(data);
}

/** Los meses ya cerrados de un país (sin la 1052, ninguno). */
export async function cargarCierres(supabase: SupabaseClient, paisId: string): Promise<CierreGuardado[]> {
  const { data, error } = await supabase.from("dropi_cierres").select("mes, cerrado_en, cerrado_por, ordenes_marcadas, entregadas, devueltas, siniestros, coste_productos, resumen").eq("pais_id", paisId).order("mes");
  if (error) return [];
  return (data ?? []).map((f) => leerCierre(f as Record<string, unknown>));
}
