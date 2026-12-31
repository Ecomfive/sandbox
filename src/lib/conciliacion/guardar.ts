// Escritura de la conciliación bancaria en Supabase (migración 0910). La usan la pantalla «Importar» (en lotes, desde
// Server Actions), las acciones de la página y el script `scripts/finanzas/importar-conciliacion.ts`. Recibe el cliente
// de Supabase: no decide permisos (eso lo hace quien lo llama).

import type { SupabaseClient } from "@supabase/supabase-js";
import { UNIDAD_SIN_ASIGNAR, huella } from "@/lib/finanzas/libro-excel";
import { semanasDelivery, type FilaCierre, type FilaRepartidor, type FilaTiendaSemana } from "./delivery";
import { DIAS_PAGO_COMPRA, DIAS_PAGO_TARJETA, DIAS_RETIRO, FUENTE_VENTAS, clasificarLinea, emparejar, sumarDias, type CobroEmp, type LineaEmp, type LineaParEmp, type MovEmp, type OrdenEmp, type PagoCompraEmp, type Propuesta, type RetiroEmp, type SemanaDel } from "./emparejar";
import { PREFIJO_PAGO_COMPRA } from "./pago-compra";
import { codigoPago } from "@/lib/finanzas/financiamientos";
import { puedeRegistrarIngreso, repartirIngreso, type Reparto, type UnidadIngreso } from "./ingreso";
import { COBROS_DESDE, cuentasDeCobros } from "./cobros-tiendas";
import { enlaceServientrega, sinRepetir, type CobroLeido, type FormatoHoja, type LineaLeida, type MetodoOrden, type OrdenLeida } from "./leer-excel";

/** El origen de lo que se crea en el libro desde la conciliación (`fin_movimientos.origen`). */
export const ORIGEN_CONCILIACION = "conciliacion";

/** Tamaño de cada lote que manda la pantalla (cabe holgado en el límite de 1 MB de una Server Action). */
export const TAMANO_LOTE = 400;

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HUELLA = /^[0-9a-f]{24}#\d{1,5}$/;
const texto = (v: unknown, max: number): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const fecha = (v: unknown): string | null => (typeof v === "string" && FECHA.test(v) ? v : null);
const numero = (v: unknown): number | null => {
  const n = Number(v);
  return typeof v === "number" && Number.isFinite(n) && Math.abs(n) <= 100_000_000 ? Math.round(n * 100) / 100 : null;
};

// ---------------------------------------------------------------------------------------------
// Validación de lo que manda el navegador (no se confía en nada)
// ---------------------------------------------------------------------------------------------

export function validarLinea(v: unknown): LineaLeida | null {
  if (!v || typeof v !== "object") return null;
  const m = v as Record<string, unknown>;
  const f = fecha(m.fecha);
  const monto = numero(m.monto);
  if (!f || !monto || typeof m.huella !== "string" || !HUELLA.test(m.huella)) return null;
  const saldo = m.saldo === null || m.saldo === undefined ? null : numero(m.saldo);
  return {
    hoja: texto(m.hoja, 60) ?? "",
    fila: Number.isInteger(m.fila) ? (m.fila as number) : 0,
    orden: Number.isInteger(m.orden) && (m.orden as number) >= 0 ? Math.min(m.orden as number, 1_000_000) : 0,
    fecha: f,
    descripcion: texto(m.descripcion, 300) ?? "",
    referencia: texto(m.referencia, 80),
    referencia_extra: texto(m.referencia_extra, 120),
    codigo: texto(m.codigo, 20),
    monto,
    saldo,
    tienda: texto(m.tienda, 60),
    estado_excel: texto(m.estado_excel, 40),
    huella: m.huella,
  };
}

const FUENTES = new Set(["yappy", "mipos", "servientrega"]);

export function validarCobro(v: unknown): CobroLeido | null {
  if (!v || typeof v !== "object") return null;
  const m = v as Record<string, unknown>;
  const f = fecha(m.fecha);
  const bruto = numero(m.monto_bruto);
  if (!f || bruto === null || !FUENTES.has(m.fuente as string) || typeof m.huella !== "string" || !HUELLA.test(m.huella)) return null;
  const comision = numero(m.comision ?? 0) ?? 0;
  return {
    fuente: m.fuente as CobroLeido["fuente"],
    fila: Number.isInteger(m.fila) ? (m.fila as number) : 0,
    fecha: f,
    fecha_deposito: fecha(m.fecha_deposito),
    referencia: texto(m.referencia, 60),
    lote: texto(m.lote, 80),
    referencia_banco: typeof m.referencia_banco === "string" && /^\d{3,20}$/.test(m.referencia_banco) ? m.referencia_banco : null,
    orden: texto(m.orden, 40),
    tienda: texto(m.tienda, 60),
    repartidor: texto(m.repartidor, 60),
    metodo: texto(m.metodo, 40),
    monto_bruto: bruto,
    comision,
    anulada: m.anulada === true,
    estado_excel: texto(m.estado_excel, 40),
    huella: m.huella,
    hora: typeof m.hora === "string" && /^\d{2}:\d{2}(:\d{2})?$/.test(m.hora) ? m.hora : null,
    ultimos4: typeof m.ultimos4 === "string" && /^\d{4}$/.test(m.ultimos4) ? m.ultimos4 : null,
    comentario: texto(m.comentario, 300),
    enlace: typeof m.enlace === "string" ? enlaceServientrega(m.enlace) : null,
  };
}

