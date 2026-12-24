// Pedidos Dropi › Seguimiento de guías y dinero (19 dic 2026, migración 1051): que cada guía se cierre. La base (`dropi_seguimiento_guias`)
// dice, de un rango de pedidos, qué guías NO están limpias y por qué; aquí se lee ese resultado y se le ponen nombres. Sin React, para poder
// probarlo.

import type { SupabaseClient } from "@supabase/supabase-js";

export type CodigoAlerta = "sin_pago" | "pagada_sin_entregar" | "pagada_y_cobrada" | "cobro_sin_pago" | "devolucion_por_confirmar" | "devolucion_sin_llegada" | "sin_guia" | "pago_distinto";

export interface InfoAlerta {
  codigo: CodigoAlerta;
  titulo: string;
  /** Qué significa y qué hacer. */
  ayuda: string;
  /** «destructive»: dinero que salió o no entró; «warning»: falta un dato; «info»: solo para revisar. */
  gravedad: "destructive" | "warning" | "info";
}

/** Las alertas, en el orden en que se muestran. */
export const ALERTAS: InfoAlerta[] = [
  { codigo: "sin_pago", titulo: "Entregada sin pago", ayuda: "Dropi la marcó entregada pero no hay ningún pago de ganancia en la billetera. Es normal los primeros días; si pasan de una semana, reclámala.", gravedad: "destructive" },
  { codigo: "pago_distinto", titulo: "Pago distinto del esperado", ayuda: "Lo que Dropi pagó (sumando todos los pagos de la orden) no es lo que Dropi dice que debía pagar. Varios pagos que suman lo esperado no son alerta. Reclama la diferencia o revisa si hubo un ajuste.", gravedad: "destructive" },
  { codigo: "pagada_y_cobrada", titulo: "Pagada y luego cobrada de vuelta", ayuda: "Dropi pagó la ganancia y después la cobró por corregir el estado de la guía. El neto muestra lo que quedó.", gravedad: "destructive" },
  { codigo: "cobro_sin_pago", titulo: "Cobro sin pago anterior", ayuda: "Dropi cobró por corregir el estado de la guía pero en la billetera no aparece el pago que corrige (puede ser de un mes que no se ha leído).", gravedad: "destructive" },
  { codigo: "pagada_sin_entregar", titulo: "Pagada sin estar entregada", ayuda: "Dropi ya pagó la ganancia pero la orden no figura ENTREGADO: normalmente hay que actualizar su estado en Dropi.", gravedad: "warning" },
  { codigo: "devolucion_por_confirmar", titulo: "Devolución por confirmar", ayuda: "Dropi la da por devuelta pero no tiene la etiqueta «Dev Confirmada por Bodega»: despacho no la ha escaneado. Si llegó, falta escanearla; si no, valídala con Dropi. Sale de aquí sola cuando Dropi la confirma. Las de la bodega B280 no cuentan: regresan a Dropi.", gravedad: "warning" },
  { codigo: "devolucion_sin_llegada", titulo: "Devolución que no llegó a bodega", ayuda: "Lleva más de 30 días desde el pedido y Dropi todavía la tiene en camino de vuelta. Cuando despacho la escanea en Dropi sale de aquí sola. Si ya llegó, falta escanearla; si no, reclámala. Las de la bodega B280 no cuentan: regresan a Dropi.", gravedad: "warning" },
  { codigo: "sin_guia", titulo: "Pedido sin guía", ayuda: "La orden está entregada o devuelta pero no tiene número de guía guardado. Hay que leerla otra vez de Dropi (historial completo) o anotarla.", gravedad: "warning" },
];
export const INFO_ALERTA = new Map(ALERTAS.map((a) => [a.codigo, a]));

export type Reclamo = "por_reclamar" | "enviado" | "pagado_dropi" | "devuelto";

export const RECLAMOS: { valor: Reclamo; etiqueta: string }[] = [
  { valor: "por_reclamar", etiqueta: "Por reclamar" },
  { valor: "enviado", etiqueta: "Reclamo enviado" },
  { valor: "pagado_dropi", etiqueta: "Pagado por Dropi" },
  { valor: "devuelto", etiqueta: "Devuelto" },
];
export const ETIQUETA_RECLAMO = new Map(RECLAMOS.map((r) => [r.valor, r.etiqueta]));
export const esReclamo = (v: unknown): v is Reclamo => RECLAMOS.some((r) => r.valor === v);

export interface MovimientoGuia {
  id: string;
  fecha: string;
  tipo: string;
  monto: number;
  descripcion: string | null;
}

export interface GuiaConAlerta {
  referencia: string;
  guia: string | null;
  estado: string;
  fecha: string;
  bodega: number | null;
  monto: number;
  alerta: CodigoAlerta;
  pagado: number;
  /** Lo que Dropi dice que debía pagar por la orden (migración 1065, detalle de la orden); null si todavía no se ha leído. */
  gananciaEsperada: number | null;
  nPagos: number;
  fechaPago: string | null;
  correcciones: number;
  entradas: number;
  salidas: number;
  /** Lo que entró menos lo que salió de la billetera por esta guía, de cualquier mes. */
  neto: number;
  llegoDespacho: string | null;
  movimientos: MovimientoGuia[];
}

export interface MovimientoSinOrden {
  id: string;
  fecha: string;
  tipo: string;
  monto: number;
  descripcion: string | null;
  referencia: string | null;
  guia: string | null;
}

export interface Siniestro {
  referencia: string;
  guia: string | null;
  estado: string;
  fecha: string;
  monto: number;
  pagado: number;
  reclamo: Reclamo | null;
  cierreMes: string | null;
  observacion: string | null;
}

