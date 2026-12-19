// Agente de Compras: las partes puras de una corrida (parámetros, avisos y texto de respaldo). Sin base ni red, con prueba (`avisos.test.ts`).

import type { GrupoSku } from "./datos";
import { estimarDemanda, estimarPlazo, estimarVentaSostenida, evaluarCobertura, diasDeRotacion, MAX_DIAS_INVENTARIO, ORDEN_NIVEL, ritmoRealDeLotes, rotacionDeLotes, topePorRotacion, VENTANA_LARGA, ventaDePlanificacion, type Cobertura, type Demanda, type Nivel, type PlazoEstimado, type RotacionLote } from "./motor";

export interface Parametros {
  paises: string[];
  margenDias: number;
  coberturaDias: number;
  plazoDefectoDias: number;
  /** Los días de inventario máximos que se aceptan, al ritmo real de los lotes anteriores (tope de lo que se pide). */
  maxDiasInventario: number;
  /** ¿Manda aviso «Para ti» al equipo de Compras? Arranca apagado: primero lo revisa un administrador. */
  avisar: boolean;
}

const POR_DEFECTO: Parametros = { paises: ["PA"], margenDias: 7, coberturaDias: 30, plazoDefectoDias: 45, maxDiasInventario: MAX_DIAS_INVENTARIO, avisar: false };

const entero = (v: unknown, defecto: number, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : defecto;
};

/** Lee los parámetros guardados (con topes razonables); lo que falte o venga raro se reemplaza por el valor por defecto. */
export function leerParametros(json: unknown): Parametros {
  const p = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
  const paises = Array.isArray(p.paises) ? p.paises.filter((x): x is string => typeof x === "string" && /^[A-Z]{2}$/.test(x)) : [];
  return {
    paises: paises.length ? paises : POR_DEFECTO.paises,
    margenDias: entero(p.margen_dias, POR_DEFECTO.margenDias, 0, 60),
    coberturaDias: entero(p.cobertura_dias, POR_DEFECTO.coberturaDias, 7, 180),
    plazoDefectoDias: entero(p.plazo_defecto_dias, POR_DEFECTO.plazoDefectoDias, 5, 240),
    maxDiasInventario: entero(p.max_dias_inventario, POR_DEFECTO.maxDiasInventario, 30, 365),
    avisar: p.avisar === true,
  };
}

/** Un producto con aviso, con todo lo que se usó para decidir (queda guardado para poder revisar por qué lo avisó). */
export interface Aviso {
  clave: string;
  skuId: string;
  codigo: string;
  nombre: string;
  nivel: Exclude<Nivel, "ok">;
  stock: number;
  /** La venta por día con la que se calcula (la de hoy, o el tope de 1,5 veces la sostenida si hoy hay un pico). */
  porDia: number;
  /** Lo que vende hoy (ponderando las últimas semanas). Igual a `porDia` salvo que haya un pico. */
  porDiaHoy: number;
  /** Lo que vendía por día antes de las últimas 4 semanas (hasta 180 días a la venta); null si no hay historia suficiente. */
  porDiaSostenida: number | null;
  /** Hoy vende mucho más que lo sostenido: se pide según el tope y no según el pico. */
  pico: boolean;
  /** Lo que se sugeriría pedir si se tomara la venta de hoy tal cual y sin tope (para comparar). */
  sugeridoSinAjuste: number;
  /** Lo que se pediría con la venta ya recortada pero sin el tope por rotación. */
  sugeridoSinTope: number;
  /** Lo que tarda un lote en venderse (mediana de los últimos lotes); null si no hay base. */
  diasRotacion: number | null;
  /** El ritmo al que se vendieron los últimos lotes (u. por día); null si no hay base. */
  ritmoReal: number | null;
  /** Se recortó lo que se pide: al ritmo real de los lotes anteriores, más de eso dejaría demasiados días de inventario. */
  limitadoPorRotacion: boolean;
  /** Cuánto tardaron en venderse los últimos lotes que llegaron. */
  lotes: RotacionLote[];
  /** La foto comercial del producto. */
  foto: string | null;
  tendencia: Demanda["tendencia"];
  confianza: Demanda["confianza"];
  agotado: boolean;
  diasStock: number | null;
  diasConLoQueViene: number | null;
  huecoDias: number;
  plazoDias: number;
  plazoOrigen: PlazoEstimado["origen"];
  enCamino: number;
  comprasEnCamino: { numero: string; etapa: string; unidades: number; etaDias: number | null }[];
  cotizaciones: { numero: string; etapa: string; unidades: number }[];
  sugerido: number;
  motivo: string;
}

