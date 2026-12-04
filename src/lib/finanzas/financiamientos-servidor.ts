// Financiamientos por país (migración 0996): importar el export de ClickUp, registrar pagos con el país que pagó (y la
// cuenta entre países que eso deja), cambiar los países de un financiamiento e importar los estados de cuenta entre países
// de Francis. Escribe con el cliente de servicio; los permisos los revisa quien llama (las acciones de la pantalla). La
// lógica pura está en `financiamientos.ts`.

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasConError } from "@/lib/supabase/paginar";
import {
  claveCruce,
  claveFinanciamientoClickup,
  codigoPago,
  revisarPagoLote,
  type LineaPago,
  cruceDePago,
  financiamientoParaPago,
  financiamientosDe,
  movimientosDeFinanciamiento,
  paisDeOrdenes,
  paisPagaInicial,
  type EstadoCuentaLeido,
  type FilaMovNueva,
  type Financiamiento,
  type FinanciamientoClickup,
  type MotivoPaisPaga,
  type MovFin,
} from "./financiamientos";
import type { TipoMovGrupo } from "./prestamos-grupo";

export const SIN_MIGRACION_0996 = "Falta correr la migración 0996 (financiamientos por país) en Supabase.";
const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

export interface ParteCtx {
  id: string;
  nombre: string;
  clase: string;
  pais: string | null;
}

export interface ContextoGrupo {
  partes: ParteCtx[];
  /** País → empresa del grupo. */
  partePais: Map<string, string>;
  /** Código → nombre del país. */
  nombres: Map<string, string>;
  /** Prefijo de compras → país (de Compras). */
  prefijos: Map<string, string>;
  financistas: ParteCtx[];
}

export async function contextoGrupo(supabase: SupabaseClient): Promise<ContextoGrupo | { error: string }> {
  const [partes, paises, correlativo] = await Promise.all([
    supabase.from("fin_grupo_partes").select("id, nombre, clase, pais").order("orden").order("nombre"),
    supabase.from("paises").select("codigo, nombre"),
    supabase.from("wms_compras_correlativo").select("clave, prefijo"),
  ]);
  if (partes.error) return { error: /pais/.test(partes.error.message) ? SIN_MIGRACION_0996 : "Falta correr la migración 0983 (préstamos del grupo) en Supabase." };
  const lista = (partes.data ?? []).map((p) => ({ id: String(p.id), nombre: String(p.nombre), clase: String(p.clase), pais: (p.pais as string | null) ?? null }));
  const nombres = new Map<string, string>([["PA", "Panamá"], ["CR", "Costa Rica"], ["MX", "México"], ["VE", "Venezuela"], ["CO", "Colombia"]]);
  for (const p of paises.data ?? []) if (p.codigo && p.nombre) nombres.set(String(p.codigo), String(p.nombre));
  const prefijos = new Map<string, string>();
  for (const c of correlativo.data ?? []) if (c.prefijo && /^[A-Z]{2}$/.test(String(c.clave))) prefijos.set(String(c.prefijo).toUpperCase(), String(c.clave));
  return {
    partes: lista,
    partePais: new Map(lista.filter((p) => p.clase === "empresa" && p.pais).map((p) => [p.pais!, p.id])),
    nombres,
    prefijos,
    financistas: lista.filter((p) => p.clase === "financista"),
  };
}

/** La empresa del grupo de un país; si no existe, la crea («Ecomfive Colombia»). */
export async function asegurarEmpresaPais(supabase: SupabaseClient, ctx: ContextoGrupo, pais: string): Promise<string | { error: string }> {
  const ya = ctx.partePais.get(pais);
  if (ya) return ya;
  if (!/^[A-Z]{2}$/.test(pais)) return { error: `País inválido: ${pais}` };
  const nombre = `Ecomfive ${ctx.nombres.get(pais) ?? pais}`;
  const existente = ctx.partes.find((p) => p.nombre.toLowerCase() === nombre.toLowerCase() && p.clase === "empresa");
  if (existente) {
    const { error } = await supabase.from("fin_grupo_partes").update({ pais }).eq("id", existente.id);
    if (error) return { error: error.message };
    ctx.partePais.set(pais, existente.id);
    existente.pais = pais;
    return existente.id;
  }
  const { data, error } = await supabase.from("fin_grupo_partes").insert({ nombre, clase: "empresa", pais, orden: 50 }).select("id").single();
  if (error || !data) return { error: error?.message ?? "No se pudo crear la empresa del país." };
  const id = String(data.id);
  ctx.partes.push({ id, nombre, clase: "empresa", pais });
  ctx.partePais.set(pais, id);
  return id;
}

const COLS = "id, acreedor_id, deudor_id, tipo, fecha, vence, monto, concepto, ordenes, origen, origen_clave, financiamiento, pais_financiado, pais_paga, vinculo_de, naturaleza";

