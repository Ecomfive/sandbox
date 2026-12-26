// Lectura de Tesorería › Préstamos del grupo (migración 0983). La usan la página, sus acciones y la alerta de vencimientos.
// Solo lectura con el cliente de servicio; los permisos los decide quien llama.

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { leerComprobantes, type ComprobanteGrupo } from "./comprobantes-grupo";
import { codigoPago } from "./financiamientos";
import type { ClaseParte, Confirmacion, MovGrupo, ParteGrupo, TipoMovGrupo } from "./prestamos-grupo";

export const SIN_MIGRACION_GRUPO = "Falta correr la migración 0983 (préstamos del grupo) en Supabase.";

export interface MovGrupoVista extends MovGrupo {
  medio: string | null;
  nota: string | null;
  origen: "manual" | "clickup" | "libro" | "sistema" | "excel";
  soporte: string | null;
  origenClave: string | null;
  /** Migración 0996: segmento, países de un financiamiento y el pago que originó una cuenta entre países. */
  segmento: string | null;
  financiamiento: string | null;
  paisFinanciado: string | null;
  paisPaga: string | null;
  vinculoDe: string | null;
  /** El pago por lote de Financiamientos (migración 1002): de él sale su comprobante. */
  pagoId: string | null;
  /** Migración 1226: los comprobantes subidos en el propio movimiento. */
  comprobantes: ComprobanteGrupo[];
}

export interface DatosGrupo {
  partes: (ParteGrupo & { activo: boolean })[];
  movs: MovGrupoVista[];
  /** ¿Ya se corrió la migración 1226? Sin ella no se ofrece subir comprobantes. */
  conComprobantes: boolean;
}

const COLUMNAS = "id, acreedor_id, deudor_id, tipo, fecha, vence, monto, concepto, ordenes, medio, nota, origen, origen_clave";

export async function cargarPrestamosGrupo(supabase: SupabaseClient): Promise<DatosGrupo | null> {
  const leer = (columnas: string) =>
    traerTodasConError<Record<string, unknown>>(
      (desde, hasta) =>
        supabase.from("fin_grupo_movimientos").select(columnas).order("fecha").order("id").range(desde, hasta) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>,
    );
  const conPaises = `${COLUMNAS}, naturaleza, soporte, segmento, financiamiento, pais_financiado, pais_paga, vinculo_de`;
  const [partes, completo] = await Promise.all([
    supabase.from("fin_grupo_partes").select("id, nombre, clase, activo, orden").order("orden").order("nombre"),
    leer(`${conPaises}, pago_id, comprobantes`),
  ]);
  // Sin la migración 1226, sin comprobantes; sin la 1002, sin pagos por lote; sin la 0996, sin países ni segmento; sin la
  // 0989, sin naturaleza ni soporte (todo es deuda).
  let movs = completo;
  for (const columnas of [`${conPaises}, pago_id`, conPaises, `${COLUMNAS}, naturaleza, soporte`, COLUMNAS]) {
    if (!movs.error) break;
    movs = await leer(columnas);
  }
  if (partes.error || movs.error) return null;
  return {
    conComprobantes: !completo.error,
    partes: (partes.data ?? []).map((p) => ({ id: p.id as string, nombre: p.nombre as string, clase: p.clase as ClaseParte, activo: p.activo !== false })),
    movs: (movs.data ?? []).map((m) => ({
      id: m.id as string,
      acreedorId: m.acreedor_id as string,
      deudorId: m.deudor_id as string,
      tipo: m.tipo as TipoMovGrupo,
      fecha: String(m.fecha).slice(0, 10),
      vence: m.vence ? String(m.vence).slice(0, 10) : null,
      monto: Number(m.monto),
      concepto: m.concepto as string,
      ordenes: (m.ordenes as string[] | null) ?? [],
      medio: (m.medio as string | null) ?? null,
      nota: (m.nota as string | null) ?? null,
      origen: m.origen as MovGrupoVista["origen"],
      naturaleza: m.naturaleza === "aporte" ? ("aporte" as const) : ("deuda" as const),
      soporte: (m.soporte as string | null) ?? null,
      origenClave: (m.origen_clave as string | null) ?? null,
      segmento: (m.segmento as string | null) ?? null,
      financiamiento: (m.financiamiento as string | null) ?? null,
      paisFinanciado: (m.pais_financiado as string | null) ?? null,
      paisPaga: (m.pais_paga as string | null) ?? null,
      vinculoDe: (m.vinculo_de as string | null) ?? null,
      pagoId: (m.pago_id as string | null | undefined) ?? null,
      comprobantes: leerComprobantes(m.comprobantes),
    })),
  };
}