const METODOS = new Set<MetodoOrden>(["yappy", "tarjeta", "servientrega", "efectivo", "transferencia", "cierre"]);

export function validarOrden(v: unknown): OrdenLeida | null {
  if (!v || typeof v !== "object") return null;
  const m = v as Record<string, unknown>;
  const numeroOrden = texto(m.numero, 60);
  const monto = numero(m.monto);
  if (!numeroOrden || !monto || !METODOS.has(m.metodo_pago as MetodoOrden) || typeof m.huella !== "string" || !HUELLA.test(m.huella)) return null;
  return {
    tienda: texto(m.tienda, 60),
    numero: numeroOrden,
    fecha: fecha(m.fecha),
    monto,
    metodo_pago: m.metodo_pago as MetodoOrden,
    repartidor: texto(m.repartidor, 60),
    huella: m.huella,
  };
}

// ---------------------------------------------------------------------------------------------
// Guardar
// ---------------------------------------------------------------------------------------------

/** La huella guardada de una línea: la del contenido combinada con su cuenta (la misma línea en dos cuentas son dos). */
export const huellaDeLinea = (cuentaId: string, h: string) => `${huella(`${cuentaId}|${h}`)}#1`;

/** Los meses (AAAA-MM-01) que tocan unas líneas. */
export function mesesDe(lineas: { fecha: string }[]): string[] {
  return [...new Set(lineas.map((l) => `${l.fecha.slice(0, 7)}-01`))].sort();
}

export interface DatosExtracto {
  cuentaId: string;
  archivo: string;
  hoja: string;
  formato: FormatoHoja;
}

/**
 * Crea o actualiza (por huella) un lote de líneas de un extracto. Lo ya conciliado, sugerido o ignorado conserva su
 * estado: el upsert no lo toca. Devuelve cuántas eran nuevas.
 */
export async function guardarLineas(
  supabase: SupabaseClient,
  e: DatosExtracto,
  lineas: LineaLeida[],
  usuarioId: string | null,
): Promise<{ guardadas: number; nuevas: number }> {
  if (!lineas.length) return { guardadas: 0, nuevas: 0 };
  const clave = `${huella(`${e.cuentaId}|${e.archivo}|${e.hoja}`)}#1`;
  const fechas = lineas.map((l) => l.fecha).sort();
  const previo = await supabase.from("conc_extractos").select("id, desde, hasta").eq("clave", clave).maybeSingle();
  if (previo.error) throw new Error(`conc_extractos: ${previo.error.message}`);
  const desde = [previo.data?.desde, fechas[0]].filter(Boolean).sort()[0];
  const hasta = [previo.data?.hasta, fechas[fechas.length - 1]].filter(Boolean).sort().at(-1);
  const formato = e.formato === "banco_general" || e.formato === "bac" ? e.formato : "generico";
  const ext = await supabase
    .from("conc_extractos")
    .upsert(
      { clave, cuenta_id: e.cuentaId, archivo: e.archivo.slice(0, 120), hoja: e.hoja.slice(0, 60), formato, desde, hasta, creado_por: usuarioId, actualizado_en: new Date().toISOString() },
      { onConflict: "clave" },
    )
    .select("id")
    .single();
  if (ext.error || !ext.data) throw new Error(`conc_extractos: ${ext.error?.message ?? "sin respuesta"}`);

  const filas = lineas.map((l) => ({
    extracto_id: ext.data.id as string,
    cuenta_id: e.cuentaId,
    fecha: l.fecha,
    orden: l.orden,
    descripcion: l.descripcion,
    referencia: l.referencia,
    referencia_extra: l.referencia_extra,
    codigo: l.codigo,
    monto: l.monto,
    saldo: l.saldo,
    clase: clasificarLinea(l.descripcion, l.monto),
    tienda: l.tienda,
    estado_excel: l.estado_excel,
    huella: huellaDeLinea(e.cuentaId, l.huella),
    actualizado_en: new Date().toISOString(),
  }));
  const ya = await enTrozos<{ huella: string }>(filas.map((f) => f.huella), (t) => supabase.from("conc_lineas").select("huella").in("huella", t));
  const { error } = await supabase.from("conc_lineas").upsert(filas, { onConflict: "huella" });
  if (error) throw new Error(`conc_lineas: ${error.message}`);
  const total = await supabase.from("conc_lineas").select("id", { count: "exact", head: true }).eq("extracto_id", ext.data.id);
  await supabase.from("conc_extractos").update({ lineas: total.count ?? 0 }).eq("id", ext.data.id);
  return { guardadas: filas.length, nuevas: filas.length - ya.length };
}

/** `soloLibres`: no toca un cobro que ya está en una línea del banco ni uno de otra fuente (lo sube la Reportería, que no concilia). */
export async function guardarCobros(supabase: SupabaseClient, cobros: CobroLeido[], { soloLibres = false } = {}): Promise<number> {
  if (!cobros.length) return 0;
  // El informe de Servientrega repite guías; dos filas con la misma huella en un lote hacen fallar el lote entero.
  let unicos = sinRepetir(cobros);
  if (soloLibres) {
    const fuenteDe = new Map(unicos.map((c) => [c.huella, c.fuente as string]));
    const ya = await enTrozos<{ huella: string; fuente: string; linea_id: string | null }>([...fuenteDe.keys()], (t) => supabase.from("conc_fuentes_cobro").select("huella, fuente, linea_id").in("huella", t));
    const fijos = new Set(ya.filter((x) => x.linea_id || x.fuente !== fuenteDe.get(x.huella)).map((x) => x.huella));
    unicos = unicos.filter((c) => !fijos.has(c.huella));
    if (!unicos.length) return 0;
  }
  const { error } = await supabase.from("conc_fuentes_cobro").upsert(
    unicos.map((c) => ({
      fuente: c.fuente,
      fecha: c.fecha,
      fecha_deposito: c.fecha_deposito,
      referencia: c.referencia,
      lote: c.lote,
      referencia_banco: c.referencia_banco,
      orden: c.orden,
      tienda: c.tienda,
      repartidor: c.repartidor,
      metodo: c.metodo,
      monto_bruto: c.monto_bruto,
      comision: c.comision,
      anulada: c.anulada,
      estado_excel: c.estado_excel,
      huella: c.huella,
      actualizado_en: new Date().toISOString(),
    })),
    { onConflict: "huella" },
  );
  if (error) throw new Error(`conc_fuentes_cobro: ${error.message}`);
  return unicos.length;
}