/** Todos los movimientos del grupo con sus columnas de financiamiento. */
export async function movimientosConFinanciamiento(supabase: SupabaseClient): Promise<(MovFin & { origen: string })[] | { error: string }> {
  const leer = (cols: string) =>
    traerTodasConError<Record<string, unknown>>(
      (d, h) => supabase.from("fin_grupo_movimientos").select(cols).order("fecha").order("id").range(d, h) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>,
    );
  // Sin la migración 1002, sin pagos por lote.
  const conPago = await leer(`${COLS}, pago_id`);
  const r = conPago.error ? await leer(COLS) : conPago;
  if (r.error) return { error: SIN_MIGRACION_0996 };
  return (r.data ?? []).map((m) => ({
    id: String(m.id),
    acreedorId: String(m.acreedor_id),
    deudorId: String(m.deudor_id),
    tipo: m.tipo as TipoMovGrupo,
    fecha: String(m.fecha).slice(0, 10),
    vence: m.vence ? String(m.vence).slice(0, 10) : null,
    monto: Number(m.monto),
    concepto: String(m.concepto),
    ordenes: (m.ordenes as string[] | null) ?? [],
    naturaleza: m.naturaleza === "aporte" ? "aporte" : "deuda",
    financiamiento: (m.financiamiento as string | null) ?? null,
    paisFinanciado: (m.pais_financiado as string | null) ?? null,
    paisPaga: (m.pais_paga as string | null) ?? null,
    vinculoDe: (m.vinculo_de as string | null) ?? null,
    origenClave: (m.origen_clave as string | null) ?? null,
    pagoId: (m.pago_id as string | null | undefined) ?? null,
    origen: String(m.origen),
  }));
}

/** Por confirmar: de ClickUp, ya vencido, sin quién pagó y sin ningún pago registrado. */
export function clavesPorConfirmar(movs: MovFin[], hoy: string): Set<string> {
  const salida = new Set<string>();
  const conPago = new Set(movs.filter((m) => m.tipo === "abono" && m.financiamiento && !m.vinculoDe).map((m) => m.financiamiento!));
  for (const m of movs) {
    if (m.tipo !== "prestamo" || m.vinculoDe || !m.financiamiento?.startsWith("clickup:") || !m.origenClave?.endsWith(":1")) continue;
    if (!m.paisPaga && !conPago.has(m.financiamiento) && (m.vence ?? m.fecha) <= hoy) salida.add(m.financiamiento);
  }
  return salida;
}

export async function financiamientosActuales(supabase: SupabaseClient, ctx: ContextoGrupo, hoy: string): Promise<{ fins: Financiamiento[]; movs: MovFin[] } | { error: string }> {
  const movs = await movimientosConFinanciamiento(supabase);
  if ("error" in movs) return movs;
  return { fins: financiamientosDe(movs, new Set(ctx.financistas.map((f) => f.id)), hoy, clavesPorConfirmar(movs, hoy)), movs };
}

async function guardarFilas(supabase: SupabaseClient, filas: (FilaMovNueva & { vinculo_de?: string })[], origen: string, usuarioId: string | null): Promise<string | null> {
  for (let i = 0; i < filas.length; i += 300) {
    const lote = filas.slice(i, i + 300).map((f) => ({ ...f, origen, ...(usuarioId ? { creado_por: usuarioId } : {}) }));
    const { error } = await supabase.from("fin_grupo_movimientos").upsert(lote, { onConflict: "origen_clave" });
    if (error) return error.message;
  }
  return null;
}

/**
 * Vuelve a armar las cuentas entre países de estos pagos (abonos a un financista): una por pago hecho por otro país, y quita
 * las que ya no corresponden (el pago lo hizo el mismo país del financiamiento).
 */