/** Las cuentas de un país: el aviso de cada producto que no alcanza. Pura (sin base), para poder probarla. */
export function calcularAvisos(grupos: GrupoSku[], plazosPais: number[], p: Parametros, hoy: string): { avisos: Aviso[]; evaluados: number; origenes: Record<string, number> } {
  const avisos: Aviso[] = [];
  const origenes: Record<string, number> = { producto: 0, pais: 0, defecto: 0 };
  let evaluados = 0;
  for (const g of grupos) {
    if (!g.activo) continue;
    const demanda = estimarDemanda(g.serie, g.stock);
    if (!(demanda.porDia > 0)) continue;
    evaluados++;
    const plazo = estimarPlazo(g.plazos, plazosPais, p.plazoDefectoDias);
    origenes[plazo.origen]++;
    // Lo que de verdad se vende: si hoy hay un pico (más de 1,5 veces lo vendido en seis meses) no se compra según el pico.
    const sostenida = estimarVentaSostenida(g.serieLarga);
    const plan = ventaDePlanificacion(demanda.porDia, sostenida);
    const cobertura = (porDia: number): Cobertura =>
      evaluarCobertura({
        porDia,
        stock: g.stock,
        enCamino: g.comprometidas.map((l) => ({ unidades: l.unidades, etaDias: l.etaDias })),
        plazoDias: plazo.dias,
        margenDias: p.margenDias,
        coberturaDias: p.coberturaDias,
      });
    const c0 = cobertura(plan.porDia);
    if (c0.nivel === "ok") continue;
    // Tope por rotación: no se pide más de lo que se vende en lo que tarda de verdad un lote en rotar (los lotes anteriores, en orden de llegada).
    const desde = new Date(Date.parse(`${hoy}T00:00:00Z`) - (VENTANA_LARGA - 1) * 86_400_000).toISOString().slice(0, 10);
    const sumaVentas = [...g.ventasPorDia.values()].reduce((t, x) => t + x, 0);
    const lotes = rotacionDeLotes(g.lotes, g.ventasPorDia, hoy, { stock: g.stock, desde, ritmo: sumaVentas > 0 ? plan.porDia : 0 });
    const diasRotacion = diasDeRotacion(lotes);
    const ritmoReal = ritmoRealDeLotes(lotes);
    const tope = topePorRotacion(plan.porDia, ritmoReal, p.maxDiasInventario, p.coberturaDias);
    const limitado = tope !== null && c0.sugerido > tope;
    const c: Cobertura = limitado ? { ...c0, sugerido: tope } : c0;
    // Con tan pocas ventas (menos de 6 en 30 días) la estimación no es confiable: nunca es «urgente» ni «pedir» (no manda aviso) y un
    // «vigilar» sería ruido. Lo que sí vende y se agotó queda en la lista como «vigilar», marcado como poca venta.
    let nivel = c0.nivel;
    if (demanda.confianza === "baja") {
      if (nivel === "vigilar") continue;
      nivel = "vigilar";
    }
    avisos.push({
      clave: g.sku.id,
      skuId: g.sku.id,
      codigo: g.sku.codigo,
      nombre: g.sku.nombre,
      nivel,
      stock: g.stock,
      porDia: Math.round(plan.porDia * 100) / 100,
      porDiaHoy: Math.round(demanda.porDia * 100) / 100,
      porDiaSostenida: sostenida ? Math.round(sostenida.porDia * 100) / 100 : null,
      pico: plan.pico,
      sugeridoSinAjuste: plan.pico ? cobertura(demanda.porDia).sugerido : c0.sugerido,
      sugeridoSinTope: c0.sugerido,
      diasRotacion,
      ritmoReal: ritmoReal === null ? null : Math.round(ritmoReal * 100) / 100,
      limitadoPorRotacion: limitado,
      lotes,
      foto: g.foto,
      tendencia: demanda.tendencia,
      confianza: demanda.confianza,
      agotado: demanda.agotado,
      diasStock: c.diasStock === null ? null : Math.round(c.diasStock),
      diasConLoQueViene: c.diasConLoQueViene === null ? null : Math.round(c.diasConLoQueViene),
      huecoDias: c.huecoDias,
      plazoDias: plazo.dias,
      plazoOrigen: plazo.origen,
      enCamino: g.comprometidas.reduce((t, l) => t + l.unidades, 0),
      comprasEnCamino: g.comprometidas.map((l) => ({ numero: l.numero, etapa: l.etapa, unidades: l.unidades, etaDias: l.etaDias })),
      cotizaciones: g.cotizaciones,
      sugerido: c.sugerido,
      motivo: (demanda.confianza === "baja" ? `Vende muy poco (${demanda.netas30} u. en 30 días): estimación poco confiable. ` : "") + (plan.pico ? `Hoy vende ${Math.round(demanda.porDia)} al día, pero antes de las últimas 4 semanas vendía ${Math.round(sostenida!.porDia)}: se calcula con ${Math.round(plan.porDia)} para no comprar de más. ` : "") + (limitado ? `Los últimos lotes se vendieron a ${Math.round(ritmoReal! * 10) / 10} u. por día (~${diasRotacion} días cada uno): se limita a ${tope} u., que son ${p.maxDiasInventario} días a ese ritmo (sin el tope serían ${c0.sugerido}). ` : "") + c.motivo,
    });
  }
  avisos.sort((a, b) => ORDEN_NIVEL[a.nivel] - ORDEN_NIVEL[b.nivel] || (a.diasConLoQueViene ?? 0) - (b.diasConLoQueViene ?? 0) || b.porDia - a.porDia);
  return { avisos, evaluados, origenes };
}

export const ETIQUETA_NIVEL: Record<Exclude<Nivel, "ok">, string> = { urgente: "Urgente", pedir: "Pedir ya", vigilar: "Vigilar" };

/** El resumen cuando la IA no está disponible: lo mismo, armado por código. */
export function resumenSinIA(pais: string, avisos: Aviso[], evaluados: number): string {
  if (!avisos.length) return `${pais}: ${evaluados} productos con ventas revisados y todos alcanzan hasta que llegue una compra nueva.`;
  const n = (nivel: Nivel) => avisos.filter((a) => a.nivel === nivel).length;
  const primeros = avisos
    .filter((a) => a.nivel !== "vigilar")
    .slice(0, 5)
    .map((a) => `${a.nombre} (${ETIQUETA_NIVEL[a.nivel].toLowerCase()}: para ${a.diasStock ?? 0} días, pedir ~${a.sugerido} u.)`);
  return `${pais}: de ${evaluados} productos con ventas, ${n("urgente")} urgentes, ${n("pedir")} por pedir ya y ${n("vigilar")} por vigilar.${primeros.length ? ` Primero: ${primeros.join("; ")}.` : ""}`;
}