export async function guardarOrdenes(supabase: SupabaseClient, ordenes: OrdenLeida[]): Promise<number> {
  if (!ordenes.length) return 0;
  const { error } = await supabase.from("conc_ordenes").upsert(
    ordenes.map((o) => ({ ...o, fuente: "libro_conciliacion" })),
    { onConflict: "huella" },
  );
  if (error) throw new Error(`conc_ordenes: ${error.message}`);
  return ordenes.length;
}

// ---------------------------------------------------------------------------------------------
// Buscar coincidencias de una cuenta en un mes
// ---------------------------------------------------------------------------------------------

/** De a cuántos ids va cada consulta con `.in(...)`: 150 UUID ya son ~6 KB de dirección. */
export const TROZO = 150;

/**
 * Corre una consulta con `.in(...)` de a `TROZO` ids (una dirección con cientos de ids pasa el límite del servidor) y
 * junta las filas. Lanza si alguna falla.
 */
export async function enTrozos<T>(ids: string[], consulta: (trozo: string[]) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const salida: T[] = [];
  for (let i = 0; i < ids.length; i += TROZO) {
    const { data, error } = await consulta(ids.slice(i, i + TROZO));
    if (error) throw new Error(error.message || "La consulta falló.");
    salida.push(...(data ?? []));
  }
  return salida;
}

/** De a `TROZO` ids por consulta para no alargar la dirección. */
async function confirmadosDe(supabase: SupabaseClient, columna: "movimiento_id" | "cobro_id" | "orden_id", ids: string[]): Promise<Set<string>> {
  const salida = new Set<string>();
  for (let i = 0; i < ids.length; i += TROZO) {
    const { data, error } = await supabase.from("conc_pares").select(columna).eq("estado", "confirmado").in(columna, ids.slice(i, i + TROZO));
    if (error) throw new Error(`conc_pares: ${error.message}`);
    for (const r of data ?? []) salida.add((r as Record<string, string>)[columna]);
  }
  return salida;
}