/**
 * El comprobante de cada pago de Financiamientos que lo tiene (id del pago → su código y el nombre del archivo). Los préstamos
 * entre países que nacen de un pago lo muestran sin volver a subirlo. Sin la migración 1002, vacío.
 */
export async function cargarComprobantesPagos(supabase: SupabaseClient): Promise<Map<string, { codigo: string; nombre: string }>> {
  const { data } = await traerTodasConError<Record<string, unknown>>(
    (desde, hasta) =>
      supabase.from("fin_financiamiento_pagos").select("id, numero, comprobante_nombre").not("comprobante_ruta", "is", null).order("id").range(desde, hasta) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>,
  );
  return new Map((data ?? []).map((p) => [String(p.id), { codigo: codigoPago(Number(p.numero)), nombre: (p.comprobante_nombre as string | null) ?? "comprobante" }]));
}

export interface TasaParte {
  id: string;
  nombre: string;
  tasaCiclo: number | null;
  diasCiclo: number | null;
}

/** La tasa por ciclo de cada financista (migración 0985). Sin la migración, null. */
export async function cargarTasasFinancistas(supabase: SupabaseClient): Promise<TasaParte[] | null> {
  const { data, error } = await supabase.from("fin_grupo_partes").select("id, nombre, tasa_ciclo, dias_ciclo").eq("clase", "financista").order("orden").order("nombre");
  if (error) return null;
  return (data ?? []).map((p) => ({
    id: p.id as string,
    nombre: p.nombre as string,
    tasaCiclo: p.tasa_ciclo === null || p.tasa_ciclo === undefined ? null : Number(p.tasa_ciclo),
    diasCiclo: p.dias_ciclo === null || p.dias_ciclo === undefined ? null : Number(p.dias_ciclo),
  }));
}

export interface TasaPar {
  acreedorId: string;
  deudorId: string;
  tasaAnual: number;
}

/** Tasas entre empresas y saldos confirmados (migración 0989). Sin la migración, null. */
export async function cargarExtrasGrupo(supabase: SupabaseClient): Promise<{ tasas: TasaPar[]; confirmaciones: Confirmacion[] } | null> {
  const [t, c] = await Promise.all([
    supabase.from("fin_grupo_pares").select("acreedor_id, deudor_id, tasa_anual"),
    supabase.from("fin_grupo_confirmaciones").select("id, acreedor_id, deudor_id, fecha_corte, saldo_acreedor, saldo_deudor, nota").order("fecha_corte", { ascending: false }).limit(200),
  ]);
  if (t.error || c.error) return null;
  const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    tasas: (t.data ?? []).map((x) => ({ acreedorId: x.acreedor_id as string, deudorId: x.deudor_id as string, tasaAnual: Number(x.tasa_anual) })),
    confirmaciones: (c.data ?? []).map((x) => ({
      id: x.id as string,
      acreedorId: x.acreedor_id as string,
      deudorId: x.deudor_id as string,
      fechaCorte: String(x.fecha_corte).slice(0, 10),
      saldoAcreedor: num(x.saldo_acreedor),
      saldoDeudor: num(x.saldo_deudor),
      nota: (x.nota as string | null) ?? null,
    })),
  };
}
