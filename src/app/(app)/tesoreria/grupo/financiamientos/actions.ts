"use server";

// Acciones de Tesorería › Préstamos del grupo › Financiamientos (migración 0996): importar el export de ClickUp y los
// estados de cuenta entre países, registrar pagos con el país que pagó, cambiar los países de un financiamiento y crear uno
// nuevo. Toda acción pide Tesorería (escritura para cambiar) y ver toda la empresa. Devuelven el error como valor.

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { registrarAuditoria } from "@/lib/auditoria";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { hoyPanama } from "@/lib/af4/fecha";
import { createServiceClient } from "@/lib/supabase/server";
import { leerEstadoCuenta, leerFinanciamientosClickup, paisDeOrdenes, venceSugerido } from "@/lib/finanzas/financiamientos";
import { BUCKET_COMPROBANTES, revisarArchivoSubido } from "@/lib/finanzas/comprobantes-servidor";
import { sincronizarCostosCompras } from "@/lib/finanzas/sincronizar-costos-compras";
import { nombreArchivoSeguro } from "@/lib/seguridad/ruta-almacen";
import { leerOrdenes } from "@/lib/finanzas/prestamos-grupo";
import {
  asegurarEmpresaPais,
  cambiarPaises,
  contextoGrupo,
  importarClickup,
  importarEstadoCuenta,
  quitarPagoLote,
  registrarPagoLote,
  SIN_MIGRACION_0996,
  type ResumenClickup,
  type ResumenEstado,
} from "@/lib/finanzas/financiamientos-servidor";
import { editarPagoProveedor, quitarDePagoProveedor, registrarPagoProveedor } from "@/lib/finanzas/pago-proveedor-servidor";