/** Trae todas las filas de una consulta, de a 1 000 (el tope de PostgREST). */
async function todas<T>(consulta: (desde: number, hasta: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const salida: T[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await consulta(desde, desde + 999);
    if (error) throw new Error(error.message);
    salida.push(...(data ?? []));
    if (!data || data.length < 1000) return salida;
  }
}

/**
 * Los retiros cerrados (Conciliación de Retiros) pedidos entre dos fechas que ningún depósito del banco tiene vinculado.
 * Sin la migración 1011 (o si Retiros no se puede leer) no hay retiros: la conciliación sigue con lo demás.
 */
export async function leerRetirosLibres(supabase: SupabaseClient, desde: string, hasta: string): Promise<RetiroEmp[]> {
  const usados = await supabase.from("conc_pares").select("retiro_id").eq("clase", "retiro").eq("estado", "confirmado").limit(5000);
  if (usados.error) return [];
  const { data, error } = await supabase
    .from("retiros")
    .select("id, numero_correlativo, monto, comision, monto_neto, a_recibir, monto_recibido, fecha, fecha_recibido, estado, plataformas(nombre)")
    .in("estado", ["cerrado", "novedad_resuelta"])
    .gte("fecha", desde)
    .lte("fecha", hasta)
    .order("fecha")
    .limit(1000);
  if (error) return [];
  const tomados = new Set((usados.data ?? []).map((u) => u.retiro_id as string));
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return (data ?? [])
    .filter((r) => !tomados.has(r.id as string))
    .map((r) => {
      const pedido = Number(r.monto);
      const recibido = num(r.monto_recibido) ?? num(r.a_recibir) ?? num(r.monto_neto) ?? pedido - (num(r.comision) ?? 0);
      return {
        id: r.id as string,
        numero: `#${String(r.numero_correlativo ?? "").padStart(4, "0")}`,
        fecha: String(r.fecha).slice(0, 10),
        fechaRecibido: r.fecha_recibido ? String(r.fecha_recibido).slice(0, 10) : null,
        recibido,
        pedido,
        plataforma: uno(r.plataformas as Uno<{ nombre: string }>)?.nombre ?? null,
      };
    })
    .filter((r) => r.recibido > 0);
}

/**
 * Los pagos de Compras › Pagos asignados (una transferencia con sus órdenes) marcados entre dos fechas que ningún débito del
 * banco tiene vinculado. Sin las migraciones 1009 o 1012 no hay pagos: la conciliación sigue con lo demás.
 */
export async function leerPagosCompraLibres(supabase: SupabaseClient, desde: string, hasta: string): Promise<PagoCompraEmp[]> {
  const usados = await supabase.from("conc_pares").select("pago_compra_id").eq("clase", "pago_compra").eq("estado", "confirmado").limit(5000);
  if (usados.error) return [];
  const { data, error } = await supabase
    .from("compras_pagos_comprobantes")
    .select("id, dia, referencia, compras_pagos_finanzas(monto)")
    .gte("dia", desde)
    .lte("dia", hasta)
    .order("dia")
    .limit(1000);
  if (error) return [];
  const tomados = new Set((usados.data ?? []).map((u) => u.pago_compra_id as string));
  return (data ?? [])
    .filter((p) => !tomados.has(p.id as string))
    .map((p) => {
      const marcas = (p.compras_pagos_finanzas as { monto: number | string }[] | null) ?? [];
      return {
        id: p.id as string,
        dia: String(p.dia).slice(0, 10),
        total: Math.round(marcas.reduce((a, m) => a + Number(m.monto), 0) * 100) / 100,
        ordenes: marcas.length,
        referencia: (p.referencia as string | null) ?? null,
      };
    })
    .filter((p) => p.ordenes > 0 && p.total > 0);
}

/**
 * Los pagos por lote de Financiamientos (PAG-0002: una transferencia al financista que cubre varias órdenes) entre dos
 * fechas que ningún débito del banco tiene vinculado. Sin las migraciones 1002 o 1012 no hay ninguno.
 */
export async function leerPagosFinanciamientoLibres(supabase: SupabaseClient, desde: string, hasta: string): Promise<PagoCompraEmp[]> {
  const usados = await supabase.from("conc_pares").select("pago_financiamiento_id").eq("clase", "pago_financiamiento").eq("estado", "confirmado").limit(5000);
  if (usados.error) return [];
  const { data, error } = await supabase.from("fin_financiamiento_pagos").select("id, numero, fecha, monto").gte("fecha", desde).lte("fecha", hasta).order("fecha").limit(1000);
  if (error || !data?.length) return [];
  const tomados = new Set((usados.data ?? []).map((u) => u.pago_financiamiento_id as string));
  const libres = data.filter((p) => !tomados.has(p.id as string));
  if (!libres.length) return [];
  // Las órdenes que cubre cada pago: sus abonos, sin las cuentas entre países que dejan (`vinculo_de`).
  const abonos = await supabase.from("fin_grupo_movimientos").select("pago_id").in("pago_id", libres.map((p) => p.id as string)).eq("tipo", "abono").is("vinculo_de", null).limit(5000);
  const cuantas = new Map<string, number>();
  for (const a of abonos.data ?? []) cuantas.set(a.pago_id as string, (cuantas.get(a.pago_id as string) ?? 0) + 1);
  return libres
    .map((p) => ({
      id: p.id as string,
      dia: String(p.fecha).slice(0, 10),
      total: Math.round(Number(p.monto) * 100) / 100,
      ordenes: cuantas.get(p.id as string) ?? 0,
      referencia: null,
      origen: "financiamiento" as const,
      codigo: codigoPago(Number(p.numero)),
    }))
    .filter((p) => p.ordenes > 0 && p.total > 0);
}

export const SIN_MIGRACION_V2 = "Falta correr la migración 0916 (conciliación bancaria v2) en Supabase.";

/**
 * Lo de Deliverys entre dos fechas (semanas que empiezan en ese rango): por repartidor, semana y tienda, sin lo ya
 * conciliado. Si Deliverys (0124) o la 0129 no están, no hay semanas: la conciliación sigue con lo demás.
 */
export async function leerSemanasDelivery(supabase: SupabaseClient, desde: string, hasta: string): Promise<SemanaDel[]> {
  const [tiendas, cierres, repartidores, unidades, confirmadas] = await Promise.all([
    todas<FilaTiendaSemana>((a, b) =>
      supabase
        .from("conc_delivery_tiendas")
        .select("repartidor_id, semana, unidad_id, pago_aparte, monto, cobrado_efectivo")
        .gte("semana", desde)
        .lte("semana", hasta)
        .order("semana")
        .order("repartidor_id")
        .order("unidad_id")
        .range(a, b),
    ).catch(() => null),
    todas<FilaCierre>((a, b) =>
      supabase.from("del_cierres").select("repartidor_id, semana, estado, adelantos, descuentos, neto, fecha_pago").gte("semana", desde).lte("semana", hasta).order("id").range(a, b),
    ).catch(() => [] as FilaCierre[]),
    supabase.from("del_repartidores").select("id, nombre, alias"),
    supabase.from("fin_unidades").select("id, nombre"),
    todas<{ del_repartidor_id: string; del_semana: string; del_unidad_id: string | null }>((a, b) =>
      supabase
        .from("conc_pares")
        .select("del_repartidor_id, del_semana, del_unidad_id")
        .eq("estado", "confirmado")
        .eq("clase", "delivery")
        .gte("del_semana", desde)
        .lte("del_semana", hasta)
        .order("id")
        .range(a, b),
    ).catch(() => []),
  ]);
  if (!tiendas || repartidores.error) return [];
  const num = (v: unknown) => Number(v ?? 0);
  return semanasDelivery(
    tiendas.map((t) => ({ ...t, semana: String(t.semana).slice(0, 10), monto: num(t.monto), cobrado_efectivo: num(t.cobrado_efectivo) })),
    cierres.map((c) => ({ ...c, semana: String(c.semana).slice(0, 10), adelantos: num(c.adelantos), descuentos: num(c.descuentos), neto: c.neto === null ? null : num(c.neto), fecha_pago: c.fecha_pago ? String(c.fecha_pago).slice(0, 10) : null })),
    ((repartidores.data ?? []) as FilaRepartidor[]).map((r) => ({ id: r.id, nombre: r.nombre, alias: r.alias ?? [] })),
    new Map((unidades.data ?? []).map((u) => [u.id as string, u.nombre as string])),
    new Set(confirmadas.map((c) => `${c.del_repartidor_id}|${String(c.del_semana).slice(0, 10)}|${c.del_unidad_id ?? ""}`)),
  );
}

export interface ResultadoRecalculo {
  lineas: number;
  auto: number;
  sugeridas: number;
  pendientes: number;
}

type Uno<T> = T | T[] | null;
const uno = <T>(v: Uno<T>): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);