export async function rehacerCruces(supabase: SupabaseClient, ctx: ContextoGrupo, abonoIds: string[]): Promise<{ creados: number; quitados: number } | { error: string }> {
  let creados = 0;
  let quitados = 0;
  for (let i = 0; i < abonoIds.length; i += 200) {
    const ids = abonoIds.slice(i, i + 200);
    const { data: pagos, error } = await supabase.from("fin_grupo_movimientos").select("id, fecha, monto, ordenes, financiamiento, pais_financiado, pais_paga, origen_clave, concepto").in("id", ids).eq("tipo", "abono");
    if (error) return { error: error.message };
    const cruces: (FilaMovNueva & { vinculo_de: string })[] = [];
    const sinCruce: string[] = [];
    for (const p of pagos ?? []) {
      const paisFin = (p.pais_financiado as string | null) ?? null;
      const paisPaga = (p.pais_paga as string | null) ?? null;
      if (paisPaga && paisFin && paisPaga !== paisFin) {
        for (const pais of [paisPaga, paisFin]) {
          const r = await asegurarEmpresaPais(supabase, ctx, pais);
          if (typeof r !== "string") return r;
        }
      }
      const clave = String(p.origen_clave ?? `pago:${p.id}`);
      const nombre = String(p.concepto).replace(/^.*·\s*/, "").replace(/\s*\(pagó .*\)$/, "");
      const c = cruceDePago(
        { clave, fecha: String(p.fecha).slice(0, 10), monto: Number(p.monto), ordenes: (p.ordenes as string[] | null) ?? [], financiamiento: String(p.financiamiento ?? clave), nombre },
        paisPaga,
        paisFin,
        ctx.partePais,
        ctx.nombres,
      );
      if (c) cruces.push({ ...c, vinculo_de: String(p.id) });
      else sinCruce.push(String(p.id));
    }
    if (cruces.length) {
      const e = await guardarFilas(supabase, cruces, "sistema", null);
      if (e) return { error: e };
      creados += cruces.length;
      // Un pago al que le cambió el país: su cuenta anterior (otra clave) se quita.
      for (const c of cruces) {
        const { count } = await supabase.from("fin_grupo_movimientos").delete({ count: "exact" }).eq("vinculo_de", c.vinculo_de).neq("origen_clave", c.origen_clave);
        quitados += count ?? 0;
      }
    }
    if (sinCruce.length) {
      const { count, error: ed } = await supabase.from("fin_grupo_movimientos").delete({ count: "exact" }).in("vinculo_de", sinCruce);
      if (ed) return { error: ed.message };
      quitados += count ?? 0;
    }
  }
  return { creados, quitados };
}

// ---------------------------------------------------------------------------------------------
// Importar el export de ClickUp
// ---------------------------------------------------------------------------------------------
export interface FilaResumenPais {
  pais: string;
  nombre: string;
  financiamientos: number;
  inversion: number;
  retorno: number;
  pagaPanama: number;
  porConfirmar: number;
  enTransito: number;
}

export interface ResumenClickup {
  leidos: number;
  nuevos: number;
  actualizados: number;
  pagos: number;
  /** Cuentas entre países que deja la importación: quién le cobra a quién. */
  cruces: { de: string; a: string; cantidad: number; monto: number }[];
  porPais: FilaResumenPais[];
  porConfirmar: number;
  sinPais: string[];
  /** Movimientos del financista cargados a mano o de otra forma (pueden repetir algo de ClickUp). */
  otrosDelFinancista: { cantidad: number; monto: number };
  omitidas: { fila: number; motivo: string }[];
}

const MOTIVOS_PA: MotivoPaisPaga[] = ["panama", "francis_cr"];

