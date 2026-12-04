// Financiamientos por país y cuentas entre países (migración 0996, pedido de María José, Oceans, 2 dic 2026). Parte pura,
// con prueba en `financiamientos.test.ts`. La usan la pantalla Tesorería › Préstamos del grupo › Financiamientos, sus
// acciones y Cuentas por cobrar y por pagar.
//
// Un financiamiento es lo que un financista (Ortoped&Co SPA: 20 % por ciclo) fondea de una orden de compra. En Préstamos del
// grupo son hasta tres movimientos del financista con la empresa del país de la compra: el capital (`prestamo`), lo que
// cobra (`costo`, que entra al costo del producto en Costos de producto) y el pago que se le hace (`abono`). Si el país
// que paga no es el de la compra, el pago deja además un préstamo del que pagó al otro (la cuenta por cobrar y por pagar
// entre países), unido al pago con `vinculo_de`.

import { leerOrdenes, type MovGrupo, type TipoMovGrupo } from "./prestamos-grupo";

const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

// ---------------------------------------------------------------------------------------------
// Segmentos
// ---------------------------------------------------------------------------------------------
export const SEGMENTOS = [
  { clave: "financiamientos", etiqueta: "Financiamientos" },
  { clave: "entre_paises", etiqueta: "Entre países" },
  { clave: "intertiendas", etiqueta: "Intertiendas" },
  { clave: "proveedores", etiqueta: "Proveedores" },
  { clave: "clientes", etiqueta: "Clientes" },
  { clave: "socios", etiqueta: "Socios" },
  { clave: "otros", etiqueta: "Otros" },
] as const;
export type Segmento = (typeof SEGMENTOS)[number]["clave"];
export const esSegmento = (v: unknown): v is Segmento => SEGMENTOS.some((s) => s.clave === v);
export const etiquetaSegmento = (s: Segmento) => SEGMENTOS.find((x) => x.clave === s)?.etiqueta ?? s;

/** El segmento de un movimiento del grupo: el que tiene escrito o, si no, el que sale de quiénes son las partes. */
export function segmentoDeMovimiento(
  m: { segmento?: string | null; financiamiento?: string | null; vinculoDe?: string | null },
  claseAcreedor: string | undefined,
  claseDeudor: string | undefined,
): Segmento {
  // Entre dos empresas del grupo es siempre un préstamo entre países (sin interés), aunque venga de pagar el financiamiento
  // de otro país o se haya guardado como «financiamientos» antes del 4 dic 2026.
  if (claseAcreedor === "empresa" && claseDeudor === "empresa" && (!esSegmento(m.segmento) || m.segmento === "financiamientos")) return "entre_paises";
  if (esSegmento(m.segmento)) return m.segmento;
  if (m.financiamiento || claseAcreedor === "financista" || claseDeudor === "financista") return "financiamientos";
  if (claseAcreedor === "socio" || claseDeudor === "socio") return "socios";
  if (claseAcreedor === "empresa" && claseDeudor === "empresa") return "entre_paises";
  return "otros";
}

/** El segmento de un documento de la cartera: el escrito o, si no, el que sale de dónde vino. */
export function segmentoDeCartera(d: { segmento?: string | null; origen?: string | null }): Segmento {
  if (esSegmento(d.segmento)) return d.segmento;
  if (d.origen === "dropi" || d.origen === "tiendas" || d.origen === "fulfillment") return "clientes";
  return "otros";
}

// ---------------------------------------------------------------------------------------------
// Países
// ---------------------------------------------------------------------------------------------
/** Los prefijos de las órdenes de compra que no salen de Compras (los de antes de los ECOM, de ClickUp). */
/** El país de cada prefijo de orden de compra (lista de María José, 4 dic 2026). Los de Compras mandan sobre estos. */
export const PREFIJOS_FIJOS: Record<string, string> = {
  ECOM01: "PA",
  ECOM02: "MX",
  ECOM03: "CR",
  ECOM04: "VE",
  ECOM05: "GT",
  ECOM06: "HN",
  ECOM07: "IT",
  ECOM08: "NI",
  ECOM09: "SV",
  ECOM10: "CO",
  PA: "PA",
  CR: "CR",
  MX: "MX",
  CO: "CO",
};

/** Días que se le dan al financista para devolverle (fecha del pago al proveedor + 70: el 4 dic vence el 12 feb). */
export const DIAS_DEVOLUCION = 70;