/**
 * Vuelve a buscar coincidencias para las líneas sin conciliar de una cuenta en un mes: borra sus sugerencias, corre
 * `emparejar` contra lo que todavía no está conciliado y guarda lo nuevo. Lo que tiene prueba se confirma solo; lo
 * descartado por una persona no se vuelve a proponer.
 */
/** Tope de la diferencia de centavos que se ajusta sola (`fin_config.conc_tolerancia_centavos`, migración 0986; 1 sin ella). */
export async function leerToleranciaCent(supabase: SupabaseClient): Promise<number> {
  const { data, error } = await supabase.from("fin_config").select("valor").eq("clave", "conc_tolerancia_centavos").maybeSingle();
  const n = Number(error ? 1 : (data?.valor ?? 1));
  return Number.isFinite(n) ? Math.min(Math.max(Math.round(n), 1), 500) : 1;
}

/**
 * Las líneas sin conciliar de «la otra clase» de cuenta entre dos fechas: las de las tarjetas si `cuentaId` es un banco, y
 * las de los bancos (solo débitos) si es una tarjeta. Son las candidatas a pareja de un pago de tarjeta. Sin la migración
 * 1028 no hay ninguna: la conciliación sigue con lo demás.
 */
export async function leerLineasParTarjeta(supabase: SupabaseClient, cuentaId: string, desde: string, hasta: string): Promise<LineaParEmp[]> {
  const usadas = await supabase.from("conc_pares").select("linea_par_id").eq("clase", "tarjeta").eq("estado", "confirmado").limit(5000);
  if (usadas.error) return [];
  const { data: cuentas, error: e1 } = await supabase.from("fin_cuentas").select("id, nombre, clase");
  if (e1 || !cuentas) return [];
  const esTarjeta = (c: { clase?: unknown }) => c.clase === "tarjeta";
  const propia = cuentas.find((c) => c.id === cuentaId);
  if (!propia) return [];
  const otras = cuentas.filter((c) => c.id !== cuentaId && esTarjeta(c) !== esTarjeta(propia));
  if (!otras.length) return [];
  let q = supabase
    .from("conc_lineas")
    .select("id, cuenta_id, fecha, monto, descripcion, referencia")
    .in("cuenta_id", otras.map((c) => c.id as string))
    .gte("fecha", desde)
    .lte("fecha", hasta)
    // También las ya conciliadas (16 dic 2026, pedido de María José): el pago de la tarjeta suele conciliarse primero en el
    // banco contra su movimiento del libro, y el «pago recibido» de la tarjeta se quedaba sin pareja. Confirmarlo concilia
    // solo la línea de la tarjeta; la del banco se queda como estaba.
    .in("estado", ["pendiente", "sugerida", "conciliada"])
    .order("fecha")
    .limit(3000);
  // Del banco solo sirven los débitos (el pago sale de la cuenta).
  if (esTarjeta(propia)) q = q.lt("monto", 0);
  const { data, error } = await q;
  if (error) return [];
  const tomadas = new Set((usadas.data ?? []).map((u) => u.linea_par_id as string));
  const nombre = new Map(otras.map((c) => [c.id as string, c.nombre as string]));
  return (data ?? [])
    .filter((l) => !tomadas.has(l.id as string))
    .map((l) => ({
      id: l.id as string,
      fecha: String(l.fecha).slice(0, 10),
      monto: Number(l.monto),
      cuenta: nombre.get(l.cuenta_id as string) ?? "otra cuenta",
      descripcion: (l.descripcion as string) ?? "",
      referencia: (l.referencia as string | null) ?? null,
    }));
}