/** Las devoluciones del período repartidas según la etiqueta «Dev Confirmada por Bodega» (migración 1212). Suman todas las devoluciones. */
export interface DevolucionesPorLlegada {
  confirmadas: number;
  porConfirmar: number;
  /** En estado «Devolución» y con la etiqueta todavía sin leer de Dropi. */
  sinLeer: number;
  enCamino: number;
  /** De la bodega B280: regresan a Dropi. */
  aDropi: number;
}

export interface SeguimientoGuias {
  terminadasLimpias: number;
  enCamino: number;
  noCuentan: number;
  /** Cuántas guías hay de cada alerta (el total real, aunque la lista traiga menos). */
  porAlerta: Record<CodigoAlerta, number>;
  guias: GuiaConAlerta[];
  sinOrden: MovimientoSinOrden[];
  sinOrdenTotal: number;
  siniestros: Siniestro[];
  /** null sin la migración 1212. */
  devoluciones: DevolucionesPorLlegada | null;
}

const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0)) || 0;
const txt = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);
const redondear = (n: number) => Math.round(n * 100) / 100;
const CODIGOS = new Set<string>(ALERTAS.map((a) => a.codigo));

/** Lo que devuelve la función de la base, ya con tipos y sin nada raro. Un dato que no se entiende se deja fuera en vez de romper la página. */
export function leerSeguimiento(crudo: unknown): SeguimientoGuias {
  const r = (crudo ?? {}) as Record<string, unknown>;
  const resumen = (r.resumen ?? {}) as Record<string, unknown>;
  const alertas = (resumen.alertas ?? {}) as Record<string, unknown>;
  const porAlerta = Object.fromEntries(ALERTAS.map((a) => [a.codigo, num(alertas[a.codigo])])) as Record<CodigoAlerta, number>;
  const lista = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);

  const guias: GuiaConAlerta[] = [];
  for (const f of lista(r.filas)) {
    const alerta = String(f.alerta ?? "");
    if (!CODIGOS.has(alerta) || !f.ref) continue;
    const entradas = num(f.entradas);
    const salidas = num(f.salidas);
    guias.push({
      referencia: String(f.ref),
      guia: txt(f.guia),
      estado: String(f.estado ?? ""),
      fecha: String(f.fecha ?? ""),
      bodega: typeof f.bodega_id === "number" ? f.bodega_id : null,
      monto: num(f.monto),
      alerta: alerta as CodigoAlerta,
      pagado: redondear(num(f.pagado)),
      gananciaEsperada: f.ganancia_esperada === null || f.ganancia_esperada === undefined ? null : redondear(num(f.ganancia_esperada)),
      nPagos: num(f.n_pagos),
      fechaPago: txt(f.fecha_pago),
      correcciones: redondear(num(f.correcciones)),
      entradas: redondear(entradas),
      salidas: redondear(salidas),
      neto: redondear(entradas - salidas),
      llegoDespacho: txt(f.llego_despacho),
      movimientos: lista(f.movs).map((m) => ({ id: String(m.id ?? ""), fecha: String(m.fecha ?? ""), tipo: String(m.tipo ?? ""), monto: num(m.monto), descripcion: txt(m.descripcion) })),
    });
  }

  const dev = resumen.devoluciones as Record<string, unknown> | null | undefined;
  return {
    devoluciones: dev ? { confirmadas: num(dev.confirmadas), porConfirmar: num(dev.por_confirmar), sinLeer: num(dev.sin_leer), enCamino: num(dev.en_camino), aDropi: num(dev.a_dropi) } : null,
    terminadasLimpias: num(resumen.terminadas),
    enCamino: num(resumen.en_camino),
    noCuentan: num(resumen.no_cuentan),
    porAlerta,
    guias,
    sinOrden: lista(r.huerfanos).map((h) => ({ id: String(h.dropi_id ?? ""), fecha: String(h.fecha ?? ""), tipo: String(h.tipo ?? ""), monto: num(h.monto), descripcion: txt(h.descripcion), referencia: txt(h.ref), guia: txt(h.guia) })),
    sinOrdenTotal: num(r.huerfanos_total),
    siniestros: lista(r.siniestros).map((s) => ({
      referencia: String(s.ref ?? ""),
      guia: txt(s.guia),
      estado: String(s.estado ?? ""),
      fecha: String(s.fecha ?? ""),
      monto: num(s.monto),
      pagado: redondear(num(s.pagado)),
      reclamo: esReclamo(s.reclamo) ? s.reclamo : null,
      cierreMes: txt(s.cierre_mes),
      observacion: txt(s.observacion),
    })),
  };
}

/** Los días que lleva una orden sin cerrarse (para decir «hace 12 días»). */
export function diasDesde(fecha: string, hoy: string): number {
  const d = (new Date(`${hoy}T12:00:00Z`).getTime() - new Date(`${fecha.slice(0, 10)}T12:00:00Z`).getTime()) / 86400000;
  return Math.max(0, Math.round(d));
}

/** Pide a la base el seguimiento de las guías de pedidos entre dos fechas. Devuelve el error como valor (con la 1051 sin correr, un aviso claro). */
export async function cargarSeguimientoGuias(supabase: SupabaseClient, paisId: string, desde: string, hasta: string): Promise<SeguimientoGuias | { error: string }> {
  const { data, error } = await supabase.rpc("dropi_seguimiento_guias", { p_pais: paisId, p_desde: desde, p_hasta: hasta });
  if (error) {
    return { error: /dropi_seguimiento_guias|schema cache|does not exist/i.test(error.message) ? "Falta correr en Supabase la migración 1051 (Seguimiento de guías)." : `No se pudo leer el seguimiento: ${error.message}` };
  }
  return leerSeguimiento(data);
}