/** La fecha de devolución sugerida para un financiamiento pagado al proveedor en `fecha` (AAAA-MM-DD). */
export function venceSugerido(fecha: string, dias: number = DIAS_DEVOLUCION): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return null;
  const t = Date.parse(`${fecha}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  return new Date(t + dias * 86_400_000).toISOString().slice(0, 10);
}

/** El prefijo de un código de orden: «ECOM03-0016» → «ECOM03», «PA-00151» → «PA». */
export function prefijoDeOrden(codigo: string): string | null {
  const m = /^([A-Z]+\d{0,2})-\d{3,6}$/.exec(codigo.trim().toUpperCase());
  return m ? m[1] : null;
}

/**
 * El país de la compra de un financiamiento, por el prefijo de su primera orden. `prefijos` son los de Compras (prefijo →
 * país, de `wms_compras_correlativo`); mandan sobre los fijos. Sin orden reconocible, null (se elige a mano).
 */
export function paisDeOrdenes(ordenes: string[], prefijos: Map<string, string>): string | null {
  for (const o of ordenes) {
    const p = prefijoDeOrden(o);
    if (!p) continue;
    const pais = prefijos.get(p) ?? PREFIJOS_FIJOS[p];
    if (pais && /^[A-Z]{2}$/.test(pais)) return pais;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Lectura del export de ClickUp («Financiamientos Ortoped&Co SPA»)
// ---------------------------------------------------------------------------------------------
export interface FinanciamientoClickup {
  tarea: string;
  nombre: string;
  ordenes: string[];
  /** COMPLETE en ClickUp: ya se le devolvió al financista. */
  pagado: boolean;
  /** Cuándo el financista le pagó al proveedor: la fecha del capital. */
  fecha: string;
  inversion: number;
  /** Porcentaje que cobra (20 = 20 %). */
  porcentaje: number;
  utilidad: number;
  retorno: number;
  llegada: string | null;
  /** Cuándo hay que devolverle (llegada + condición de pago). */
  vence: string | null;
}

export interface LecturaFinanciamientos {
  financiamientos: FinanciamientoClickup[];
  omitidas: { fila: number; motivo: string }[];
}

const texto = (v: unknown) => (v === null || v === undefined ? "" : String(v)).trim();
const numero = (v: unknown) => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const n = Number(texto(v).replace(/[$\s,]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

/** Una fecha de una celda: ISO («2026-06-18», con hora o sin ella), «18/06/2026» o un número de serie de Excel. */
export function fechaDeCelda(v: unknown): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
  if (typeof v === "number" && v > 20_000 && v < 80_000) return new Date(Date.UTC(1899, 11, 30) + v * 86_400_000).toISOString().slice(0, 10);
  const s = texto(v);
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

/** Los códigos de orden de un nombre de tarea (también los de antes: «PA-00151», «CO-00005»). */
export const ordenesDeNombre = (nombre: string) => leerOrdenes(nombre);

/** Lee el export de ClickUp: busca la fila de títulos («Task ID») y toma cada tarea. */
export function leerFinanciamientosClickup(filas: unknown[][]): LecturaFinanciamientos {
  const idxCab = filas.findIndex((f) => f.some((c) => texto(c) === "Task ID"));
  const omitidas: LecturaFinanciamientos["omitidas"] = [];
  if (idxCab < 0) return { financiamientos: [], omitidas: [{ fila: 0, motivo: "No encontré la fila de títulos («Task ID»)." }] };
  const cab = filas[idxCab].map((c) => texto(c).toLowerCase());
  const col = (...nombres: string[]) => cab.findIndex((c) => nombres.some((n) => c.startsWith(n)));
  const c = {
    id: col("task id"),
    nombre: col("task name"),
    estado: col("status"),
    fecha: col("fecha de pago proveedor", "start date"),
    inversion: col("inversión", "inversion"),
    pct: col("porcentaje"),
    utilidad: col("utilidad"),
    retorno: col("retorno"),
    llegada: col("fecha de llegada"),
    vence: col("fecha de pago (date)"),
  };
  const financiamientos: FinanciamientoClickup[] = [];
  const vistas = new Set<string>();
  for (let i = idxCab + 1; i < filas.length; i++) {
    const f = filas[i];
    const tarea = texto(f[c.id]);
    const nombre = texto(f[c.nombre]);
    if (!tarea && !nombre) continue;
    const fila = i + 1;
    if (!tarea) {
      omitidas.push({ fila, motivo: `«${nombre}» no trae Task ID.` });
      continue;
    }
    if (vistas.has(tarea)) {
      omitidas.push({ fila, motivo: `La tarea ${tarea} está repetida.` });
      continue;
    }
    const inversion = r2(numero(f[c.inversion]));
    const fecha = fechaDeCelda(f[c.fecha]);
    if (!(inversion > 0) || !fecha) {
      omitidas.push({ fila, motivo: `${nombre || tarea}: sin inversión o sin fecha de pago al proveedor.` });
      continue;
    }
    vistas.add(tarea);
    const porcentaje = numero(f[c.pct]);
    const utilidadLeida = numero(f[c.utilidad]);
    const utilidad = r2(utilidadLeida > 0 ? utilidadLeida : (inversion * porcentaje) / 100);
    const retornoLeido = numero(f[c.retorno]);
    const vence = fechaDeCelda(f[c.vence]);
    financiamientos.push({
      tarea,
      nombre,
      ordenes: ordenesDeNombre(nombre),
      pagado: /complete|completad|pagad/i.test(texto(f[c.estado])),
      fecha,
      inversion,
      porcentaje,
      utilidad,
      retorno: r2(retornoLeido > 0 ? retornoLeido : inversion + utilidad),
      llegada: fechaDeCelda(f[c.llegada]),
      vence: vence && vence >= fecha ? vence : null,
    });
  }
  return { financiamientos, omitidas };
}

/**
 * Los retornos de órdenes de Costa Rica que pagó Panamá: según el estado de cuenta de Francis del 1 dic 2026, son los 117
 * financiamientos de Costa Rica que se devolvieron hasta el 24 sep 2026 (US$187.615,20, cuadra exacto con ClickUp). De los
 * 43 que se devolvieron después, 26 los pagó Costa Rica y 17 todavía no se pagan: esos quedan «por confirmar».
 */
export const CORTE_RETORNOS_CR_PAGADOS_POR_PA = "2026-09-24";

export type MotivoPaisPaga = "panama" | "francis_cr" | "transito" | "por_confirmar";

/**
 * Quién paga un financiamiento al importarlo de ClickUp (se confirma al registrar el pago):
 *  - Los que todavía no se devuelven quedan «por confirmar»: quién paga se sabe cerca de la fecha de pago (María José,
 *    4 dic 2026).
 *  - Los de Panamá ya devueltos los pagó Panamá.
 *  - Los de Costa Rica ya devueltos hasta el corte de Francis, Panamá.
 *  - Los demás ya devueltos (México, Costa Rica después del corte, otros países) quedan por confirmar: el pago no se
 *    registra hasta saber quién lo hizo. Los de México que pagó Panamá los marca el estado de cuenta de Francis al importarlo.
 */
export function paisPagaInicial(f: Pick<FinanciamientoClickup, "pagado" | "vence">, paisFinanciado: string | null): { pais: string | null; motivo: MotivoPaisPaga } {
  if (!f.pagado) return { pais: null, motivo: "transito" };
  if (paisFinanciado === "PA") return { pais: "PA", motivo: "panama" };
  if (paisFinanciado === "CR" && f.vence && f.vence <= CORTE_RETORNOS_CR_PAGADOS_POR_PA) return { pais: "PA", motivo: "francis_cr" };
  return { pais: null, motivo: "por_confirmar" };
}

// ---------------------------------------------------------------------------------------------
// Movimientos de un financiamiento
// ---------------------------------------------------------------------------------------------
export interface FilaMovNueva {
  origen_clave: string;
  financiamiento: string | null;
  acreedor_id: string;
  deudor_id: string;
  tipo: TipoMovGrupo;
  fecha: string;
  vence: string | null;
  monto: number;
  concepto: string;
  ordenes: string[];
  pais_financiado: string | null;
  pais_paga: string | null;
  segmento: Segmento;
  nota: string | null;
}

export const claveFinanciamientoClickup = (tarea: string) => `clickup:${tarea}`;
/** La clave del préstamo entre países que deja un pago (`clave` del pago al financista). */
export const claveCruce = (clavePago: string) => `cruce:${clavePago}`;

const nombrePais = (pais: string, nombres: Map<string, string>) => nombres.get(pais) ?? pais;

/**
 * Los movimientos de un financiamiento de ClickUp: capital y costo siempre; el pago, si ClickUp dice que se devolvió y se
 * sabe quién pagó. El deudor del financista es la empresa del país de la compra (o Panamá, si no se sabe el país).
 */
export function movimientosDeFinanciamiento(
  f: FinanciamientoClickup,
  d: { financistaId: string; financista: string; paisFinanciado: string | null; paisPaga: string | null; partePais: Map<string, string>; nombres: Map<string, string> },
): FilaMovNueva[] {
  const pais = d.paisFinanciado ?? "PA";
  const deudor = d.partePais.get(pais);
  if (!deudor) return [];
  const clave = claveFinanciamientoClickup(f.tarea);
  const base = {
    financiamiento: clave,
    acreedor_id: d.financistaId,
    deudor_id: deudor,
    ordenes: f.ordenes,
    pais_financiado: d.paisFinanciado,
    pais_paga: d.paisPaga,
    segmento: "financiamientos" as const,
    vence: f.vence,
    nota: null,
  };
  const filas: FilaMovNueva[] = [
    { ...base, origen_clave: `${clave}:1`, tipo: "prestamo", fecha: f.fecha, monto: f.inversion, concepto: `Financiamiento ${d.financista} · ${f.nombre}`.slice(0, 300) },
  ];
  if (f.utilidad > 0) filas.push({ ...base, origen_clave: `${clave}:2`, tipo: "costo", fecha: f.fecha, monto: f.utilidad, concepto: `Costo del financiamiento (${f.porcentaje} %) · ${f.nombre}`.slice(0, 300) });
  if (f.pagado && d.paisPaga) {
    const fecha = f.vence ?? f.fecha;
    filas.push({
      ...base,
      origen_clave: `${clave}:3`,
      tipo: "abono",
      fecha,
      vence: null,
      monto: f.retorno,
      concepto: `Retorno pagado a ${d.financista} · ${f.nombre} (pagó ${nombrePais(d.paisPaga, d.nombres)})`.slice(0, 300),
    });
  }
  return filas;
}

/**
 * El préstamo entre países que deja un pago de un financiamiento hecho por otro país: el que pagó le prestó al país de la
 * compra. Null si pagó el mismo país o falta alguna de las dos empresas.
 */
export function cruceDePago(
  pago: { clave: string; fecha: string; monto: number; ordenes: string[]; financiamiento: string; nombre: string },
  paisPaga: string | null,
  paisFinanciado: string | null,
  partePais: Map<string, string>,
  nombres: Map<string, string>,
): FilaMovNueva | null {
  if (!paisPaga || !paisFinanciado || paisPaga === paisFinanciado) return null;
  const acreedor = partePais.get(paisPaga);
  const deudor = partePais.get(paisFinanciado);
  if (!acreedor || !deudor || !(pago.monto > 0)) return null;
  return {
    origen_clave: claveCruce(pago.clave),
    financiamiento: pago.financiamiento,
    acreedor_id: acreedor,
    deudor_id: deudor,
    tipo: "prestamo",
    fecha: pago.fecha,
    vence: null,
    monto: r2(pago.monto),
    concepto: `${nombrePais(paisPaga, nombres)} pagó el financiamiento de ${nombrePais(paisFinanciado, nombres)} · ${pago.nombre}`.slice(0, 300),
    ordenes: pago.ordenes,
    pais_financiado: paisFinanciado,
    pais_paga: paisPaga,
    // Lo que un país le debe a otro por pagarle su financiamiento es un préstamo entre países, sin interés: no es del
    // financista (María José, 4 dic 2026).
    segmento: "entre_paises",
    nota: null,
  };
}

// ---------------------------------------------------------------------------------------------
// La vista de cada financiamiento
// ---------------------------------------------------------------------------------------------
export interface MovFin extends MovGrupo {
  financiamiento: string | null;
  paisFinanciado: string | null;
  paisPaga: string | null;
  vinculoDe: string | null;
  origenClave: string | null;
  /** El pago por lote (migración 1002) del que sale un abono. */
  pagoId?: string | null;
}

export type EstadoFinanciamiento = "pagado" | "parcial" | "por_pagar" | "vencido" | "por_confirmar";
export const ETIQUETA_ESTADO_FIN: Record<EstadoFinanciamiento, string> = {
  pagado: "Pagado",
  parcial: "Pagado en parte",
  por_pagar: "Pendiente de pago",
  vencido: "Vencido",
  por_confirmar: "Por confirmar quién pagó",
};

export interface Financiamiento {
  clave: string;
  financistaId: string;
  deudorId: string;
  nombre: string;
  ordenes: string[];
  paisFinanciado: string | null;
  paisPaga: string | null;
  fecha: string;
  vence: string | null;
  inversion: number;
  costo: number;
  porcentaje: number | null;
  retorno: number;
  pagado: number;
  pendiente: number;
  pagos: { id: string; pagoId: string | null; fecha: string; monto: number; paisPaga: string | null; cruce: number }[];
  estado: EstadoFinanciamiento;
  /** Lo que el país que pagó le cobra al de la compra por este financiamiento. */
  cruces: number;
  origen: string;
}

/** Los financiamientos (agrupados por `financiamiento`) con lo pagado y lo pendiente. `porConfirmar` = claves sin pagador conocido. */
export function financiamientosDe(movs: MovFin[], financistas: Set<string>, hoy: string, porConfirmar: Set<string> = new Set()): Financiamiento[] {
  const grupos = new Map<string, MovFin[]>();
  for (const m of movs) if (m.financiamiento) grupos.set(m.financiamiento, [...(grupos.get(m.financiamiento) ?? []), m]);
  const salida: Financiamiento[] = [];
  for (const [clave, lista] of grupos) {
    const capital = lista.filter((m) => m.tipo === "prestamo" && financistas.has(m.acreedorId) && !m.vinculoDe);
    if (!capital.length) continue;
    const c0 = capital.sort((a, b) => a.fecha.localeCompare(b.fecha))[0];
    const deDeuda = lista.filter((m) => financistas.has(m.acreedorId) && !m.vinculoDe);
    const inversion = r2(capital.reduce((a, m) => a + m.monto, 0));
    const costo = r2(deDeuda.filter((m) => m.tipo === "costo").reduce((a, m) => a + m.monto, 0));
    const abonos = deDeuda.filter((m) => m.tipo === "abono").sort((a, b) => a.fecha.localeCompare(b.fecha));
    const cruces = lista.filter((m) => m.vinculoDe);
    const pagos = abonos.map((a) => ({
      id: a.id,
      pagoId: a.pagoId ?? null,
      fecha: a.fecha,
      monto: a.monto,
      paisPaga: a.paisPaga,
      cruce: r2(cruces.filter((x) => x.vinculoDe === a.id).reduce((s, x) => s + x.monto, 0)),
    }));
    const retorno = r2(inversion + costo);
    const pagado = r2(pagos.reduce((a, p) => a + p.monto, 0));
    const pendiente = r2(Math.max(0, retorno - pagado));
    const estado: EstadoFinanciamiento =
      pendiente <= 0.005 ? "pagado" : porConfirmar.has(clave) ? "por_confirmar" : pagado > 0.005 ? "parcial" : c0.vence && c0.vence < hoy ? "vencido" : "por_pagar";
    salida.push({
      clave,
      financistaId: c0.acreedorId,
      deudorId: c0.deudorId,
      nombre: c0.concepto.replace(/^Financiamiento [^·]*·\s*/, ""),
      ordenes: [...new Set(lista.flatMap((m) => m.ordenes))],
      paisFinanciado: c0.paisFinanciado,
      // Quién pagó lo dice el último pago; sin pagos, lo que se haya anotado (si no, «por confirmar»).
      paisPaga: [...pagos].reverse().find((p) => p.paisPaga)?.paisPaga ?? c0.paisPaga,
      fecha: c0.fecha,
      vence: c0.vence,
      inversion,
      costo,
      porcentaje: inversion > 0 ? Math.round((costo / inversion) * 10_000) / 100 : null,
      retorno,
      pagado,
      pendiente,
      pagos,
      estado,
      cruces: r2(cruces.reduce((a, m) => a + m.monto, 0)),
      origen: c0.origenClave?.startsWith("clickup:") ? "clickup" : "sistema",
    });
  }
  return salida.sort((a, b) => b.fecha.localeCompare(a.fecha) || a.nombre.localeCompare(b.nombre));
}

/**
 * Para registrar un pago de un financiamiento por su orden (estado de cuenta de Francis): el financiamiento con esa orden
 * que todavía tiene pendiente, primero el que vence antes. Null si no hay ninguno.
 */
export function financiamientoParaPago(fins: Financiamiento[], orden: string, monto: number): Financiamiento | null {
  const o = orden.trim().toUpperCase();
  const candidatos = fins
    .filter((f) => f.ordenes.some((x) => x.toUpperCase() === o) && f.pendiente > 0.005)
    .sort((a, b) => (a.vence ?? a.fecha).localeCompare(b.vence ?? b.fecha) || a.fecha.localeCompare(b.fecha));
  return candidatos.find((f) => f.pendiente + 0.01 >= monto) ?? candidatos[0] ?? null;
}

// ---------------------------------------------------------------------------------------------
// Pagos por lote (migración 1002)
// ---------------------------------------------------------------------------------------------
/** Código de un pago al financista: «PAG-0007». */
export const codigoPago = (numero: number | null | undefined) => (numero ? `PAG-${String(numero).padStart(4, "0")}` : "PAG");

export interface LineaPago {
  clave: string;
  monto: number;
}

/**
 * Revisa las órdenes que cubre un pago por lote: cada una con un monto mayor a cero y no más que su pendiente (con un
 * centavo de holgura), sin repetir. Devuelve las líneas limpias y el total, o el motivo por el que no se puede.
 */
export function revisarPagoLote(lineas: LineaPago[], fins: Pick<Financiamiento, "clave" | "nombre" | "pendiente">[]): { lineas: LineaPago[]; total: number } | { error: string } {
  if (!lineas.length) return { error: "Marca al menos una orden." };
  if (lineas.length > 300) return { error: "Un pago cubre como mucho 300 órdenes." };
  const vistas = new Set<string>();
  const salida: LineaPago[] = [];
  for (const l of lineas) {
    if (vistas.has(l.clave)) return { error: "Una orden está repetida." };
    vistas.add(l.clave);
    const f = fins.find((x) => x.clave === l.clave);
    if (!f) return { error: "Una de las órdenes ya no existe." };
    const monto = r2(l.monto);
    if (!Number.isFinite(monto) || monto <= 0) return { error: `${f.nombre}: el monto debe ser mayor a cero.` };
    if (monto > r2(f.pendiente) + 0.01) return { error: `${f.nombre}: el monto pasa lo pendiente (${f.pendiente.toFixed(2)}).` };
    salida.push({ clave: l.clave, monto });
  }
  return { lineas: salida, total: r2(salida.reduce((a, l) => a + l.monto, 0)) };
}

// ---------------------------------------------------------------------------------------------
// Documentos del grupo para Cuentas por cobrar y por pagar
// ---------------------------------------------------------------------------------------------
export interface DocGrupo {
  /** `grupo:<movimiento>:cobrar|pagar` */
  id: string;
  movimientoId: string;
  clase: "cobrar" | "pagar";
  pais: string | null;
  contraparte: string;
  segmento: Segmento;
  fecha: string;
  vence: string | null;
  concepto: string;
  ordenes: string[];
  monto: number;
  abonado: number;
  saldo: number;
  abonos: { fecha: string; monto: number }[];
}

/**
 * Lo que el grupo se debe, como documentos de la cartera de cada país: cada préstamo o costo es una cuenta por cobrar en el
 * país del que prestó y una cuenta por pagar en el del que debe (solo empresas del grupo con país). Lo abonado sale de los
 * abonos del par, que pagan primero lo que vence antes (`abonosPorCargo`). Los aportes de capital no son deuda.
 */
export function documentosDelGrupo(
  movs: (MovGrupo & { segmento?: string | null; financiamiento?: string | null; vinculoDe?: string | null })[],
  partes: Map<string, { nombre: string; clase: string; pais: string | null }>,
  aplicados: Map<string, { fecha: string; monto: number }[]>,
): DocGrupo[] {
  const docs: DocGrupo[] = [];
  for (const m of movs) {
    if (m.tipo === "abono" || m.naturaleza === "aporte") continue;
    const a = partes.get(m.acreedorId);
    const b = partes.get(m.deudorId);
    if (!a || !b) continue;
    const abonos = (aplicados.get(m.id) ?? []).map((x) => ({ fecha: x.fecha, monto: x.monto }));
    const abonado = r2(abonos.reduce((s, x) => s + x.monto, 0));
    const segmento = segmentoDeMovimiento(m, a.clase, b.clase);
    const comun = { movimientoId: m.id, segmento, fecha: m.fecha, vence: m.vence, concepto: m.concepto, ordenes: m.ordenes, monto: m.monto, abonado, saldo: r2(m.monto - abonado), abonos };
    if (a.clase === "empresa" && a.pais) docs.push({ ...comun, id: `grupo:${m.id}:cobrar`, clase: "cobrar", pais: a.pais, contraparte: b.nombre });
    if (b.clase === "empresa" && b.pais) docs.push({ ...comun, id: `grupo:${m.id}:pagar`, clase: "pagar", pais: b.pais, contraparte: a.nombre });
  }
  return docs;
}

// ---------------------------------------------------------------------------------------------
// Estados de cuenta entre países (los Excel de Francis)
// ---------------------------------------------------------------------------------------------
export interface PartidaEstado {
  /** `excel:<deudor>-<acreedor>:<huella>`: volver a importar no la repite. */
  clave: string;
  tipo: "pago_financiamiento" | "prestamo" | "costo" | "abono";
  fecha: string | null;
  monto: number;
  concepto: string;
  ordenes: string[];
  /** De qué deuda o abono del Excel sale. */
  seccion: string;
  parcial: boolean;
}

export interface EstadoCuentaLeido {
  /** Quien debe y a quién, en código de país. */
  deudor: string;
  acreedor: string;
  corte: string | null;
  partidas: PartidaEstado[];
  /** Lo que el Excel dice pero no se importa como partida (con el monto, para comparar). */
  informativo: { concepto: string; monto: number; nota: string }[];
  /** Totales que trae el Excel, para comprobar la lectura. */
  totalDeuda: number | null;
  totalAbonos: number | null;
}

const PAISES_NOMBRE: [RegExp, string][] = [
  [/m[ée]xico/i, "MX"],
  [/costa\s*rica/i, "CR"],
  [/panam[áa]/i, "PA"],
  [/venezuela/i, "VE"],
  [/colombia/i, "CO"],
  [/honduras/i, "HN"],
];
const paisDeTexto = (s: string) => PAISES_NOMBRE.find(([re]) => re.test(s))?.[1] ?? null;

/** Huella corta y estable (FNV-1a de 32 bits en base 36). */
export function huella(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/** «Transferencia S28770 ($8,404.80 + $74.90)» → [8404.80, 74.90]. */
function montoConComision(s: string): [number, number] | null {
  const m = /\(\s*\$?([\d.,]+)\s*\+\s*\$?([\d.,]+)\s*\)/.exec(s);
  if (!m) return null;
  const n = (t: string) => Number(t.replace(/,/g, ""));
  const a = n(m[1]);
  const b = n(m[2]);
  return Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0 ? [a, b] : null;
}

/** Las hojas de un estado de cuenta de Francis («Estado de cuenta: lo que México le debe a Panamá»). */
export function leerEstadoCuenta(hojas: { nombre: string; filas: unknown[][] }[]): EstadoCuentaLeido | { error: string } {
  const todas = hojas.flatMap((h) => h.filas.map((f) => f.map(texto)));
  const titulo = todas.flat().find((c) => /lo que .+ le debe a /i.test(c)) ?? "";
  const m = /lo que (.+?) le debe a (.+?)\s*$/i.exec(titulo);
  const deudor = m ? paisDeTexto(m[1]) : null;
  const acreedor = m ? paisDeTexto(m[2]) : null;
  if (!deudor || !acreedor || deudor === acreedor) return { error: "No reconozco el estado de cuenta: el título debe decir «lo que <país> le debe a <país>»." };
  const corteTexto = todas.flat().find((c) => /^corte al /i.test(c)) ?? "";
  const corte = fechaDeCelda(/(\d{1,2}\/\d{1,2}\/\d{4})/.exec(corteTexto)?.[1] ?? "");
  const partidas: PartidaEstado[] = [];
  const informativo: EstadoCuentaLeido["informativo"] = [];
  const vistas = new Map<string, number>();
  const agregar = (p: Omit<PartidaEstado, "clave">) => {
    const base = `${p.tipo}|${p.fecha ?? ""}|${p.concepto}|${p.monto.toFixed(2)}`;
    const n = (vistas.get(base) ?? 0) + 1;
    vistas.set(base, n);
    partidas.push({ ...p, clave: `excel:${deudor}-${acreedor}:${huella(`${base}|${n}`)}` });
  };
  const fila = (h: { filas: unknown[][] }, i: number) => h.filas[i] ?? [];
  const hoja = (re: RegExp) => hojas.find((h) => re.test(h.nombre));

  // 1. «Detalle de deudas»: secciones «Deuda N – …» con sus órdenes o transferencias.
  const detalle = hoja(/detalle/i);
  if (detalle) {
    let seccion = "";
    let esFin = false;
    for (let i = 0; i < detalle.filas.length; i++) {
      const f = fila(detalle, i);
      const t0 = texto(f[0]);
      if (/^deuda\s*\d+/i.test(t0)) {
        seccion = t0;
        esFin = /financiamiento/i.test(t0);
        continue;
      }
      if (!seccion || /^subtotal|^total/i.test(t0)) continue;
      const fecha = fechaDeCelda(f[0]);
      const concepto = texto(f[1]);
      const monto = r2(numero(f[2]));
      if (!fecha || !concepto || !(monto > 0)) continue;
      const ordenes = leerOrdenes(concepto);
      const parcial = /parcial/i.test(concepto);
      const conCom = montoConComision(concepto);
      if (esFin && ordenes.length) {
        agregar({ tipo: "pago_financiamiento", fecha, monto, concepto: `Pago del financiamiento ${concepto}`, ordenes, seccion, parcial });
      } else if (conCom && Math.abs(conCom[0] + conCom[1] - monto) < 0.02) {
        agregar({ tipo: "prestamo", fecha, monto: r2(conCom[0]), concepto: concepto.replace(/\s*\(.*\)\s*$/, ""), ordenes, seccion, parcial });
        agregar({ tipo: "costo", fecha, monto: r2(conCom[1]), concepto: `Comisión bancaria e ITBMS · ${concepto.replace(/\s*\(.*\)\s*$/, "")}`, ordenes, seccion, parcial: false });
      } else {
        agregar({ tipo: "prestamo", fecha, monto, concepto: ordenes.length ? `Pago de la orden ${concepto}` : concepto, ordenes, seccion, parcial });
      }
    }
  }

  // 2. «Otros pagos»: préstamo, mercancía y comisión (sin fecha en el Excel: van con la fecha de corte).
  const otros = hoja(/otros/i);
  if (otros) {
    for (let i = 0; i < otros.filas.length; i++) {
      const f = fila(otros, i);
      const concepto = texto(f[0]);
      const monto = r2(numero(f[1]));
      if (!concepto || !(monto > 0) || /^total|^porcentaje|retornos pagados/i.test(concepto)) continue;
      agregar({ tipo: /comisi/i.test(concepto) ? "costo" : "prestamo", fecha: corte, monto, concepto, ordenes: leerOrdenes(concepto), seccion: "Otros pagos", parcial: false });
    }
  }

  // 3. «Abonos»: cada «Abono N – fecha» junta sus órdenes o transferencias en un solo abono.
  const abonos = hoja(/abono/i);
  if (abonos) {
    let lineas: { fecha: string | null; concepto: string; monto: number }[] = [];
    let intro = "";
    for (let i = 0; i < abonos.filas.length; i++) {
      const f = fila(abonos, i);
      const t0 = texto(f[0]);
      const resumen = /^abono\s*(\d+)\s*[–-]\s*(\d{1,2}\/\d{1,2}\/\d{4})\s*$/i.exec(t0);
      if (resumen) {
        if (lineas.length) {
          const total = r2(lineas.reduce((a, x) => a + x.monto, 0));
          const ordenes = [...new Set(lineas.flatMap((x) => leerOrdenes(x.concepto)))];
          const fecha = fechaDeCelda(resumen[2]) ?? lineas[0].fecha;
          const detalleTexto = intro.replace(/^abono\s*\d+\s*[–-]\s*/i, "").replace(/:\s*$/, "");
          agregar({ tipo: "abono", fecha, monto: total, concepto: `Abono ${resumen[1]}${detalleTexto ? ` · ${detalleTexto}` : ""}`.slice(0, 300), ordenes, seccion: `Abono ${resumen[1]}`, parcial: false });
        }
        lineas = [];
        intro = "";
        continue;
      }
      if (/^abono\s*\d+\s*[–-]/i.test(t0) && !texto(f[2])) {
        intro = t0;
        continue;
      }
      const fecha = fechaDeCelda(f[0]);
      const monto = r2(numero(f[2]));
      if (fecha && monto > 0) lineas.push({ fecha, concepto: texto(f[1]), monto });
    }
  }

  // Lo del resumen que no tiene detalle en el libro (los retornos de órdenes): se muestra para comparar.
  const resumen = hoja(/resumen/i);
  let totalDeuda: number | null = null;
  let totalAbonos: number | null = null;
  if (resumen) {
    for (const f of resumen.filas) {
      const t0 = texto(f[0]);
      const ultimo = numero(f[f.length - 1] ?? f[2]);
      const montoCelda = numero(f[2]) || numero(f[1]);
      if (/^retornos/i.test(t0) && montoCelda > 0) informativo.push({ concepto: t0, monto: r2(montoCelda), nota: texto(f[1]) });
      if (/en tránsito|en transito/i.test(t0) && montoCelda > 0) informativo.push({ concepto: t0, monto: r2(montoCelda), nota: texto(f[1]) });
      if (/^total deuda/i.test(t0) && ultimo > 0) totalDeuda = r2(ultimo);
      if (/^total abonado/i.test(t0) && ultimo > 0) totalAbonos = r2(ultimo);
    }
  }
  if (!partidas.length) return { error: "No encontré deudas ni abonos en el estado de cuenta." };
  return { deudor, acreedor, corte, partidas, informativo, totalDeuda, totalAbonos };
}