export async function recalcularCuentaMes(supabase: SupabaseClient, cuentaId: string, mes: string): Promise<ResultadoRecalculo> {
  const inicio = `${mes.slice(0, 7)}-01`;
  const fin = sumarDias(`${new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 1)).toISOString().slice(0, 10)}`, -1);
  const desde = sumarDias(inicio, -10);
  const hasta = sumarDias(fin, 7);

  const lineasDb = await todas<{ id: string; fecha: string; monto: number | string; descripcion: string; referencia: string | null; referencia_extra: string | null; clase: string }>((a, b) =>
    supabase
      .from("conc_lineas")
      .select("id, fecha, monto, descripcion, referencia, referencia_extra, clase")
      .eq("cuenta_id", cuentaId)
      .gte("fecha", inicio)
      .lte("fecha", fin)
      .in("estado", ["pendiente", "sugerida"])
      .order("fecha")
      .order("orden")
      .range(a, b),
  );
  if (!lineasDb.length) return { lineas: 0, auto: 0, sugeridas: 0, pendientes: 0 };
  const lineas: LineaEmp[] = lineasDb.map((l) => ({
    id: l.id,
    fecha: String(l.fecha).slice(0, 10),
    monto: Number(l.monto),
    descripcion: l.descripcion,
    referencia: l.referencia,
    referenciaExtra: l.referencia_extra,
    clase: l.clase as LineaEmp["clase"],
  }));
  const ids = lineas.map((l) => l.id);

  const [movsDb, cobrosDb, ordenesDb, descartadosDb] = await Promise.all([
    todas<{ id: string; fecha_pago: string | null; fecha_registro: string | null; monto: number | string; descripcion: string; origen_clave: string | null; fin_tipos: Uno<{ signo: number }> }>((a, b) =>
      supabase
        .from("fin_movimientos")
        .select("id, fecha_pago, fecha_registro, monto, descripcion, origen_clave, fin_tipos(signo)")
        .eq("cuenta_id", cuentaId)
        .gte("fecha_pago", desde)
        .lte("fecha_pago", hasta)
        .order("id")
        .range(a, b) as unknown as PromiseLike<{ data: never[] | null; error: { message: string } | null }>,
    ),
    todas<{ id: string; fuente: CobroEmp["fuente"]; fecha: string; fecha_deposito: string | null; lote: string | null; referencia_banco: string | null; monto_bruto: number | string; anulada: boolean }>((a, b) =>
      supabase
        .from("conc_fuentes_cobro")
        .select("id, fuente, fecha, fecha_deposito, lote, referencia_banco, monto_bruto, anulada")
        .gte("fecha", sumarDias(desde, -5))
        .lte("fecha", hasta)
        .order("id")
        .range(a, b),
    ),
    // Solo las que ninguna línea tiene confirmadas (la vista lo resuelve en Postgres; migración 0916).
    todas<{ id: string; fuente: string; numero: string; fecha: string | null; monto: number | string; metodo_pago: string; repartidor: string | null; tienda: string | null }>((a, b) =>
      supabase
        .from("conc_ordenes_libres")
        .select("id, fuente, numero, fecha, monto, metodo_pago, repartidor, tienda")
        .in("metodo_pago", ["efectivo", "transferencia", "cierre"])
        .gte("fecha", desde)
        .lte("fecha", hasta)
        .order("id")
        .range(a, b),
    ),
    enTrozos<{ grupo: string }>(ids, (t) => supabase.from("conc_pares").select("grupo").eq("estado", "descartado").in("linea_id", t).limit(5000)),
  ]).catch((e: Error) => {
    throw new Error(/conc_ordenes_libres/.test(e.message) ? SIN_MIGRACION_V2 : e.message);
  });

  const propias = new Set(ids);
  const [movsUsados, cobrosUsados, ordenesDeOtras, clientes, semanas, retiros, pagosDeCompras, pagosDeFinanciamientos, lineasPar] = await Promise.all([
    confirmadosDe(supabase, "movimiento_id", movsDb.map((m) => m.id)),
    confirmadosDe(supabase, "cobro_id", cobrosDb.map((c) => c.id)),
    // Las órdenes son de todas las cuentas: la que ya es la propuesta elegida de una línea de otra cuenta u otro mes no
    // se ofrece otra vez (si no, al confirmar las dos chocarían).
    enTrozos<{ orden_id: string; linea_id: string }>(ordenesDb.map((o) => o.id), (t) =>
      supabase.from("conc_pares").select("orden_id, linea_id").eq("estado", "sugerido").eq("principal", true).in("orden_id", t),
    ).then((r) => new Set(r.filter((x) => !propias.has(x.linea_id)).map((x) => x.orden_id))),
    // Quien compró, para las órdenes pagadas por transferencia: se compara con el nombre que trae el banco.
    enTrozos<{ orden_id: string; nombre: string | null }>(
      ordenesDb.filter((o) => o.fuente === FUENTE_VENTAS && o.metodo_pago === "transferencia").map((o) => o.id),
      (t) => supabase.from("ven_ordenes_clientes").select("orden_id, nombre").in("orden_id", t),
    ).catch(() => [] as { orden_id: string; nombre: string | null }[]),
    leerSemanasDelivery(supabase, sumarDias(desde, -21), hasta),
    leerRetirosLibres(supabase, sumarDias(desde, -DIAS_RETIRO - 3), hasta),
    leerPagosCompraLibres(supabase, sumarDias(inicio, -DIAS_PAGO_COMPRA), sumarDias(fin, DIAS_PAGO_COMPRA)),
    leerPagosFinanciamientoLibres(supabase, sumarDias(inicio, -DIAS_PAGO_COMPRA), sumarDias(fin, DIAS_PAGO_COMPRA)),
    leerLineasParTarjeta(supabase, cuentaId, sumarDias(inicio, -DIAS_PAGO_TARJETA), sumarDias(fin, DIAS_PAGO_TARJETA)),
  ]);
  const clienteDe = new Map(clientes.map((c) => [c.orden_id, c.nombre]));
  const movimientos: MovEmp[] = movsDb
    // El desglose de un pago de compras ya está conciliado por su pago: no se ofrece otra vez.
    .filter((m) => !movsUsados.has(m.id) && !m.origen_clave?.startsWith(PREFIJO_PAGO_COMPRA))
    .map((m) => ({
      id: m.id,
      fecha: (m.fecha_pago ?? m.fecha_registro)?.slice(0, 10) ?? null,
      // Sin tipo no se sabe el signo: casi todo lo que llega sin tipo es un gasto (como en el flujo).
      efecto: Number(m.monto) * ((uno(m.fin_tipos)?.signo ?? -1) === 1 ? 1 : -1),
      descripcion: m.descripcion,
    }));
  const cobros: CobroEmp[] = cobrosDb
    .filter((c) => !cobrosUsados.has(c.id))
    .map((c) => ({
      id: c.id,
      fuente: c.fuente,
      fecha: String(c.fecha).slice(0, 10),
      fechaDeposito: c.fecha_deposito ? String(c.fecha_deposito).slice(0, 10) : null,
      lote: c.lote,
      referenciaBanco: c.referencia_banco,
      bruto: Number(c.monto_bruto),
      anulada: c.anulada,
    }));
  const ordenes: OrdenEmp[] = ordenesDb.filter((o) => !ordenesDeOtras.has(o.id)).map((o) => ({
    id: o.id,
    fuente: o.fuente,
    numero: o.numero,
    fecha: o.fecha ? String(o.fecha).slice(0, 10) : null,
    monto: Number(o.monto),
    metodo: o.metodo_pago,
    repartidor: o.repartidor,
    tienda: o.tienda,
    cliente: clienteDe.get(o.id) ?? null,
  }));

  const toleranciaCent = await leerToleranciaCent(supabase);
  const pagosCompra = [...pagosDeCompras, ...pagosDeFinanciamientos];
  // Lo que entra a las cuentas de las tiendas se cruza en «Cobros de tiendas», con su comprobante y nunca por monto (26 dic 2026): aquí esas líneas solo se
  // proponen contra un retiro de Dropi; contra el libro tampoco, que también era por monto (30 dic 2026, pedido de María José).
  const { data: todasLasCuentas } = await supabase.from("fin_cuentas").select("id, nombre");
  const deTiendas = cuentasDeCobros((todasLasCuentas ?? []) as { id: string; nombre: string }[]).some((c) => c.id === cuentaId);
  const enCobros = (l: LineaEmp) => deTiendas && l.monto > 0 && l.fecha >= COBROS_DESDE;
  const fuera = new Set(descartadosDb.map((d) => d.grupo));
  const r = emparejar(lineas.filter((l) => !enCobros(l)), { movimientos, cobros, ordenes, semanas, retiros, pagosCompra, lineasPar }, { toleranciaCent }, fuera);
  const cobrosTiendas = lineas.filter(enCobros);
  if (cobrosTiendas.length) {
    const otro = emparejar(cobrosTiendas, { movimientos: [], cobros: [], ordenes: [], semanas: [], retiros, pagosCompra: [], lineasPar: [] }, { toleranciaCent }, fuera);
    r.elegidas.push(...otro.elegidas);
    for (const [k, v] of otro.alternativas) r.alternativas.set(k, v);
  }

  // Se borran las sugerencias anteriores de estas líneas y se guardan las nuevas.
  for (let i = 0; i < ids.length; i += TROZO) {
    const { error } = await supabase.from("conc_pares").delete().eq("estado", "sugerido").in("linea_id", ids.slice(i, i + TROZO));
    if (error) throw new Error(`conc_pares: ${error.message}`);
  }
  const ahora = new Date().toISOString();
  const fila = (p: Propuesta, confirmar: boolean, principal = true) =>
    p.partes.map((x) => ({
      linea_id: p.lineaId,
      clase: x.clase,
      movimiento_id: x.clase === "movimiento" ? x.id : null,
      cobro_id: x.clase === "cobro" ? x.id : null,
      orden_id: x.clase === "orden" ? x.id : null,
      orden_fuente: x.clase === "orden" ? (x.fuente ?? "conc_ordenes") : null,
      del_repartidor_id: x.clase === "delivery" ? (x.delivery?.repartidorId ?? null) : null,
      del_semana: x.clase === "delivery" ? (x.delivery?.semana ?? null) : null,
      del_unidad_id: x.clase === "delivery" ? (x.delivery?.unidadId ?? null) : null,
      ...(x.clase === "retiro" ? { retiro_id: x.id } : {}),
      ...(x.clase === "pago_compra" ? { pago_compra_id: x.id } : {}),
      ...(x.clase === "pago_financiamiento" ? { pago_financiamiento_id: x.id } : {}),
      ...(x.clase === "tarjeta" ? { linea_par_id: x.id } : {}),
      monto: x.monto,
      comision: x.comision ?? 0,
      puntaje: p.puntaje,
      metodo: p.metodo,
      grupo: p.grupo,
      detalle: p.detalle,
      estado: confirmar ? "confirmado" : "sugerido",
      auto: confirmar,
      principal,
      confirmado_en: confirmar ? ahora : null,
    }));
  const nuevas = [
    ...r.elegidas.flatMap((p) => fila(p, p.auto)),
    ...[...r.alternativas.values()].flat().flatMap((p) => fila(p, false, false)),
  ];
  for (let i = 0; i < nuevas.length; i += 500) {
    const { error } = await supabase.from("conc_pares").insert(nuevas.slice(i, i + 500));
    if (error) throw new Error(`conc_pares: ${error.message}`);
  }

  const auto = r.elegidas.filter((p) => p.auto).map((p) => p.lineaId);
  // Sugerida = tiene una propuesta elegida; con solo alternativas (sus partes las tomó otra línea) sigue pendiente.
  const sugeridas = new Set(r.elegidas.filter((p) => !p.auto).map((p) => p.lineaId));
  const pendientes = ids.filter((id) => !auto.includes(id) && !sugeridas.has(id));
  const marcar = async (lista: string[], cambios: Record<string, unknown>) => {
    for (let i = 0; i < lista.length; i += TROZO) {
      const { error } = await supabase.from("conc_lineas").update({ ...cambios, actualizado_en: ahora }).in("id", lista.slice(i, i + TROZO));
      if (error) throw new Error(`conc_lineas: ${error.message}`);
    }
  };
  await marcar(auto, { estado: "conciliada", conciliada_en: ahora, conciliada_por: null });
  await marcar([...sugeridas], { estado: "sugerida" });
  await marcar(pendientes, { estado: "pendiente" });
  return { lineas: ids.length, auto: auto.length, sugeridas: sugeridas.size, pendientes: pendientes.length };
}