export async function importarClickup(
  supabase: SupabaseClient,
  ctx: ContextoGrupo,
  fins: FinanciamientoClickup[],
  omitidas: { fila: number; motivo: string }[],
  financistaId: string,
  aplicar: boolean,
  usuarioId: string | null,
): Promise<ResumenClickup | { error: string }> {
  const financista = ctx.financistas.find((f) => f.id === financistaId);
  if (!financista) return { error: "Elige el financista." };
  // Lo que ya está de estas tareas (si alguien cambió los países, se respetan).
  const claves = fins.flatMap((f) => [1, 2, 3].map((n) => `${claveFinanciamientoClickup(f.tarea)}:${n}`));
  const existentes = new Map<string, { id: string; financiamiento: string | null; pais_financiado: string | null; pais_paga: string | null }>();
  for (let i = 0; i < claves.length; i += 200) {
    const { data, error } = await supabase.from("fin_grupo_movimientos").select("id, origen_clave, financiamiento, pais_financiado, pais_paga").in("origen_clave", claves.slice(i, i + 200));
    if (error) return { error: /financiamiento|pais_/.test(error.message) ? SIN_MIGRACION_0996 : error.message };
    for (const x of data ?? []) existentes.set(String(x.origen_clave), { id: String(x.id), financiamiento: (x.financiamiento as string | null) ?? null, pais_financiado: (x.pais_financiado as string | null) ?? null, pais_paga: (x.pais_paga as string | null) ?? null });
  }
  // Los financiamientos que ya tienen un pago registrado en el sistema no reciben el de ClickUp (sería el mismo pago dos veces).
  const conPagoPropio = new Set<string>();
  const clavesFin = fins.map((f) => claveFinanciamientoClickup(f.tarea));
  for (let i = 0; i < clavesFin.length; i += 200) {
    const { data, error } = await supabase.from("fin_grupo_movimientos").select("financiamiento, origen_clave").eq("tipo", "abono").in("financiamiento", clavesFin.slice(i, i + 200));
    if (error) return { error: SIN_MIGRACION_0996 };
    for (const x of data ?? []) if (!String(x.origen_clave ?? "").endsWith(":3")) conPagoPropio.add(String(x.financiamiento));
  }
  const { data: otros } = await supabase.from("fin_grupo_movimientos").select("monto, origen_clave").or(`acreedor_id.eq.${financistaId},deudor_id.eq.${financistaId}`).limit(5000);
  const otrosDelFinancista = (otros ?? []).filter((o) => !String(o.origen_clave ?? "").startsWith("clickup:") && !String(o.origen_clave ?? "").startsWith("cruce:"));

  const plan: { f: FinanciamientoClickup; paisFin: string | null; paisPaga: string | null; motivo: MotivoPaisPaga }[] = fins.map((f) => {
    const previo = existentes.get(`${claveFinanciamientoClickup(f.tarea)}:1`);
    const paisDetectado = paisDeOrdenes(f.ordenes, ctx.prefijos);
    // Ya importado con la 0996: se respeta lo que se haya elegido en la pantalla.
    if (previo?.financiamiento) {
      const paisFin = previo.pais_financiado ?? paisDetectado;
      return { f, paisFin, paisPaga: previo.pais_paga, motivo: previo.pais_paga ? (previo.pais_paga === "PA" ? "panama" : "transito") : "por_confirmar" };
    }
    const ini = paisPagaInicial(f, paisDetectado);
    return { f, paisFin: paisDetectado, paisPaga: ini.pais, motivo: ini.motivo };
  });

  const porPais = new Map<string, FilaResumenPais>();
  const cruces = new Map<string, { de: string; a: string; cantidad: number; monto: number }>();
  let pagos = 0;
  for (const p of plan) {
    const pais = p.paisFin ?? "—";
    const fila = porPais.get(pais) ?? { pais, nombre: p.paisFin ? (ctx.nombres.get(p.paisFin) ?? p.paisFin) : "Sin país", financiamientos: 0, inversion: 0, retorno: 0, pagaPanama: 0, porConfirmar: 0, enTransito: 0 };
    fila.financiamientos++;
    fila.inversion = r2(fila.inversion + p.f.inversion);
    fila.retorno = r2(fila.retorno + p.f.retorno);
    if (!p.f.pagado) fila.enTransito++;
    else if (!p.paisPaga) fila.porConfirmar++;
    else if (p.paisPaga === "PA" || MOTIVOS_PA.includes(p.motivo)) fila.pagaPanama++;
    porPais.set(pais, fila);
    if (p.f.pagado && p.paisPaga && !conPagoPropio.has(claveFinanciamientoClickup(p.f.tarea))) {
      pagos++;
      if (p.paisFin && p.paisPaga !== p.paisFin) {
        const k = `${p.paisPaga}|${p.paisFin}`;
        const c = cruces.get(k) ?? { de: ctx.nombres.get(p.paisPaga) ?? p.paisPaga, a: ctx.nombres.get(p.paisFin) ?? p.paisFin, cantidad: 0, monto: 0 };
        c.cantidad++;
        c.monto = r2(c.monto + p.f.retorno);
        cruces.set(k, c);
      }
    }
  }
  const resumen: ResumenClickup = {
    leidos: fins.length,
    nuevos: fins.filter((f) => !existentes.has(`${claveFinanciamientoClickup(f.tarea)}:1`)).length,
    actualizados: fins.filter((f) => existentes.has(`${claveFinanciamientoClickup(f.tarea)}:1`)).length,
    pagos,
    cruces: [...cruces.values()].sort((a, b) => b.monto - a.monto),
    porPais: [...porPais.values()].sort((a, b) => b.retorno - a.retorno),
    porConfirmar: plan.filter((p) => p.f.pagado && !p.paisPaga).length,
    sinPais: plan.filter((p) => !p.paisFin).map((p) => p.f.nombre),
    otrosDelFinancista: { cantidad: otrosDelFinancista.length, monto: r2(otrosDelFinancista.reduce((a, o) => a + Number(o.monto), 0)) },
    omitidas,
  };
  if (!aplicar) return resumen;

  // Las empresas de cada país que hagan falta (Colombia, Honduras…).
  for (const pais of new Set(plan.flatMap((p) => [p.paisFin ?? "PA", p.paisPaga].filter((x): x is string => !!x)))) {
    const r = await asegurarEmpresaPais(supabase, ctx, pais);
    if (typeof r !== "string") return r;
  }
  const filas = plan.flatMap((p) =>
    movimientosDeFinanciamiento(p.f, { financistaId, financista: financista.nombre, paisFinanciado: p.paisFin, paisPaga: p.paisPaga, partePais: ctx.partePais, nombres: ctx.nombres }).filter(
      (m) => !(m.tipo === "abono" && conPagoPropio.has(claveFinanciamientoClickup(p.f.tarea))),
    ),
  );
  const e = await guardarFilas(supabase, filas, "clickup", usuarioId);
  if (e) return { error: `No se pudo guardar: ${e}` };
  // Las cuentas entre países de los pagos.
  const clavesPago = filas.filter((f) => f.tipo === "abono").map((f) => f.origen_clave);
  const ids: string[] = [];
  for (let i = 0; i < clavesPago.length; i += 200) {
    const { data, error } = await supabase.from("fin_grupo_movimientos").select("id").in("origen_clave", clavesPago.slice(i, i + 200));
    if (error) return { error: error.message };
    ids.push(...(data ?? []).map((x) => String(x.id)));
  }
  const rc = await rehacerCruces(supabase, ctx, ids);
  if ("error" in rc) return rc;
  return resumen;
}