const MODULO = "tesoreria";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const PAIS = /^[A-Z]{2}$/;
const CLAVE = /^[A-Za-z0-9:_\-]{3,80}$/;
const usd = (v: number) => `US$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Lo que cambia en los financiamientos cambia el costo del producto: la hoja de Costos de producto se pone al día sola. */
function revalidar() {
  after(() => sincronizarCostosCompras(createServiceClient(), hoyPanama()).catch(() => undefined));
  revalidatePath("/tesoreria/grupo/entre-paises");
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
// ---------------------------------------------------------------------------------------------
// Pago por lote: un comprobante paga varias órdenes (migración 1002)
// ---------------------------------------------------------------------------------------------
const CARPETA_PAGOS = "financiamientos/pagos/";
const rutaDePago = (ruta: unknown): ruta is string =>
  typeof ruta === "string" && ruta.startsWith(CARPETA_PAGOS) && !ruta.includes("..") && ruta.length <= 300 && /^[A-Za-z0-9._/-]+$/.test(ruta);

/** Permiso para subir el comprobante de un pago (directo al bucket: las acciones no admiten archivos grandes). */
export async function prepararSubidaComprobantePago(nombre: unknown): Promise<{ ruta: string; token: string } | { error: string }> {
  try {
    const a = await acceso(true);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    const ruta = `${CARPETA_PAGOS}${randomUUID()}-${nombreArchivoSeguro(String(nombre ?? ""), "comprobante")}`;
    const { data, error } = await createServiceClient().storage.from(BUCKET_COMPROBANTES).createSignedUploadUrl(ruta);
    if (error || !data) return { error: "No se pudo preparar la subida. ¿Está creado el bucket de comprobantes (migración 0925)?" };
    return { ruta, token: data.token };
  } catch (e) {
    return atrapar(e, "No se pudo preparar la subida.");
  }
}

/** Borra un comprobante subido que no se usó (solo de la carpeta de pagos y si ningún pago lo tiene). */
export async function descartarComprobantePago(ruta: unknown): Promise<void> {
  try {
    const a = await acceso(true);
    if (!a.usuario || !rutaDePago(ruta)) return;
    const supabase = createServiceClient();
    const { data, error } = await supabase.from("fin_financiamiento_pagos").select("id").eq("comprobante_ruta", ruta).maybeSingle();
    if (error || data) return;
    await supabase.storage.from(BUCKET_COMPROBANTES).remove([ruta]);
  } catch {
    // nada
  }
}

export interface DatosPagoLote {
  fecha: string;
  paisPaga: string;
  nota: string;
  comprobante: { ruta: string; nombre: string } | null;
  lineas: { clave: string; monto: number | string }[];
}

/** Registra un pago al financista que cubre varias órdenes, con su comprobante y comentario. Pasa esas órdenes a «Pagado». */
export async function registrarPagoFinanciamientos(d: DatosPagoLote): Promise<{ error?: string; codigo?: string; ordenes?: number }> {
  let ruta: string | null = null;
  try {
    const a = await acceso(true);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    if (!d || typeof d !== "object") return { error: "Faltan los datos del pago." };
    if (typeof d.fecha !== "string" || !FECHA.test(d.fecha)) return { error: "Elige la fecha del pago." };
    if (d.fecha > hoyPanama()) return { error: "La fecha del pago no puede ser futura." };
    if (typeof d.paisPaga !== "string" || !PAIS.test(d.paisPaga)) return { error: "Elige el país que pagó." };
    const nota = typeof d.nota === "string" ? d.nota.trim().slice(0, 1000) || null : null;
    if (!Array.isArray(d.lineas) || !d.lineas.length || d.lineas.length > 300) return { error: "Marca de 1 a 300 órdenes." };
    const lineas: { clave: string; monto: number }[] = [];
    for (const l of d.lineas) {
      if (!l || typeof l.clave !== "string" || !CLAVE.test(l.clave)) return { error: "Una de las órdenes no es válida." };
      const m = typeof l.monto === "number" ? l.monto : Number(String(l.monto ?? "").replace(",", "."));
      if (!Number.isFinite(m) || m <= 0 || m > 10_000_000) return { error: "Cada orden necesita un monto mayor a cero." };
      lineas.push({ clave: l.clave, monto: m });
    }
    let comprobante: { ruta: string; nombre: string; tipo: string } | null = null;
    if (d.comprobante) {
      if (!rutaDePago(d.comprobante.ruta)) return { error: "El comprobante no es válido." };
      ruta = d.comprobante.ruta;
      const rev = await revisarArchivoSubido(ruta);
      if ("error" in rev) {
        ruta = null;
        return rev;
      }
      comprobante = { ruta, nombre: String(d.comprobante.nombre ?? "").trim().slice(0, 120) || "comprobante", tipo: rev.tipo };
    }
    const supabase = createServiceClient();
    const ctx = await contextoGrupo(supabase);
    if ("error" in ctx) return ctx;
    const r = await registrarPagoLote(supabase, ctx, { fecha: d.fecha, paisPaga: d.paisPaga, nota, comprobante, lineas, usuarioId: a.usuario.id, hoy: hoyPanama() });
    if ("error" in r) return r;
    ruta = null;
    await registrarAuditoria({
      accion: "pago_financiamiento",
      entidad: "fin_financiamiento_pagos",
      entidadId: r.id,
      detalle: `${r.codigo} · ${usd(r.total)} el ${d.fecha} · pagó ${ctx.nombres.get(d.paisPaga) ?? d.paisPaga} · ${r.ordenes.length} órdenes: ${r.ordenes.join(", ")}`.slice(0, 1000),
    });
    revalidar();
    return { codigo: r.codigo, ordenes: r.ordenes.length };
  } catch (e) {
    return atrapar(e, "No se pudo registrar el pago.");
  } finally {
    // Un comprobante subido que no quedó en ningún pago se borra.
    if (ruta) await descartarComprobantePago(ruta);
  }
}

/** Quita un pago por lote entero: sus órdenes vuelven a «Pendiente de pago» y se quitan las cuentas entre países que dejó. */
export async function quitarPagoFinanciamientos(id: unknown): Promise<{ error?: string }> {
  try {
    const a = await acceso(true);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    if (typeof id !== "string" || !UUID.test(id)) return { error: "Pago inválido." };
    const supabase = createServiceClient();
    const r = await quitarPagoLote(supabase, id);
    if ("error" in r) return r;
    if (r.ruta && rutaDePago(r.ruta)) await supabase.storage.from(BUCKET_COMPROBANTES).remove([r.ruta]);
    await registrarAuditoria({ accion: "eliminar_pago_financiamiento", entidad: "fin_financiamiento_pagos", entidadId: id, detalle: `${r.codigo} · ${usd(r.monto)}` });
    revalidar();
    return {};
  } catch (e) {
    return atrapar(e, "No se pudo quitar el pago.");
  }
}

/** Enlace firmado de una hora al comprobante de un pago (es una lectura: basta poder abrir Tesorería). */
export async function verComprobantePago(id: unknown): Promise<{ error?: string; url?: string }> {
  try {
    const a = await acceso(false);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    if (typeof id !== "string" || !UUID.test(id)) return { error: "Pago inválido." };
    const supabase = createServiceClient();
    const { data, error } = await supabase.from("fin_financiamiento_pagos").select("comprobante_ruta").eq("id", id).maybeSingle();
    if (error || !data?.comprobante_ruta || !rutaDePago(data.comprobante_ruta)) return { error: "Este pago no tiene comprobante." };
    const { data: f, error: e2 } = await supabase.storage.from(BUCKET_COMPROBANTES).createSignedUrl(data.comprobante_ruta, 3600);
    if (e2 || !f) return { error: "No se pudo abrir el comprobante." };
    return { url: f.signedUrl };
  } catch (e) {
    return atrapar(e, "No se pudo abrir el comprobante.");
  }
}

/** Cambia el país del financiamiento (quién pagó lo dicen sus pagos). */
export async function cambiarPaisFinanciamiento(clave: unknown, paisFinanciado: unknown): Promise<{ error?: string }> {
  try {
    const a = await acceso(true);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    if (typeof clave !== "string" || !CLAVE.test(clave)) return { error: "Financiamiento inválido." };
    if (typeof paisFinanciado !== "string" || !PAIS.test(paisFinanciado)) return { error: "Elige el país del financiamiento." };
    const supabase = createServiceClient();
    const ctx = await contextoGrupo(supabase);
    if ("error" in ctx) return ctx;
    const r = await cambiarPaises(supabase, ctx, clave, paisFinanciado, undefined);
    if ("error" in r) return r;
    const n = (p: string | null) => (p ? (ctx.nombres.get(p) ?? p) : "—");
    await registrarAuditoria({
      accion: "paises_financiamiento",
      entidad: "fin_grupo_movimientos",
      detalle: clave,
      antes: { "País del financiamiento": n(r.antes.financiado) },
      despues: { "País del financiamiento": n(paisFinanciado) },
    });
    revalidar();
    return {};
  } catch (e) {
    return atrapar(e, "No se pudo cambiar.");
  }
}

/** Los datos que se cambian de varios financiamientos a la vez desde la barra de lo marcado (11 dic 2026, pedido de Hernán). */
export type CampoLoteFinanciamiento = "pais" | "paga" | "fecha" | "vence" | "porcentaje";
const ETIQUETA_CAMPO_LOTE: Record<CampoLoteFinanciamiento, string> = {
  pais: "País del financiamiento",
  paga: "País que paga",
  fecha: "Pago al proveedor",
  vence: "Devolver el",
  porcentaje: "%",
};

/**
 * Cambia un mismo dato en varios financiamientos a la vez (la barra de lo marcado). Va uno por uno con las reglas de la ficha; los que no se pueden (vienen del libro, la
 * fecha de devolución quedaría antes del pago, «País que paga» de uno que ya tiene pagos —ese lo dice cada pago—) se saltan y se dicen. Devuelve cuántos cambió.
 * - pais: el país del financiamiento (rehace los préstamos entre países de sus pagos).
 * - paga: quién va a pagar (vacío = por confirmar). Solo en los que todavía no tienen pagos.
 * - fecha / vence: la fecha del pago al proveedor y la de devolución, en el capital y el costo.
 * - porcentaje: el costo pasa a ser inversión × % (0 lo quita); el costo del producto se pone al día solo.
 */
export async function editarFinanciamientosLote(claves: unknown, campo: unknown, valor: unknown): Promise<{ error?: string; cambiados?: number; saltados?: string[] }> {
  try {
    const a = await acceso(true);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    if (!Array.isArray(claves) || claves.length === 0) return { error: "Marca al menos un financiamiento." };
    if (claves.length > 500) return { error: "Son demasiados a la vez (máximo 500)." };
    if (claves.some((c) => typeof c !== "string" || !CLAVE.test(c))) return { error: "Financiamiento inválido." };
    if (typeof campo !== "string" || !(campo in ETIQUETA_CAMPO_LOTE)) return { error: "Elige qué cambiar." };
    const c = campo as CampoLoteFinanciamiento;
    const texto = typeof valor === "string" ? valor.trim() : "";
    let pct = 0;
    if (c === "pais" && !PAIS.test(texto)) return { error: "Elige el país del financiamiento." };
    if (c === "paga" && texto && !PAIS.test(texto)) return { error: "Elige el país que paga." };
    if ((c === "fecha" || c === "vence") && !FECHA.test(texto)) return { error: "Elige la fecha." };
    if (c === "porcentaje") {
      pct = Number(texto.replace(",", ".").replace("%", ""));
      if (!texto || !Number.isFinite(pct) || pct < 0 || pct > 500) return { error: "El porcentaje va de 0 a 500." };
    }
    const supabase = createServiceClient();
    const ctx = await contextoGrupo(supabase);
    if ("error" in ctx) return ctx;
    if ((c === "pais" || (c === "paga" && texto)) && typeof (await asegurarEmpresaPais(supabase, ctx, texto)) !== "string") return { error: "Ese país no está en el grupo." };
    const financistas = new Set(ctx.financistas.map((f) => f.id));
    const n = (p: string | null) => (p ? (ctx.nombres.get(p) ?? p) : "por confirmar");
    const cambiados: string[] = [];
    const saltados: string[] = [];

    for (const clave of [...new Set(claves as string[])]) {
      const { data, error } = await supabase
        .from("fin_grupo_movimientos")
        .select("id, acreedor_id, deudor_id, tipo, monto, concepto, ordenes, pais_financiado, pais_paga, vinculo_de, origen, origen_clave, fecha, vence")
        .eq("financiamiento", clave);
      if (error) return { error: SIN_MIGRACION_0996 };
      const propias = ((data ?? []) as Record<string, unknown>[]).filter((f) => !f.vinculo_de && financistas.has(String(f.acreedor_id)));
      const capital = propias.find((f) => f.tipo === "prestamo");
      const nombre = String(capital?.concepto ?? clave).replace(/^Financiamiento [^·]*·\s*/, "");
      const saltar = (motivo: string) => saltados.push(`${nombre}: ${motivo}`);
      if (!capital) {
        saltar("ya no existe");
        continue;
      }
      if (propias.some((f) => f.origen === "libro")) {
        saltar("viene del libro (se cambia desde la ficha del gasto)");
        continue;
      }
      const deCapital = propias.filter((f) => f.tipo === "prestamo" || f.tipo === "costo").map((f) => String(f.id));

      if (c === "pais") {
        const r = await cambiarPaises(supabase, ctx, clave, texto, undefined);
        if ("error" in r) saltar(r.error);
        else if (r.antes.financiado !== texto) cambiados.push(`${nombre} (${n(r.antes.financiado)} → ${n(texto)})`);
        continue;
      }
      if (c === "paga") {
        if (propias.some((f) => f.tipo === "abono")) {
          saltar("ya tiene pagos: el país lo dice cada pago");
          continue;
        }
        const antes = (capital.pais_paga as string | null) ?? null;
        if (antes === (texto || null)) continue;
        const { error: e } = await supabase.from("fin_grupo_movimientos").update({ pais_paga: texto || null }).in("id", deCapital);
        if (e) saltar(e.message);
        else cambiados.push(`${nombre} (${n(antes)} → ${n(texto || null)})`);
        continue;
      }
      if (c === "fecha" || c === "vence") {
        const fecha = c === "fecha" ? texto : String(capital.fecha);
        const vence = c === "vence" ? texto : ((capital.vence as string | null) ?? null);
        if (vence && vence < fecha) {
          saltar(c === "fecha" ? "la devolución quedaría antes del pago al proveedor" : "sería antes del pago al proveedor");
          continue;
        }
        const antes = c === "fecha" ? String(capital.fecha) : ((capital.vence as string | null) ?? "—");
        if (antes === texto) continue;
        const { error: e } = await supabase.from("fin_grupo_movimientos").update(c === "fecha" ? { fecha: texto } : { vence: texto }).in("id", deCapital);
        if (e) saltar(e.message);
        else cambiados.push(`${nombre} (${antes} → ${texto})`);
        continue;
      }
      // porcentaje
      const inversion = Number(capital.monto);
      const costo = Math.round(inversion * pct) / 100;
      const filaCosto = propias.find((f) => f.tipo === "costo");
      const antes = filaCosto && inversion > 0 ? `${Math.round((Number(filaCosto.monto) / inversion) * 10000) / 100} %` : "0 %";
      if (filaCosto && Math.abs(Number(filaCosto.monto) - costo) < 0.005) continue;
      if (!filaCosto && costo <= 0) continue;
      const concepto = `Costo del financiamiento (${pct} %) · ${nombre}`.slice(0, 300);
      const r = filaCosto
        ? costo > 0
          ? await supabase.from("fin_grupo_movimientos").update({ monto: costo, concepto }).eq("id", String(filaCosto.id))
          : await supabase.from("fin_grupo_movimientos").delete().eq("id", String(filaCosto.id))
        : await supabase.from("fin_grupo_movimientos").insert({
            financiamiento: clave,
            origen_clave: `${clave}:costo`,
            acreedor_id: capital.acreedor_id,
            deudor_id: capital.deudor_id,
            tipo: "costo",
            fecha: capital.fecha,
            vence: capital.vence,
            monto: costo,
            concepto,
            ordenes: capital.ordenes ?? [],
            pais_financiado: capital.pais_financiado,
            pais_paga: capital.pais_paga,
            segmento: "financiamientos",
            origen: "manual",
            creado_por: a.usuario.id,
          });
      if (r.error) saltar(r.error.message);
      else cambiados.push(`${nombre} (${antes} → ${pct} %)`);
    }

    if (cambiados.length) {
      await registrarAuditoria({
        accion: "financiamientos_lote",
        entidad: "fin_grupo_movimientos",
        detalle: `${ETIQUETA_CAMPO_LOTE[c]} en ${cambiados.length}: ${cambiados.join(", ")}`.slice(0, 2000),
      });
    }
    revalidar();
    return { cambiados: cambiados.length, saltados };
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
    const conPago = await supabase.from("fin_grupo_movimientos").select("tipo, monto, concepto, origen, financiamiento, pago_id").eq("id", id).maybeSingle();
    const { data: m, error } = conPago.error ? await supabase.from("fin_grupo_movimientos").select("tipo, monto, concepto, origen, financiamiento").eq("id", id).maybeSingle() : conPago;
    if (error) return { error: SIN_MIGRACION_0996 };
    if (!m || m.tipo !== "abono" || !m.financiamiento) return { error: "El pago ya no existe." };
    if ((m as { pago_id?: string | null }).pago_id) return { error: "Este pago cubre varias órdenes: quítalo entero desde su código de pago." };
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
  let rutaCreada: string | null = null;
  try {
    const a = await acceso(true);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    const financistaId = String(formData.get("financista_id") ?? "");
    const ordenes = leerOrdenes(formData.get("ordenes"));
    const inversion = Number(String(formData.get("inversion") ?? "").replace(",", "."));
    const pct = Number(String(formData.get("porcentaje") ?? "").replace(",", ".").replace("%", ""));
    const fecha = String(formData.get("fecha") ?? "");
    const venceEscrito = String(formData.get("vence") ?? "") || null;
    const paisFin = String(formData.get("pais_financiado") ?? "");
    if (!UUID.test(financistaId)) return { error: "Elige el financista." };
    if (!ordenes.length) return { error: "Escribe al menos una orden de compra (Ej: ECOM03-0016)." };
    if (!Number.isFinite(inversion) || inversion <= 0 || inversion > 10_000_000) return { error: "La inversión debe ser mayor a cero." };
    if (!Number.isFinite(pct) || pct < 0 || pct > 500) return { error: "El porcentaje va de 0 a 500." };
    if (!FECHA.test(fecha)) return { error: "Falta la fecha del pago al proveedor." };
    // Sin fecha de devolución: la del pago al proveedor + 70 días.
    const vence = venceEscrito ?? venceSugerido(fecha);
    if (vence !== null && (!FECHA.test(vence) || vence < fecha)) return { error: "La fecha de devolución no puede ser antes de la del pago." };
    // Pago al proveedor (1064): «» sin comprobante por ahora, «nuevo» con su comprobante, o el id de un pago al proveedor que ya existe.
    const modoProv = String(formData.get("proveedor_modo") ?? "");
    if (modoProv && modoProv !== "nuevo" && !UUID.test(modoProv)) return { error: "El pago al proveedor elegido no es válido." };
    let otrasProv: { clave: string; monto: string | number }[] = [];
    try {
      const v = JSON.parse(String(formData.get("proveedor_otras") || "[]"));
      if (Array.isArray(v)) otrasProv = v.slice(0, 299);
    } catch {
      return { error: "Las otras órdenes del pago al proveedor no se pudieron leer." };
    }
    const rutaProv = String(formData.get("comprobante_ruta") ?? "");
    const compProv = modoProv === "nuevo" && rutaProv ? await comprobanteProveedor({ ruta: rutaProv, nombre: formData.get("comprobante_nombre") }) : null;
    if (compProv && "error" in compProv) return compProv;
    rutaCreada = compProv?.ruta ?? null;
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
    const base = { financiamiento: clave, acreedor_id: financistaId, deudor_id: deudor, fecha, vence, ordenes, pais_financiado: pais, pais_paga: null, segmento: "financiamientos", origen: "manual", creado_por: a.usuario.id };
    const filas = [{ ...base, origen_clave: `${clave}:1`, tipo: "prestamo", monto: Math.round(inversion * 100) / 100, concepto: `Financiamiento ${financista.nombre} · ${nombre}`.slice(0, 300) }];
    if (costo > 0) filas.push({ ...base, origen_clave: `${clave}:2`, tipo: "costo", monto: costo, concepto: `Costo del financiamiento (${pct} %) · ${nombre}`.slice(0, 300) });
    const { error } = await supabase.from("fin_grupo_movimientos").insert(filas);
    if (error) return { error: /financiamiento|pais_/.test(error.message) ? SIN_MIGRACION_0996 : error.message };
    let prov = "";
    if (modoProv) {
      const nota = String(formData.get("proveedor_nota") ?? "").trim().slice(0, 1000) || null;
      const r = await registrarPagoProveedor(supabase, {
        pagoId: modoProv === "nuevo" ? null : modoProv,
        fecha: modoProv === "nuevo" ? fecha : null,
        nota,
        comprobante: compProv,
        lineas: [{ clave, monto: Math.round(inversion * 100) / 100 }, ...otrasProv],
        usuarioId: a.usuario.id,
      });
      if ("error" in r) {
        // Sin su pago al proveedor no se guarda a medias: se quita el financiamiento recién creado.
        await supabase.from("fin_grupo_movimientos").delete().eq("financiamiento", clave);
        return { error: `No se guardó: ${r.error}` };
      }
      rutaCreada = null;
      prov = ` · pago al proveedor ${r.codigo} (${r.claves.length} ${r.claves.length === 1 ? "orden" : "órdenes"}, ${usd(r.total)})`;
    }
    await registrarAuditoria({ accion: "crear_financiamiento", entidad: "fin_grupo_movimientos", detalle: `${financista.nombre} · ${nombre} · ${usd(inversion)} al ${pct} % · ${ctx.nombres.get(pais) ?? pais} · devolver el ${vence ?? "—"} · paga por confirmar${prov}` });
    revalidar();
    return {};
  } catch (e) {
    return atrapar(e, "No se pudo crear el financiamiento.");
  } finally {
    if (rutaCreada) await descartarComprobanteProveedor(rutaCreada);
  }
}

// ---------------------------------------------------------------------------------------------
// Pago al proveedor (inicial): el comprobante de cuando el financista le pagó al proveedor y las órdenes que cubrió esa misma
// transferencia (migración 1064, pedido de Francis el 21 dic 2026). Aparte de los pagos al financista: no cambia el estado.
// ---------------------------------------------------------------------------------------------
const CARPETA_PROVEEDOR = "financiamientos/proveedor/";
const rutaDeProveedor = (ruta: unknown): ruta is string =>
  typeof ruta === "string" && ruta.startsWith(CARPETA_PROVEEDOR) && !ruta.includes("..") && ruta.length <= 300 && /^[A-Za-z0-9._/-]+$/.test(ruta);

/** Permiso para subir el comprobante del pago al proveedor (directo al bucket). */
export async function prepararSubidaComprobanteProveedor(nombre: unknown): Promise<{ ruta: string; token: string } | { error: string }> {
  try {
    const a = await acceso(true);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    const ruta = `${CARPETA_PROVEEDOR}${randomUUID()}-${nombreArchivoSeguro(String(nombre ?? ""), "comprobante")}`;
    const { data, error } = await createServiceClient().storage.from(BUCKET_COMPROBANTES).createSignedUploadUrl(ruta);
    if (error || !data) return { error: "No se pudo preparar la subida. ¿Está creado el bucket de comprobantes (migración 0925)?" };
    return { ruta, token: data.token };
  } catch (e) {
    return atrapar(e, "No se pudo preparar la subida.");
  }
}

/** Borra un comprobante subido que no quedó en ningún pago al proveedor. */
export async function descartarComprobanteProveedor(ruta: unknown): Promise<void> {
  try {
    const a = await acceso(true);
    if (!a.usuario || !rutaDeProveedor(ruta)) return;
    const supabase = createServiceClient();
    const { data, error } = await supabase.from("fin_financiamiento_desembolsos").select("id").eq("comprobante_ruta", ruta).maybeSingle();
    if (error || data) return;
    await supabase.storage.from(BUCKET_COMPROBANTES).remove([ruta]);
  } catch {
    // nada
  }
}

/** Revisa un comprobante recién subido a la carpeta del proveedor: tipo real (imagen o PDF) y tamaño. */
async function comprobanteProveedor(c: unknown): Promise<{ ruta: string; nombre: string; tipo: string } | null | { error: string }> {
  if (!c) return null;
  const { ruta, nombre } = c as { ruta?: unknown; nombre?: unknown };
  if (!rutaDeProveedor(ruta)) return { error: "El comprobante no es válido." };
  const rev = await revisarArchivoSubido(ruta);
  if ("error" in rev) return rev;
  return { ruta, nombre: String(nombre ?? "").trim().slice(0, 120) || "comprobante", tipo: rev.tipo };
}

export interface DatosPagoProveedor {
  /** Sumar a un pago al proveedor que ya existe; sin él, se crea uno nuevo. */
  pagoId?: string | null;
  fecha?: string | null;
  nota?: string | null;
  comprobante?: { ruta: string; nombre: string } | null;
  lineas: { clave: string; monto: number | string }[];
}

/** Registra el pago al proveedor (comprobante y órdenes pagadas juntas) o suma órdenes a uno que ya existe. No cambia el estado. */
export async function registrarPagoProveedorFinanciamientos(d: DatosPagoProveedor): Promise<{ error?: string; codigo?: string; ordenes?: number }> {
  let ruta: string | null = null;
  try {
    const a = await acceso(true);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    if (!d || typeof d !== "object" || !Array.isArray(d.lineas)) return { error: "Faltan las órdenes del pago." };
    const pagoId = d.pagoId ? String(d.pagoId) : null;
    if (pagoId && !UUID.test(pagoId)) return { error: "Pago al proveedor inválido." };
    const fecha = pagoId ? null : typeof d.fecha === "string" && FECHA.test(d.fecha) ? d.fecha : null;
    if (!pagoId && !fecha) return { error: "Elige la fecha del pago al proveedor." };
    if (fecha && fecha > hoyPanama()) return { error: "La fecha del pago al proveedor no puede ser futura." };
    const comp = pagoId ? null : await comprobanteProveedor(d.comprobante);
    if (comp && "error" in comp) return comp;
    ruta = comp?.ruta ?? null;
    const nota = typeof d.nota === "string" ? d.nota.trim().slice(0, 1000) || null : null;
    const supabase = createServiceClient();
    const r = await registrarPagoProveedor(supabase, { pagoId, fecha, nota, comprobante: comp, lineas: d.lineas, usuarioId: a.usuario.id });
    if ("error" in r) return r;
    ruta = null;
    await registrarAuditoria({
      accion: "pago_proveedor_financiamiento",
      entidad: "fin_financiamiento_desembolsos",
      entidadId: r.id,
      detalle: `${r.codigo} · ${pagoId ? "se sumaron" : "nuevo con"} ${r.claves.length} ${r.claves.length === 1 ? "orden" : "órdenes"} · total ${usd(r.total)}${comp ? " · con comprobante" : ""}`,
    });
    revalidatePath("/tesoreria/grupo/financiamientos");
    return { codigo: r.codigo, ordenes: r.claves.length };
  } catch (e) {
    return atrapar(e, "No se pudo guardar el pago al proveedor.");
  } finally {
    if (ruta) await descartarComprobanteProveedor(ruta);
  }
}

export interface DatosEditarPagoProveedor {
  pagoId: string;
  fecha: string;
  nota?: string | null;
  /** Solo si se cambia el comprobante. */
  comprobante?: { ruta: string; nombre: string } | null;
  lineas: { clave: string; monto: number | string }[];
}

/** Edita el pago inicial al proveedor: fecha, comentario, comprobante y las órdenes pagadas juntas. No cambia el estado. */
export async function editarPagoProveedorFinanciamientos(d: DatosEditarPagoProveedor): Promise<{ error?: string; codigo?: string }> {
  let ruta: string | null = null;
  try {
    const a = await acceso(true);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    if (!d || typeof d !== "object" || !Array.isArray(d.lineas)) return { error: "Faltan las órdenes del pago." };
    if (typeof d.pagoId !== "string" || !UUID.test(d.pagoId)) return { error: "Pago al proveedor inválido." };
    if (typeof d.fecha !== "string" || !FECHA.test(d.fecha)) return { error: "Elige la fecha del pago al proveedor." };
    if (d.fecha > hoyPanama()) return { error: "La fecha del pago al proveedor no puede ser futura." };
    const comp = await comprobanteProveedor(d.comprobante);
    if (comp && "error" in comp) return comp;
    ruta = comp?.ruta ?? null;
    const nota = typeof d.nota === "string" ? d.nota.trim().slice(0, 1000) || null : null;
    const supabase = createServiceClient();
    const r = await editarPagoProveedor(supabase, { pagoId: d.pagoId, fecha: d.fecha, nota, comprobante: comp, lineas: d.lineas });
    if ("error" in r) return r;
    ruta = null;
    if (r.rutaVieja && rutaDeProveedor(r.rutaVieja)) await supabase.storage.from(BUCKET_COMPROBANTES).remove([r.rutaVieja]);
    await registrarAuditoria({
      accion: "editar_pago_proveedor_financiamiento",
      entidad: "fin_financiamiento_desembolsos",
      entidadId: d.pagoId,
      detalle: `${r.codigo} · ${d.fecha} · ${r.claves.length} ${r.claves.length === 1 ? "orden" : "órdenes"} · total ${usd(r.total)}${comp ? " · comprobante cambiado" : ""}`,
    });
    revalidatePath("/tesoreria/grupo/financiamientos");
    return { codigo: r.codigo };
  } catch (e) {
    return atrapar(e, "No se pudo editar el pago al proveedor.");
  } finally {
    if (ruta) await descartarComprobanteProveedor(ruta);
  }
}

/** Saca un financiamiento de su pago al proveedor (si era la única orden, el pago y su comprobante se borran). */
export async function quitarPagoProveedorFinanciamiento(clave: unknown): Promise<{ error?: string }> {
  try {
    const a = await acceso(true);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    if (typeof clave !== "string" || !CLAVE.test(clave)) return { error: "Financiamiento inválido." };
    const supabase = createServiceClient();
    const r = await quitarDePagoProveedor(supabase, clave);
    if ("error" in r) return r;
    if (r.ruta && rutaDeProveedor(r.ruta)) await supabase.storage.from(BUCKET_COMPROBANTES).remove([r.ruta]);
    await registrarAuditoria({ accion: "quitar_pago_proveedor_financiamiento", entidad: "fin_financiamiento_desembolsos", detalle: `${clave} salió de ${r.codigo}${r.borrado ? " (era la única orden: se borró el pago)" : ""}` });
    revalidatePath("/tesoreria/grupo/financiamientos");
    return {};
  } catch (e) {
    return atrapar(e, "No se pudo quitar.");
  }
}

/** Enlace firmado de una hora al comprobante del pago al proveedor (lectura: basta poder abrir Tesorería). */
export async function verComprobanteProveedor(id: unknown): Promise<{ error?: string; url?: string }> {
  try {
    const a = await acceso(false);
    if (!a.usuario) return { error: a.error ?? "Sin acceso." };
    if (typeof id !== "string" || !UUID.test(id)) return { error: "Pago inválido." };
    const supabase = createServiceClient();
    const { data, error } = await supabase.from("fin_financiamiento_desembolsos").select("comprobante_ruta").eq("id", id).maybeSingle();
    if (error || !data?.comprobante_ruta || !rutaDeProveedor(data.comprobante_ruta)) return { error: "Este pago al proveedor no tiene comprobante." };
    const { data: f, error: e2 } = await supabase.storage.from(BUCKET_COMPROBANTES).createSignedUrl(data.comprobante_ruta, 3600);
    if (e2 || !f) return { error: "No se pudo abrir el comprobante." };
    return { url: f.signedUrl };
  } catch (e) {
    return atrapar(e, "No se pudo abrir el comprobante.");
  }
}