// ---------------------------------------------------------------------------------------------
// Ingresos por cuenta (migración 0916): de qué tienda es lo que cubre cada línea conciliada
// ---------------------------------------------------------------------------------------------

export interface PlanIngreso {
  lineaId: string;
  huella: string;
  fecha: string;
  monto: number;
  cuentaId: string;
  cuenta: string;
  descripcion: string;
  reparto: (Reparto & { tienda: string })[];
}

/**
 * Para las líneas que se pueden registrar como ingreso (crédito conciliado solo con cobros, órdenes o deliverys y sin
 * registrar): cuánto va a cada tienda. Las demás no vuelven.
 */
export async function planIngresos(supabase: SupabaseClient, ids: string[]): Promise<PlanIngreso[]> {
  const [lineas, pares, unidades, tiendas, cuentas] = await Promise.all([
    enTrozos<{ id: string; huella: string; fecha: string; monto: number | string; cuenta_id: string; descripcion: string; estado: string; ingreso_en: string | null }>(ids, (t) =>
      supabase.from("conc_lineas").select("id, huella, fecha, monto, cuenta_id, descripcion, estado, ingreso_en").in("id", t),
    ),
    enTrozos<{ linea_id: string; clase: string; monto: number | string; cobro_id: string | null; orden_id: string | null; del_unidad_id: string | null }>(ids, (t) =>
      supabase.from("conc_pares").select("linea_id, clase, monto, cobro_id, orden_id, del_unidad_id").eq("estado", "confirmado").in("linea_id", t),
    ),
    supabase.from("fin_unidades").select("id, nombre"),
    supabase.from("del_tiendas").select("unidad_id, etiqueta"),
    supabase.from("fin_cuentas").select("id, nombre"),
  ]);
  if (unidades.error) throw new Error("No se pudieron leer las tiendas del libro.");
  const etiquetas = new Map<string, string[]>();
  for (const t of tiendas.data ?? []) etiquetas.set(t.unidad_id as string, [...(etiquetas.get(t.unidad_id as string) ?? []), t.etiqueta as string]);
  const lista: UnidadIngreso[] = (unidades.data ?? []).map((u) => ({ id: u.id as string, nombre: u.nombre as string, etiquetas: etiquetas.get(u.id as string) ?? [] }));
  const sinAsignar = lista.find((u) => u.nombre === UNIDAD_SIN_ASIGNAR);
  if (!sinAsignar) throw new Error(`Falta la unidad «${UNIDAD_SIN_ASIGNAR}» del libro (migración 0901).`);
  const porLinea = new Map<string, typeof pares>();
  for (const p of pares) porLinea.set(p.linea_id, [...(porLinea.get(p.linea_id) ?? []), p]);
  const elegibles = lineas.filter((l) =>
    puedeRegistrarIngreso({ monto: Number(l.monto), estado: l.estado, ingresoEn: l.ingreso_en }, (porLinea.get(l.id) ?? []).map((p) => p.clase)),
  );
  const deElegibles = elegibles.flatMap((l) => porLinea.get(l.id) ?? []);
  const cobroIds = [...new Set(deElegibles.map((p) => p.cobro_id).filter((x): x is string => !!x))];
  const ordenIds = [...new Set(deElegibles.map((p) => p.orden_id).filter((x): x is string => !!x))];
  const [cobros, ordenes] = await Promise.all([
    enTrozos<{ id: string; tienda: string | null }>(cobroIds, (t) => supabase.from("conc_fuentes_cobro").select("id, tienda").in("id", t)),
    enTrozos<{ id: string; tienda: string | null }>(ordenIds, (t) => supabase.from("conc_ordenes_fuente").select("id, tienda").in("id", t)),
  ]);
  const tiendaDe = new Map([...cobros, ...ordenes].map((x) => [x.id, x.tienda]));
  const nombreUnidad = new Map(lista.map((u) => [u.id, u.nombre]));
  const nombreCuenta = new Map((cuentas.data ?? []).map((c) => [c.id as string, c.nombre as string]));
  return elegibles.map((l) => {
    const partes = (porLinea.get(l.id) ?? []).map((p) => ({
      monto: Number(p.monto),
      unidadId: p.del_unidad_id,
      tienda: tiendaDe.get(p.cobro_id ?? p.orden_id ?? "") ?? null,
    }));
    return {
      lineaId: l.id,
      huella: l.huella,
      fecha: String(l.fecha).slice(0, 10),
      monto: Number(l.monto),
      cuentaId: l.cuenta_id,
      cuenta: nombreCuenta.get(l.cuenta_id) ?? "—",
      descripcion: l.descripcion,
      reparto: repartirIngreso(Number(l.monto), partes, lista, sinAsignar.id).map((r) => ({ ...r, tienda: nombreUnidad.get(r.unidadId) ?? "—" })),
    };
  });
}