// ---------------------------------------------------------------------------------------------
// Pagos y países de un financiamiento
// ---------------------------------------------------------------------------------------------
async function filasDelFinanciamiento(supabase: SupabaseClient, clave: string) {
  const { data, error } = await supabase.from("fin_grupo_movimientos").select("id, acreedor_id, deudor_id, tipo, monto, concepto, ordenes, pais_financiado, pais_paga, vinculo_de, origen, fecha, vence").eq("financiamiento", clave);
  if (error) return { error: SIN_MIGRACION_0996 } as const;
  return { filas: data ?? [] } as const;
}

export async function registrarPago(
  supabase: SupabaseClient,
  ctx: ContextoGrupo,
  p: { financiamiento: string; fecha: string; monto: number; paisPaga: string; clave: string; origen: "manual" | "excel" | "sistema"; usuarioId: string | null; nota?: string | null; pagoId?: string; codigoPago?: string },
): Promise<{ id: string } | { error: string }> {
  const r = await filasDelFinanciamiento(supabase, p.financiamiento);
  if ("error" in r) return { error: r.error ?? SIN_MIGRACION_0996 };
  const capital = r.filas.find((f) => f.tipo === "prestamo" && !f.vinculo_de && ctx.financistas.some((x) => x.id === f.acreedor_id));
  if (!capital) return { error: "El financiamiento ya no existe." };
  const paga = await asegurarEmpresaPais(supabase, ctx, p.paisPaga);
  if (typeof paga !== "string") return paga;
  const financista = ctx.financistas.find((x) => x.id === capital.acreedor_id)?.nombre ?? "el financista";
  const nombre = String(capital.concepto).replace(/^Financiamiento [^·]*·\s*/, "");
  const fila = {
    origen_clave: p.clave,
    financiamiento: p.financiamiento,
    acreedor_id: capital.acreedor_id,
    deudor_id: capital.deudor_id,
    tipo: "abono",
    fecha: p.fecha,
    vence: null,
    monto: r2(p.monto),
    concepto: `${p.codigoPago ? `${p.codigoPago} · ` : ""}Pago a ${financista} · ${nombre} (pagó ${ctx.nombres.get(p.paisPaga) ?? p.paisPaga})`.slice(0, 300),
    ordenes: capital.ordenes ?? [],
    pais_financiado: capital.pais_financiado,
    pais_paga: p.paisPaga,
    segmento: "financiamientos",
    nota: p.nota ?? null,
    origen: p.origen,
    ...(p.usuarioId ? { creado_por: p.usuarioId } : {}),
    ...(p.pagoId ? { pago_id: p.pagoId } : {}),
  };
  const { data, error } = await supabase.from("fin_grupo_movimientos").upsert(fila, { onConflict: "origen_clave" }).select("id").single();
  if (error || !data) return { error: error?.message ?? "No se pudo guardar el pago." };
  // Quién pagó queda en el pago (no en el financiamiento): así quitar el pago lo deja otra vez «por confirmar».
  const rc = await rehacerCruces(supabase, ctx, [String(data.id)]);
  if ("error" in rc) return rc;
  return { id: String(data.id) };
}

// ---------------------------------------------------------------------------------------------
// Pagos por lote (migración 1002)
// ---------------------------------------------------------------------------------------------
export const SIN_MIGRACION_1002 = "Falta correr la migración 1002 (pagos de financiamientos por lote) en Supabase.";

export interface PagoLote {
  id: string;
  numero: number;
  codigo: string;
  fecha: string;
  monto: number;
  paisPaga: string;
  nota: string | null;
  comprobanteRuta: string | null;
  comprobanteNombre: string | null;
  creadoPor: string | null;
}

/** Los pagos por lote (vacío sin la migración 1002). */
export async function pagosLote(supabase: SupabaseClient): Promise<PagoLote[]> {
  const r = await traerTodasConError<Record<string, unknown>>(
    (d, h) =>
      supabase
        .from("fin_financiamiento_pagos")
        .select("id, numero, fecha, monto, pais_paga, nota, comprobante_ruta, comprobante_nombre, creado_por")
        .order("numero")
        .range(d, h) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>,
  );
  if (r.error) return [];
  return (r.data ?? []).map((x) => ({
    id: String(x.id),
    numero: Number(x.numero),
    codigo: codigoPago(Number(x.numero)),
    fecha: String(x.fecha).slice(0, 10),
    monto: Number(x.monto),
    paisPaga: String(x.pais_paga),
    nota: (x.nota as string | null) ?? null,
    comprobanteRuta: (x.comprobante_ruta as string | null) ?? null,
    comprobanteNombre: (x.comprobante_nombre as string | null) ?? null,
    creadoPor: (x.creado_por as string | null) ?? null,
  }));
}

