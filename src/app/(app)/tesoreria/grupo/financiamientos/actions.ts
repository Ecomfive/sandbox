"use server";

// Acciones de Tesorería › Préstamos del grupo › Financiamientos (migración 0996): importar el export de ClickUp y los
// estados de cuenta entre países, registrar pagos con el país que pagó, cambiar los países de un financiamiento y crear uno
// nuevo. Toda acción pide Tesorería (escritura para cambiar) y ver toda la empresa. Devuelven el error como valor.

import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { registrarAuditoria } from "@/lib/auditoria";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { hoyPanama } from "@/lib/af4/fecha";
import { createServiceClient } from "@/lib/supabase/server";
import { leerEstadoCuenta, leerFinanciamientosClickup, paisDeOrdenes } from "@/lib/finanzas/financiamientos";
import { leerOrdenes } from "@/lib/finanzas/prestamos-grupo";
import {
  asegurarEmpresaPais,
  cambiarPaises,
  contextoGrupo,
  financiamientosActuales,
  importarClickup,
  importarEstadoCuenta,
  registrarPago,
  SIN_MIGRACION_0996,
  type ResumenClickup,
  type ResumenEstado,
} from "@/lib/finanzas/financiamientos-servidor";

const MODULO = "tesoreria";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const PAIS = /^[A-Z]{2}$/;
const CLAVE = /^[A-Za-z0-9:_\-]{3,80}$/;
const usd = (v: number) => `US$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function revalidar() {
  revalidatePath("/tesoreria/grupo");
  revalidatePath("/tesoreria/grupo/financiamientos");
  revalidatePath("/cuentas-por-cobrar");
  revalidatePath("/cuentas-por-pagar");
  revalidatePath("/costos-mercancia");
  revalidatePath("/rentabilidad/compras");
}

async function acceso(escritura: boolean) {
  return exigirAcceso({ modulo: MODULO, escritura, todaLaEmpresa: true });
}

/** Las filas de una hoja como llegan del navegador: solo números, textos cortos o nada; hasta 5.000 filas de 60 columnas. */
function filasSeguras(v: unknown): unknown[][] | null {
  if (!Array.isArray(v) || v.length > 5000) return null;
  const salida: unknown[][] = [];
  for (const f of v) {
    if (!Array.isArray(f) || f.length > 60) return null;
    salida.push(f.map((c) => (typeof c === "number" && Number.isFinite(c) ? c : typeof c === "string" ? c.slice(0, 1000) : typeof c === "boolean" ? String(c) : null)));
  }
  return salida;
}

function hojasSeguras(v: unknown): { nombre: string; filas: unknown[][] }[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > 12) return null;
  const salida: { nombre: string; filas: unknown[][] }[] = [];
  for (const h of v) {
    if (!h || typeof h !== "object") return null;
    const filas = filasSeguras((h as { filas?: unknown }).filas);
    if (!filas) return null;
    salida.push({ nombre: String((h as { nombre?: unknown }).nombre ?? "").slice(0, 80), filas });
  }
  return salida;
}

const atrapar = (e: unknown, defecto: string) => ({ error: e instanceof Error ? e.message : defecto });

// ---------------------------------------------------------------------------------------------
// ClickUp
// ---------------------------------------------------------------------------------------------
async function clickup(filasCrudas: unknown, financistaId: unknown, aplicar: boolean): Promise<ResumenClickup | { error: string }> {
  const a = await acceso(aplicar);
  if (!a.usuario) return { error: a.error ?? "Sin acceso." };
  if (typeof financistaId !== "string" || !UUID.test(financistaId)) return { error: "Elige el financista." };
  const filas = filasSeguras(filasCrudas);
  if (!filas) return { error: "El archivo no se pudo leer (máximo 5.000 filas)." };
  const lectura = leerFinanciamientosClickup(filas);
  if (!lectura.financiamientos.length) return { error: lectura.omitidas[0]?.motivo ?? "El archivo no trae financiamientos." };
  const supabase = createServiceClient();
  const ctx = await contextoGrupo(supabase);
  if ("error" in ctx) return ctx;
  const r = await importarClickup(supabase, ctx, lectura.financiamientos, lectura.omitidas, financistaId, aplicar, a.usuario.id);
  if ("error" in r || !aplicar) return r;
  await registrarAuditoria({
    accion: "importar_financiamientos_clickup",
    entidad: "fin_grupo_movimientos",
    detalle: `${r.leidos} financiamientos de ClickUp (${r.nuevos} nuevos, ${r.actualizados} actualizados) · ${r.pagos} pagos · ${r.porConfirmar} por confirmar quién pagó${r.cruces.length ? ` · ${r.cruces.map((c) => `${c.a} le debe a ${c.de} ${usd(c.monto)}`).join(", ")}` : ""}`,
  });
  revalidar();
  return r;
}

export async function previsualizarClickup(filas: unknown, financistaId: unknown) {
  try {
    return await clickup(filas, financistaId, false);
  } catch (e) {
    return atrapar(e, "No se pudo leer el archivo.");
  }
}

export async function aplicarClickup(filas: unknown, financistaId: unknown) {
  try {
    return await clickup(filas, financistaId, true);
  } catch (e) {
    return atrapar(e, "No se pudo importar.");
  }
}

// ---------------------------------------------------------------------------------------------
// Estados de cuenta entre países
// ---------------------------------------------------------------------------------------------
async function estado(hojasCrudas: unknown, aplicar: boolean): Promise<ResumenEstado | { error: string }> {
  const a = await acceso(aplicar);
  if (!a.usuario) return { error: a.error ?? "Sin acceso." };
  const hojas = hojasSeguras(hojasCrudas);
  if (!hojas) return { error: "El archivo no se pudo leer." };
  const leido = leerEstadoCuenta(hojas);
  if ("error" in leido) return leido;
  const supabase = createServiceClient();
  const ctx = await contextoGrupo(supabase);
  if ("error" in ctx) return ctx;
  const r = await importarEstadoCuenta(supabase, ctx, leido, hoyPanama(), aplicar, a.usuario.id);
  if ("error" in r || !aplicar) return r;
  const hechas = r.partidas.filter((p) => p.accion === "pago" || p.accion === "movimiento");
  await registrarAuditoria({
    accion: "importar_estado_cuenta_paises",
    entidad: "fin_grupo_movimientos",
    detalle: `Estado de cuenta ${r.deudor} → ${r.acreedor}${r.corte ? ` al ${r.corte}` : ""}: ${hechas.length} partidas importadas (${hechas.filter((p) => p.accion === "pago").length} pagos de financiamientos), ${r.partidas.filter((p) => p.accion === "repetido" || p.accion === "ya_esta").length} ya estaban`,
  });
  revalidar();
  return r;
}

export async function previsualizarEstadoCuenta(hojas: unknown) {
  try {
    return await estado(hojas, false);
  } catch (e) {
    return atrapar(e, "No se pudo leer el estado de cuenta.");
  }
}

export async function aplicarEstadoCuenta(hojas: unknown) {
  try {
    return await estado(hojas, true);
  } catch (e) {
    return atrapar(e, "No se pudo importar el estado de cuenta.");
  }
}

// ---------------------------------------------------------------------------------------------
// Un financiamiento
// ---------------------------------------------------------------------------------------------
export async function registrarPagoFinanciamiento(clave: unknown, fecha: unknown, monto: unknown, paisPaga: unknown): Promise<{ error?: string }> {
  try {
    const a = await acceso(true);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    if (typeof clave !== "string" || !CLAVE.test(clave)) return { error: "Financiamiento inválido." };
    if (typeof fecha !== "string" || !FECHA.test(fecha)) return { error: "Elige la fecha del pago." };
    if (typeof paisPaga !== "string" || !PAIS.test(paisPaga)) return { error: "Elige quién pagó." };
    const m = typeof monto === "number" ? monto : Number(String(monto ?? "").replace(",", "."));
    if (!Number.isFinite(m) || m <= 0 || m > 10_000_000) return { error: "El monto debe ser mayor a cero." };
    const supabase = createServiceClient();
    const ctx = await contextoGrupo(supabase);
    if ("error" in ctx) return ctx;
    const r = await registrarPago(supabase, ctx, { financiamiento: clave, fecha, monto: m, paisPaga, clave: `pago:${randomUUID()}`, origen: "manual", usuarioId: a.usuario.id });
    if ("error" in r) return r;
    await registrarAuditoria({ accion: "pago_financiamiento", entidad: "fin_grupo_movimientos", entidadId: r.id, detalle: `${usd(m)} el ${fecha} · pagó ${ctx.nombres.get(paisPaga) ?? paisPaga} · ${clave}` });
    revalidar();
    return {};
  } catch (e) {
    return atrapar(e, "No se pudo registrar el pago.");
  }
}

/** Confirmar quién pagó varios financiamientos ya devueltos: se registra el pago de lo pendiente en su fecha de vencimiento. */
export async function confirmarPagadores(claves: unknown, paisPaga: unknown): Promise<{ error?: string; hechos?: number }> {
  try {
    const a = await acceso(true);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    if (!Array.isArray(claves) || !claves.length || claves.length > 300 || !claves.every((c) => typeof c === "string" && CLAVE.test(c))) return { error: "Marca de 1 a 300 financiamientos." };
    if (typeof paisPaga !== "string" || !PAIS.test(paisPaga)) return { error: "Elige quién pagó." };
    const supabase = createServiceClient();
    const ctx = await contextoGrupo(supabase);
    if ("error" in ctx) return ctx;
    const hoy = hoyPanama();
    const act = await financiamientosActuales(supabase, ctx, hoy);
    if ("error" in act) return act;
    let hechos = 0;
    for (const clave of new Set(claves as string[])) {
      const f = act.fins.find((x) => x.clave === clave);
      if (!f || f.pendiente <= 0.005) continue;
      const r = await registrarPago(supabase, ctx, { financiamiento: clave, fecha: f.vence && f.vence <= hoy ? f.vence : hoy, monto: f.pendiente, paisPaga, clave: `pago:${randomUUID()}`, origen: "manual", usuarioId: a.usuario.id });
      if ("error" in r) return { error: `${f.nombre}: ${r.error}`, hechos };
      hechos++;
    }
    await registrarAuditoria({ accion: "pago_financiamiento", entidad: "fin_grupo_movimientos", detalle: `Confirmado: pagó ${ctx.nombres.get(paisPaga) ?? paisPaga} ${hechos} financiamientos` });
    revalidar();
    return { hechos };
  } catch (e) {
    return atrapar(e, "No se pudo confirmar.");
  }
}

export async function cambiarPaisesFinanciamiento(clave: unknown, paisFinanciado: unknown, paisPaga: unknown): Promise<{ error?: string }> {
  try {
    const a = await acceso(true);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    if (typeof clave !== "string" || !CLAVE.test(clave)) return { error: "Financiamiento inválido." };
    if (typeof paisFinanciado !== "string" || !PAIS.test(paisFinanciado)) return { error: "Elige el país del financiamiento." };
    const paga = paisPaga === "" || paisPaga === null ? null : paisPaga;
    if (paga !== null && (typeof paga !== "string" || !PAIS.test(paga))) return { error: "País que paga inválido." };
    const supabase = createServiceClient();
    const ctx = await contextoGrupo(supabase);
    if ("error" in ctx) return ctx;
    const r = await cambiarPaises(supabase, ctx, clave, paisFinanciado, paga as string | null);
    if ("error" in r) return r;
    const n = (p: string | null) => (p ? (ctx.nombres.get(p) ?? p) : "—");
    await registrarAuditoria({
      accion: "paises_financiamiento",
      entidad: "fin_grupo_movimientos",
      detalle: clave,
      antes: { "País del financiamiento": n(r.antes.financiado), "País que paga": n(r.antes.paga) },
      despues: { "País del financiamiento": n(paisFinanciado), "País que paga": n(paga as string | null) },
    });
    revalidar();
    return {};
  } catch (e) {
    return atrapar(e, "No se pudo cambiar.");
  }
}

/** Quita un pago de un financiamiento (y la cuenta entre países que dejó). */
export async function eliminarPagoFinanciamiento(id: unknown): Promise<{ error?: string }> {
  try {
    const a = await acceso(true);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    if (typeof id !== "string" || !UUID.test(id)) return { error: "Pago inválido." };
    const supabase = createServiceClient();
    const { data: m, error } = await supabase.from("fin_grupo_movimientos").select("tipo, monto, concepto, origen, financiamiento").eq("id", id).maybeSingle();
    if (error) return { error: SIN_MIGRACION_0996 };
    if (!m || m.tipo !== "abono" || !m.financiamiento) return { error: "El pago ya no existe." };
    if (m.origen === "libro") return { error: "Este pago viene del libro: se quita desde la ficha del gasto." };
    const { error: e2 } = await supabase.from("fin_grupo_movimientos").delete().eq("id", id);
    if (e2) return { error: e2.message };
    await registrarAuditoria({ accion: "eliminar_pago_financiamiento", entidad: "fin_grupo_movimientos", entidadId: id, detalle: `${usd(Number(m.monto))} · ${m.concepto}` });
    revalidar();
    return {};
  } catch (e) {
    return atrapar(e, "No se pudo quitar el pago.");
  }
}

/** Un financiamiento nuevo: capital y costo del financista con la empresa del país de la compra. */
export async function crearFinanciamiento(formData: FormData): Promise<{ error?: string }> {
  try {
    const a = await acceso(true);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    const financistaId = String(formData.get("financista_id") ?? "");
    const ordenes = leerOrdenes(formData.get("ordenes"));
    const inversion = Number(String(formData.get("inversion") ?? "").replace(",", "."));
    const pct = Number(String(formData.get("porcentaje") ?? "").replace(",", ".").replace("%", ""));
    const fecha = String(formData.get("fecha") ?? "");
    const vence = String(formData.get("vence") ?? "") || null;
    const paisFin = String(formData.get("pais_financiado") ?? "");
    const paisPaga = String(formData.get("pais_paga") ?? "") || null;
    if (!UUID.test(financistaId)) return { error: "Elige el financista." };
    if (!ordenes.length) return { error: "Escribe al menos una orden de compra (Ej: ECOM03-0016)." };
    if (!Number.isFinite(inversion) || inversion <= 0 || inversion > 10_000_000) return { error: "La inversión debe ser mayor a cero." };
    if (!Number.isFinite(pct) || pct < 0 || pct > 500) return { error: "El porcentaje va de 0 a 500." };
    if (!FECHA.test(fecha)) return { error: "Falta la fecha del pago al proveedor." };
    if (vence !== null && (!FECHA.test(vence) || vence < fecha)) return { error: "La fecha de devolución no puede ser antes de la del pago." };
    if (paisPaga !== null && !PAIS.test(paisPaga)) return { error: "País que paga inválido." };
    const supabase = createServiceClient();
    const ctx = await contextoGrupo(supabase);
    if ("error" in ctx) return ctx;
    const financista = ctx.financistas.find((f) => f.id === financistaId);
    if (!financista) return { error: "Elige el financista." };
    const pais = PAIS.test(paisFin) ? paisFin : paisDeOrdenes(ordenes, ctx.prefijos);
    if (!pais) return { error: "Elige el país del financiamiento." };
    const deudor = await asegurarEmpresaPais(supabase, ctx, pais);
    if (typeof deudor !== "string") return deudor;
    const clave = `fin:${randomUUID()}`;
    const costo = Math.round(inversion * pct) / 100;
    const nombre = ordenes.join(", ");
    const base = { financiamiento: clave, acreedor_id: financistaId, deudor_id: deudor, fecha, vence, ordenes, pais_financiado: pais, pais_paga: paisPaga ?? "PA", segmento: "financiamientos", origen: "manual", creado_por: a.usuario.id };
    const filas = [{ ...base, origen_clave: `${clave}:1`, tipo: "prestamo", monto: Math.round(inversion * 100) / 100, concepto: `Financiamiento ${financista.nombre} · ${nombre}`.slice(0, 300) }];
    if (costo > 0) filas.push({ ...base, origen_clave: `${clave}:2`, tipo: "costo", monto: costo, concepto: `Costo del financiamiento (${pct} %) · ${nombre}`.slice(0, 300) });
    const { error } = await supabase.from("fin_grupo_movimientos").insert(filas);
    if (error) return { error: /financiamiento|pais_/.test(error.message) ? SIN_MIGRACION_0996 : error.message };
    await registrarAuditoria({ accion: "crear_financiamiento", entidad: "fin_grupo_movimientos", detalle: `${financista.nombre} · ${nombre} · ${usd(inversion)} al ${pct} % · ${ctx.nombres.get(pais) ?? pais}${paisPaga && paisPaga !== pais ? ` · paga ${ctx.nombres.get(paisPaga) ?? paisPaga}` : ""}` });
    revalidar();
    return {};
  } catch (e) {
    return atrapar(e, "No se pudo crear el financiamiento.");
  }
}