/**
 * Registra un pago al financista que cubre varias órdenes: un registro con su código, fecha, monto total, país que pagó,
 * comprobante y comentario, y un abono por orden (con la cuenta entre países si pagó otro país). Si algo falla a medias,
 * se quita el pago entero (los abonos y las cuentas caen con él).
 */
export async function registrarPagoLote(
  supabase: SupabaseClient,
  ctx: ContextoGrupo,
  p: {
    fecha: string;
    paisPaga: string;
    nota: string | null;
    comprobante: { ruta: string; nombre: string; tipo: string } | null;
    lineas: LineaPago[];
    usuarioId: string | null;
    hoy: string;
  },
): Promise<{ id: string; codigo: string; total: number; ordenes: string[] } | { error: string }> {
  const act = await financiamientosActuales(supabase, ctx, p.hoy);
  if ("error" in act) return act;
  const rev = revisarPagoLote(p.lineas, act.fins);
  if ("error" in rev) return rev;
  const paga = await asegurarEmpresaPais(supabase, ctx, p.paisPaga);
  if (typeof paga !== "string") return paga;
  const { data: pago, error } = await supabase
    .from("fin_financiamiento_pagos")
    .insert({
      fecha: p.fecha,
      monto: rev.total,
      pais_paga: p.paisPaga,
      nota: p.nota,
      comprobante_ruta: p.comprobante?.ruta ?? null,
      comprobante_nombre: p.comprobante?.nombre ?? null,
      comprobante_tipo: p.comprobante?.tipo ?? null,
      ...(p.usuarioId ? { creado_por: p.usuarioId } : {}),
    })
    .select("id, numero")
    .single();
  if (error || !pago) return { error: error?.code === "42P01" || /fin_financiamiento_pagos/.test(error?.message ?? "") ? SIN_MIGRACION_1002 : (error?.message ?? "No se pudo guardar el pago.") };
  const id = String(pago.id);
  const codigo = codigoPago(Number(pago.numero));
  const ordenes: string[] = [];
  for (const l of rev.lineas) {
    const f = act.fins.find((x) => x.clave === l.clave)!;
    const r = await registrarPago(supabase, ctx, {
      financiamiento: l.clave,
      fecha: p.fecha,
      monto: l.monto,
      paisPaga: p.paisPaga,
      clave: `pago:${id}:${l.clave}`.slice(0, 120),
      origen: "manual",
      usuarioId: p.usuarioId,
      nota: p.nota,
      pagoId: id,
      codigoPago: codigo,
    });
    if ("error" in r) {
      await supabase.from("fin_financiamiento_pagos").delete().eq("id", id);
      return { error: `${f.nombre}: ${r.error}` };
    }
    ordenes.push(f.nombre);
  }
  return { id, codigo, total: rev.total, ordenes };
}

/** Quita un pago por lote: sus abonos y las cuentas entre países que dejaron caen con él. Devuelve lo que era. */
export async function quitarPagoLote(supabase: SupabaseClient, id: string): Promise<{ codigo: string; monto: number; ruta: string | null } | { error: string }> {
  const { data, error } = await supabase.from("fin_financiamiento_pagos").select("numero, monto, comprobante_ruta").eq("id", id).maybeSingle();
  if (error) return { error: SIN_MIGRACION_1002 };
  if (!data) return { error: "El pago ya no existe." };
  const { error: e2 } = await supabase.from("fin_financiamiento_pagos").delete().eq("id", id);
  if (e2) return { error: e2.message };
  return { codigo: codigoPago(Number(data.numero)), monto: Number(data.monto), ruta: (data.comprobante_ruta as string | null) ?? null };
}

/**
 * Cambia el país de la compra y el que paga de un financiamiento: el financista pasa a cobrarle a la empresa del país de la
 * compra y las cuentas entre países de sus pagos se rehacen (el país que paga vale también para los pagos ya registrados).
 */
export async function cambiarPaises(supabase: SupabaseClient, ctx: ContextoGrupo, clave: string, paisFinanciado: string, paisPaga: string | null | undefined): Promise<{ antes: { financiado: string | null; paga: string | null } } | { error: string }> {
  const r = await filasDelFinanciamiento(supabase, clave);
  if ("error" in r) return { error: r.error ?? SIN_MIGRACION_0996 };
  const propias = r.filas.filter((f) => !f.vinculo_de);
  if (!propias.length) return { error: "El financiamiento ya no existe." };
  if (propias.some((f) => f.origen === "libro")) return { error: "Este financiamiento viene del libro: se cambia desde la ficha del gasto." };
  const deudor = await asegurarEmpresaPais(supabase, ctx, paisFinanciado);
  if (typeof deudor !== "string") return deudor;
  if (paisPaga) {
    const x = await asegurarEmpresaPais(supabase, ctx, paisPaga);
    if (typeof x !== "string") return x;
  }
  const capital = propias.find((f) => f.tipo === "prestamo");
  const antes = { financiado: (capital?.pais_financiado as string | null) ?? null, paga: (capital?.pais_paga as string | null) ?? null };
  const financistas = new Set(ctx.financistas.map((f) => f.id));
  const ids = propias.filter((f) => financistas.has(String(f.acreedor_id))).map((f) => String(f.id));
  const { error } = await supabase.from("fin_grupo_movimientos").update({ pais_financiado: paisFinanciado, deudor_id: deudor }).in("id", ids);
  if (error) return { error: error.message };
  // `undefined` = no se toca quién paga (lo dicen los pagos).
  if (paisPaga !== undefined) {
    const { error: e2 } = await supabase.from("fin_grupo_movimientos").update({ pais_paga: paisPaga }).in("id", ids);
    if (e2) return { error: e2.message };
  }
  const pagos = propias.filter((f) => f.tipo === "abono").map((f) => String(f.id));
  if (pagos.length) {
    const rc = await rehacerCruces(supabase, ctx, pagos);
    if ("error" in rc) return rc;
  }
  return { antes };
}

// ---------------------------------------------------------------------------------------------
// Estados de cuenta entre países (Francis)
// ---------------------------------------------------------------------------------------------
export interface PlanPartida {
  clave: string;
  tipo: "pago_financiamiento" | "prestamo" | "costo" | "abono";
  fecha: string | null;
  monto: number;
  concepto: string;
  ordenes: string[];
  seccion: string;
  /** Qué se hará. */
  accion: "pago" | "movimiento" | "ya_esta" | "repetido" | "sin_fecha";
  /** El financiamiento al que se le registra el pago, o por qué no. */
  detalle: string;
}

export interface ResumenEstado {
  deudor: string;
  acreedor: string;
  corte: string | null;
  partidas: PlanPartida[];
  totales: { deuda: number; abonos: number; saldo: number };
  totalDeudaExcel: number | null;
  informativo: { concepto: string; monto: number; nota: string; enSistema: number | null }[];
}

export async function importarEstadoCuenta(supabase: SupabaseClient, ctx: ContextoGrupo, e: EstadoCuentaLeido, hoy: string, aplicar: boolean, usuarioId: string | null): Promise<ResumenEstado | { error: string }> {
  const nombre = (p: string) => ctx.nombres.get(p) ?? p;
  const actuales = await financiamientosActuales(supabase, ctx, hoy);
  if ("error" in actuales) return actuales;
  const acreedorId = ctx.partePais.get(e.acreedor) ?? null;
  const deudorId = ctx.partePais.get(e.deudor) ?? null;
  const claves = new Set(actuales.movs.map((m) => m.origenClave).filter((c): c is string => !!c));
  // Lo que ya hay entre los dos países (cargado a mano o de ClickUp): un movimiento con el mismo monto y fecha cercana se
  // toma como ya cargado y no se repite.
  const delPar = actuales.movs.filter(
    (m) => !m.origenClave?.startsWith("excel:") && !m.vinculoDe && ((m.acreedorId === acreedorId && m.deudorId === deudorId) || (m.acreedorId === deudorId && m.deudorId === acreedorId)),
  );
  const dias = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
  const usados = new Set<string>();
  const pendientePor = new Map(actuales.fins.map((f) => [f.clave, f.pendiente]));
  const fins = actuales.fins;

  const partidas: PlanPartida[] = e.partidas.map((p) => {
    const base = { clave: p.clave, tipo: p.tipo, fecha: p.fecha, monto: p.monto, concepto: p.concepto, ordenes: p.ordenes, seccion: p.seccion };
    if (claves.has(p.clave)) return { ...base, accion: "ya_esta" as const, detalle: "Ya se importó antes." };
    if (!p.fecha) return { ...base, accion: "sin_fecha" as const, detalle: "Sin fecha: no se importa." };
    if (p.tipo === "pago_financiamiento") {
      const vivos = fins.map((f) => ({ ...f, pendiente: pendientePor.get(f.clave) ?? f.pendiente }));
      const f = financiamientoParaPago(vivos, p.ordenes[0] ?? "", p.monto);
      if (f) {
        pendientePor.set(f.clave, r2(Math.max(0, (pendientePor.get(f.clave) ?? f.pendiente) - p.monto)));
        return { ...base, accion: "pago" as const, detalle: `Pago del financiamiento ${f.nombre} (retorno ${f.retorno.toFixed(2)}; pagó ${nombre(e.acreedor)})` };
      }
      return { ...base, accion: "movimiento" as const, detalle: `No encontré el financiamiento de ${p.ordenes[0] ?? "esa orden"} con saldo: queda como préstamo entre países.` };
    }
    const igual = delPar.find((m) => !usados.has(m.id) && Math.abs(m.monto - p.monto) < 0.01 && (p.tipo === "abono") === (m.tipo === "abono") && dias(m.fecha, p.fecha!) <= 5);
    if (igual) {
      usados.add(igual.id);
      return { ...base, accion: "repetido" as const, detalle: `Ya está en el sistema: «${igual.concepto}» del ${igual.fecha}.` };
    }
    return { ...base, accion: "movimiento" as const, detalle: p.tipo === "abono" ? `${nombre(e.deudor)} le abona a ${nombre(e.acreedor)}` : `${nombre(e.deudor)} le debe a ${nombre(e.acreedor)}` };
  });

  const vigentes = partidas.filter((p) => p.accion === "pago" || p.accion === "movimiento" || p.accion === "ya_esta" || p.accion === "repetido");
  const deuda = r2(vigentes.filter((p) => p.tipo !== "abono").reduce((a, p) => a + p.monto, 0));
  const abonos = r2(vigentes.filter((p) => p.tipo === "abono").reduce((a, p) => a + p.monto, 0));
  // Los retornos del Excel sin detalle: lo que el sistema ya cobra al deudor por financiamientos pagados por el acreedor.
  const crucesPar = actuales.movs.filter((m) => m.vinculoDe && m.acreedorId === acreedorId && m.deudorId === deudorId).reduce((a, m) => a + m.monto, 0);
  const resumen: ResumenEstado = {
    deudor: e.deudor,
    acreedor: e.acreedor,
    corte: e.corte,
    partidas,
    totales: { deuda, abonos, saldo: r2(deuda - abonos) },
    totalDeudaExcel: e.totalDeuda,
    informativo: e.informativo.map((x) => ({ ...x, enSistema: /^retornos/i.test(x.concepto) ? r2(crucesPar) : null })),
  };
  if (!aplicar) return resumen;

  const acreedor = await asegurarEmpresaPais(supabase, ctx, e.acreedor);
  if (typeof acreedor !== "string") return acreedor;
  const deudor = await asegurarEmpresaPais(supabase, ctx, e.deudor);
  if (typeof deudor !== "string") return deudor;
  const archivo = `Estado de cuenta ${nombre(e.deudor)} → ${nombre(e.acreedor)}${e.corte ? ` al ${e.corte}` : ""}`;
  const filas: FilaMovNueva[] = [];
  const pendientes2 = new Map(actuales.fins.map((f) => [f.clave, f.pendiente]));
  for (const p of partidas) {
    if (p.accion === "pago") {
      const vivos = fins.map((f) => ({ ...f, pendiente: pendientes2.get(f.clave) ?? f.pendiente }));
      const f = financiamientoParaPago(vivos, p.ordenes[0] ?? "", p.monto);
      if (!f) continue;
      pendientes2.set(f.clave, r2(Math.max(0, (pendientes2.get(f.clave) ?? f.pendiente) - p.monto)));
      // Un financiamiento sin país toma el del deudor del estado de cuenta; si ya tiene, se respeta.
      if (!f.paisFinanciado) {
        const c = await cambiarPaises(supabase, ctx, f.clave, e.deudor, undefined);
        if ("error" in c) return c;
      }
      const r = await registrarPago(supabase, ctx, { financiamiento: f.clave, fecha: p.fecha!, monto: p.monto, paisPaga: e.acreedor, clave: p.clave, origen: "excel", usuarioId, nota: archivo });
      if ("error" in r) return r;
      continue;
    }
    if (p.accion !== "movimiento") continue;
    const esAbono = p.tipo === "abono";
    filas.push({
      origen_clave: p.clave,
      financiamiento: null,
      acreedor_id: acreedor,
      deudor_id: deudor,
      tipo: esAbono ? "abono" : p.tipo === "costo" ? "costo" : "prestamo",
      fecha: p.fecha!,
      vence: null,
      monto: p.monto,
      concepto: p.concepto.slice(0, 300),
      ordenes: p.ordenes,
      pais_financiado: null,
      pais_paga: null,
      // Entre dos países: préstamo sin interés, aunque la sección hable de financiamientos (María José, 4 dic 2026).
      segmento: "entre_paises",
      nota: `${archivo} · ${p.seccion}`.slice(0, 1000),
    });
  }
  const err = await guardarFilas(supabase, filas, "excel", usuarioId);
  if (err) return { error: `No se pudo guardar: ${err}` };
  return resumen;
}

export { claveCruce };
