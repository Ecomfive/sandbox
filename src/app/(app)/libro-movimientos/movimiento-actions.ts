"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { formatearEventoAuditoria } from "@/lib/auditoria-cambios";
import { requireModulo, requireModuloEscritura } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { TAMANO_LOTE, guardarLoteMovimientos, validarMovimiento } from "@/lib/finanzas/guardar-libro";
import { UNIDAD_SIN_ASIGNAR, claveCatalogo, type MovimientoExcel } from "@/lib/finanzas/libro-excel";
import {
  ORIGEN_MANUAL,
  ORIGEN_PEGADO,
  ORIGENES_ELIMINABLES,
  anuladoBorrable,
  MOTIVO_ANULADO_DE_SINCRONIZACION,
  cambiosMovimiento,
  leerDatosMovimiento,
  type DatosMovimiento,
  type VistaMovimiento,
} from "@/lib/finanzas/movimiento-manual";
import { hoyPanama } from "@/lib/af4/fecha";
import { validarRucDv } from "@/lib/finanzas/ruc-panama";
import { dinero } from "@/lib/af4/formato";
import { sinAccesoARegistros, sinAccesoAUnidades } from "@/lib/finanzas/acceso-tienda";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";

const MODULO = "libro-movimientos";
/** «SIN ASIGNAR» y su par de otra empresa («SIN ASIGNAR CR»). */
const esSinAsignar = (nombre: string) => nombre === UNIDAD_SIN_ASIGNAR || nombre.startsWith(`${UNIDAD_SIN_ASIGNAR} `);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const usd = (v: number) => dinero(v, "USD", { decimales: 2 });

function revalidar() {
  revalidatePath("/libro-movimientos", "layout");
  revalidatePath("/estado-resultados");
}

/** Los nombres de tienda, tipo y forma de pago de unos ids (y que existan: no se confía en lo que manda el navegador). */
async function nombres(d: Pick<DatosMovimiento, "unidad_id" | "tipo_id" | "cuenta_id">) {
  const supabase = createServiceClient();
  const [u, t, c] = await Promise.all([
    supabase.from("fin_unidades").select("nombre").eq("id", d.unidad_id).maybeSingle(),
    supabase.from("fin_tipos").select("nombre").eq("id", d.tipo_id).maybeSingle(),
    d.cuenta_id ? supabase.from("fin_cuentas").select("nombre").eq("id", d.cuenta_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  if (!u.data) return { error: "La tienda no existe." } as const;
  if (!t.data) return { error: "El tipo no existe." } as const;
  if (d.cuenta_id && !c.data) return { error: "La forma de pago no existe." } as const;
  return { tienda: u.data.nombre as string, tipo: t.data.nombre as string, cuenta: (c.data?.nombre as string | undefined) ?? "" };
}

const vista = (d: DatosMovimiento, n: { tienda: string; tipo: string; cuenta: string }): VistaMovimiento => ({
  mes: d.periodo,
  pago: d.fecha_pago ?? "",
  prestacion: d.fecha_servicio ?? "",
  tienda: n.tienda,
  tipo: n.tipo,
  descripcion: d.descripcion,
  monto: d.monto,
  cuenta: n.cuenta,
  eerr: d.en_eerr,
  flujo: d.en_flujo,
});

/** «Agregar»: un movimiento cargado a mano (origen «manual», sin huella: ninguna importación lo toca). */
export async function crearMovimiento(formData: FormData): Promise<{ error?: string }> {
  try {
    const usuario = await requireModuloEscritura(MODULO);
    const d = leerDatosMovimiento((k) => formData.get(k));
    if ("error" in d) return d;
    const acceso = await sinAccesoAUnidades([d.unidad_id]);
    if (acceso) return { error: acceso };
    const n = await nombres(d);
    if ("error" in n) return n;
    const { data, error } = await createServiceClient()
      .from("fin_movimientos")
      .insert({ ...d, fecha_registro: hoyPanama(), origen: ORIGEN_MANUAL, creado_por: usuario.id })
      .select("id")
      .single();
    if (error || !data) return { error: `No se pudo guardar: ${error?.message ?? "sin respuesta"}` };
    await registrarAuditoria({
      accion: "crear_movimiento_libro",
      entidad: "fin_movimientos",
      entidadId: data.id as string,
      detalle: `${d.descripcion} · ${n.tienda} · ${n.tipo} · ${usd(d.monto)} (${d.periodo.slice(0, 7)})`,
    });
    revalidar();
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar el movimiento." };
  }
}

/**
 * Guarda los cambios de la ficha. Queda «editado a mano» (reimportar el Excel ya no lo pisa) y la actividad anota cada
 * campo con su valor de antes y de después.
 */
export async function actualizarMovimiento(formData: FormData): Promise<{ error?: string }> {
  try {
    const usuario = await requireModuloEscritura(MODULO);
    const id = String(formData.get("id") ?? "");
    if (!UUID.test(id)) return { error: "Movimiento inválido." };
    const d = leerDatosMovimiento((k) => formData.get(k));
    if ("error" in d) return d;
    // N° de factura y RUC (con su DV validado, si es de Panamá): solo si vienen en el formulario.
    const extras: { factura_numero?: string | null; ruc_proveedor?: string | null } = {};
    if (formData.has("factura_numero")) extras.factura_numero = String(formData.get("factura_numero") ?? "").trim().slice(0, 80) || null;
    const supabase = createServiceClient();
    // La tienda de antes (en la base) y la nueva tienen que ser de las que la persona puede ver.
    const acceso = (await sinAccesoARegistros(supabase, "fin_movimientos", [id])) ?? (await sinAccesoAUnidades([d.unidad_id]));
    if (acceso) return { error: acceso };
    const base = "periodo, fecha_pago, fecha_servicio, descripcion, monto, en_eerr, en_flujo, tipo_texto, factura_numero, ruc_proveedor, itbms, fin_unidades(nombre), fin_tipos(nombre), fin_cuentas(nombre)";
    // Con la migración 0986 trae también la nota interna; sin ella, la nota no se guarda.
    const conNota = await supabase.from("fin_movimientos").select(`${base}, nota_interna`).eq("id", id).maybeSingle();
    const hayNota = !conNota.error;
    const { data: a } = hayNota ? conNota : await supabase.from("fin_movimientos").select(base).eq("id", id).maybeSingle();
    if (!a) return { error: "El movimiento ya no existe." };
    const fila = a as unknown as Record<string, unknown>;
    // ITBMS (mejora 9) y nota interna (mejora 10): solo si vienen en el formulario.
    const extra2: { itbms?: number | null; nota_interna?: string | null } = {};
    if (formData.has("itbms")) {
      const t = String(formData.get("itbms") ?? "").trim().replace(",", ".");
      const v = t ? Number(t) : null;
      if (v !== null && (!Number.isFinite(v) || v < 0 || v > d.monto)) return { error: "El ITBMS tiene que ser un monto entre 0 y el monto del movimiento." };
      const antesItbms = fila.itbms === null || fila.itbms === undefined ? null : Number(fila.itbms);
      if ((v === null ? null : Math.round(v * 100) / 100) !== antesItbms) extra2.itbms = v === null ? null : Math.round(v * 100) / 100;
    }
    if (hayNota && formData.has("nota_interna")) {
      const nota = String(formData.get("nota_interna") ?? "").trim().slice(0, 1000) || null;
      if (nota !== ((fila.nota_interna as string | null) ?? null)) extra2.nota_interna = nota;
    }
    // El RUC se valida solo si cambió: uno importado del Excel con otro formato no impide corregir lo demás.
    if (formData.has("ruc")) {
      const escrito = String(formData.get("ruc") ?? "").trim();
      if (escrito !== ((a.ruc_proveedor as string | null) ?? "").trim()) {
        const v = validarRucDv(escrito);
        if (v.error) return { error: `RUC: ${v.error}` };
        extras.ruc_proveedor = v.ruc ? `${v.ruc}${v.dv ? ` DV ${v.dv}` : ""}` : null;
      }
    }
    const n = await nombres(d);
    if ("error" in n) return n;
    const nombre = (v: unknown) => ((Array.isArray(v) ? v[0] : v) as { nombre?: string } | null)?.nombre ?? "";
    const antes: VistaMovimiento = {
      mes: String(a.periodo),
      pago: (a.fecha_pago as string | null) ?? "",
      prestacion: (a.fecha_servicio as string | null) ?? "",
      tienda: nombre(a.fin_unidades),
      tipo: nombre(a.fin_tipos) || ((a.tipo_texto as string | null) ?? ""),
      descripcion: a.descripcion as string,
      monto: Number(a.monto),
      cuenta: nombre(a.fin_cuentas),
      eerr: a.en_eerr === true,
      flujo: a.en_flujo === true,
    };
    const cambios = cambiosMovimiento(antes, vista(d, n));
    const factura = { antes: (a.factura_numero as string | null) ?? "", despues: extras.factura_numero ?? "" };
    const ruc = { antes: (a.ruc_proveedor as string | null) ?? "", despues: extras.ruc_proveedor ?? "" };
    if ("factura_numero" in extras && factura.antes !== factura.despues) {
      (cambios.antes as Record<string, unknown>)["N° de factura"] = factura.antes;
      (cambios.despues as Record<string, unknown>)["N° de factura"] = factura.despues;
    }
    if ("ruc_proveedor" in extras && ruc.antes !== ruc.despues) {
      (cambios.antes as Record<string, unknown>).RUC = ruc.antes;
      (cambios.despues as Record<string, unknown>).RUC = ruc.despues;
    }
    if ("itbms" in extra2) {
      (cambios.antes as Record<string, unknown>).ITBMS = fila.itbms === null || fila.itbms === undefined ? "" : usd(Number(fila.itbms));
      (cambios.despues as Record<string, unknown>).ITBMS = extra2.itbms === null || extra2.itbms === undefined ? "" : usd(extra2.itbms);
    }
    if ("nota_interna" in extra2) {
      (cambios.antes as Record<string, unknown>)["Nota interna"] = (fila.nota_interna as string | null) ?? "";
      (cambios.despues as Record<string, unknown>)["Nota interna"] = extra2.nota_interna ?? "";
    }
    if (!Object.keys(cambios.antes).length) return {};
    const ahora = new Date().toISOString();
    const { error } = await supabase
      .from("fin_movimientos")
      .update({ ...d, ...extras, ...extra2, editado_a_mano: true, editado_por: usuario.id, editado_en: ahora, actualizado_en: ahora })
      .eq("id", id);
    if (error) return { error: `No se pudo guardar: ${error.message}` };
    await registrarAuditoria({ accion: "editar_movimiento_libro", entidad: "fin_movimientos", entidadId: id, ...cambios });
    revalidar();
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar el movimiento." };
  }
}

/**
 * Quita la tienda, el tipo o los dos de un movimiento ya clasificado, para que vuelva a quedar pendiente (pedido de
 * María José, 14 dic 2026: con dudas o sin información no se podía volver a «SIN ASIGNAR» ni a «Elegir tipo»). La tienda
 * pasa a la unidad «SIN ASIGNAR» de su misma empresa; el tipo queda vacío. No se toca un mes cerrado ni un movimiento del
 * sistema que ya está conciliado con el banco.
 */
export async function quitarClasificacionMovimiento(id: string, que: { tienda?: boolean; tipo?: boolean }): Promise<{ error?: string; unidadId?: string }> {
  try {
    const usuario = await requireModuloEscritura(MODULO);
    if (!UUID.test(id)) return { error: "Movimiento inválido." };
    if (!que?.tienda && !que?.tipo) return {};
    const supabase = createServiceClient();
    const acceso = await sinAccesoARegistros(supabase, "fin_movimientos", [id]);
    if (acceso) return { error: acceso };
    const { data: m } = await supabase
      .from("fin_movimientos")
      .select("periodo, unidad_id, tipo_id, tipo_texto, anulado_en, fin_unidades(nombre, entidad_id), fin_tipos(nombre)")
      .eq("id", id)
      .maybeSingle();
    if (!m) return { error: "El movimiento ya no existe." };
    if (m.anulado_en) return { error: "El movimiento está anulado: restáuralo antes de cambiarlo." };
    const uno = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
    const unidad = uno(m.fin_unidades as { nombre: string; entidad_id: string | null } | { nombre: string; entidad_id: string | null }[] | null);
    const tipo = uno(m.fin_tipos as { nombre: string } | { nombre: string }[] | null);
    const { data: cierre } = await supabase.from("fin_cierres").select("id").eq("periodo", m.periodo as string).eq("estado", "cerrado").limit(1);
    if (cierre?.length) return { error: "El mes de este movimiento ya está cerrado." };
    const cambio: Record<string, unknown> = {};
    const antes: Record<string, string> = {};
    const despues: Record<string, string> = {};
    if (que.tienda && unidad && !esSinAsignar(unidad.nombre)) {
      const { data: candidatas } = await supabase.from("fin_unidades").select("id, nombre, entidad_id").like("nombre", `${UNIDAD_SIN_ASIGNAR}%`);
      const lista = (candidatas ?? []).filter((u) => esSinAsignar(u.nombre as string));
      const destino = lista.find((u) => (u.entidad_id ?? null) === (unidad.entidad_id ?? null)) ?? lista.find((u) => u.nombre === UNIDAD_SIN_ASIGNAR);
      if (!destino) return { error: `Falta la unidad «${UNIDAD_SIN_ASIGNAR}» en el libro.` };
      cambio.unidad_id = destino.id;
      antes.Tienda = unidad.nombre;
      despues.Tienda = destino.nombre as string;
    }
    if (que.tipo && m.tipo_id) {
      cambio.tipo_id = null;
      cambio.regla_id = null;
      antes.Tipo = tipo?.nombre ?? "";
      despues.Tipo = "Sin tipo";
    }
    if (!Object.keys(cambio).length) return {};
    const ahora = new Date().toISOString();
    const { error } = await supabase
      .from("fin_movimientos")
      .update({ ...cambio, editado_a_mano: true, editado_por: usuario.id, editado_en: ahora, actualizado_en: ahora })
      .eq("id", id);
    if (error) return { error: `No se pudo guardar: ${error.message}` };
    await registrarAuditoria({ accion: "editar_movimiento_libro", entidad: "fin_movimientos", entidadId: id, antes, despues, detalle: "Volvió a quedar pendiente de clasificar" });
    revalidar();
    return typeof cambio.unidad_id === "string" ? { unidadId: cambio.unidad_id } : {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar el movimiento." };
  }
}

/**
 * Por qué no se puede borrar un movimiento, o null. Se borra lo cargado en el portal (a mano, pegado, recurrente) y, desde
 * el 15 dic 2026 (pedido de María José), un movimiento ANULADO que cargó una persona (a mano o de un archivo; no los de una sincronización, que volverían activos). Nunca lo conciliado con el
 * banco, lo de un mes cerrado ni lo que tiene una deuda en Préstamos del grupo.
 */
async function motivoNoBorra(
  supabase: ReturnType<typeof createServiceClient>,
  m: { id: string; origen: string; anulado_en: string | null; periodo: string; fecha_pago: string | null },
): Promise<string | null> {
  if (!m.anulado_en && !ORIGENES_ELIMINABLES.includes(m.origen)) {
    return anuladoBorrable(m.origen)
      ? "Un movimiento importado no se elimina directo: anúlalo primero y después bórralo."
      : "Un movimiento creado por el sistema no se elimina: anúlalo y queda fuera del listado.";
  }
  if (m.anulado_en && !anuladoBorrable(m.origen)) return MOTIVO_ANULADO_DE_SINCRONIZACION;
  const { data: par } = await supabase.from("conc_pares").select("id").eq("movimiento_id", m.id).eq("estado", "confirmado").limit(1);
  if (par?.length) return "Está conciliado con el banco: reabre esa línea en Conciliación bancaria antes de borrarlo.";
  const { data: deuda } = await supabase.from("fin_grupo_movimientos").select("id").eq("movimiento_id", m.id).limit(1);
  if (deuda?.length) return "Tiene una deuda en Préstamos del grupo («Quién lo pagó»): quítala antes de borrarlo.";
  const meses = [String(m.periodo).slice(0, 7), m.fecha_pago ? String(m.fecha_pago).slice(0, 7) : null].filter((x): x is string => !!x).map((x) => `${x}-01`);
  const { data: cerrados } = await supabase.from("fin_cierres").select("periodo").in("periodo", meses).eq("estado", "cerrado").limit(1);
  if (cerrados?.length) return "Su mes está cerrado.";
  return null;
}

type FilaBorrar = { id: string; origen: string; anulado_en: string | null; periodo: string; fecha_pago: string | null; descripcion: string; monto: number | string };

async function leerParaBorrar(supabase: ReturnType<typeof createServiceClient>, ids: string[]): Promise<FilaBorrar[]> {
  const con = await supabase.from("fin_movimientos").select("id, origen, anulado_en, periodo, fecha_pago, descripcion, monto").in("id", ids);
  if (!con.error) return (con.data ?? []) as FilaBorrar[];
  // Sin la migración 0925 no hay anulados.
  const sin = await supabase.from("fin_movimientos").select("id, origen, periodo, fecha_pago, descripcion, monto").in("id", ids);
  return ((sin.data ?? []) as Omit<FilaBorrar, "anulado_en">[]).map((f) => ({ ...f, anulado_en: null }));
}

/**
 * Elimina un movimiento: uno cargado en el portal (a mano, pegado o recurrente) o uno anulado. Queda en Libro › Borrados
 * (migración 1001), desde donde se puede devolver.
 */
export async function eliminarMovimiento(id: string): Promise<{ error?: string }> {
  try {
    await requireModuloEscritura(MODULO);
    if (typeof id !== "string" || !UUID.test(id)) return { error: "Movimiento inválido." };
    const supabase = createServiceClient();
    const acceso = await sinAccesoARegistros(supabase, "fin_movimientos", [id]);
    if (acceso) return { error: acceso };
    const [m] = await leerParaBorrar(supabase, [id]);
    if (!m) return { error: "El movimiento ya no existe." };
    const motivo = await motivoNoBorra(supabase, m);
    if (motivo) return { error: motivo };
    const { error } = await supabase.from("fin_movimientos").delete().eq("id", id);
    if (error) return { error: error.message };
    await registrarAuditoria({
      accion: "eliminar_movimiento_libro",
      entidad: "fin_movimientos",
      entidadId: id,
      detalle: `${m.descripcion} · ${usd(Number(m.monto))} (${String(m.periodo).slice(0, 7)})${m.anulado_en ? " · estaba anulado" : ""}`,
    });
    revalidar();
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo eliminar." };
  }
}

/**
 * Borra de una vez varios movimientos ANULADOS (la barra de los seleccionados). Los que no se pueden borrar se cuentan
 * aparte con su motivo; los demás quedan en Libro › Borrados.
 */
export async function borrarAnulados(ids: unknown): Promise<{ error: string } | { borrados: number; omitidos: number; motivo: string | null }> {
  try {
    await requireModuloEscritura(MODULO);
    if (!Array.isArray(ids) || !ids.length) return { error: "Marca los movimientos anulados que quieres borrar." };
    const lista = [...new Set(ids.filter((x): x is string => typeof x === "string" && UUID.test(x)))].slice(0, 200);
    if (!lista.length) return { error: "Movimientos inválidos." };
    const supabase = createServiceClient();
    const acceso = await sinAccesoARegistros(supabase, "fin_movimientos", lista);
    if (acceso) return { error: acceso };
    const filas = (await leerParaBorrar(supabase, lista)).filter((f) => !!f.anulado_en);
    if (!filas.length) return { error: "Ninguno de los marcados está anulado." };
    let borrados = 0;
    let omitidos = 0;
    let motivo: string | null = null;
    for (const m of filas) {
      const no = await motivoNoBorra(supabase, m);
      if (no) {
        omitidos++;
        motivo ??= no;
        continue;
      }
      const { error } = await supabase.from("fin_movimientos").delete().eq("id", m.id);
      if (error) {
        omitidos++;
        motivo ??= error.message;
        continue;
      }
      borrados++;
      await registrarAuditoria({
        accion: "eliminar_movimiento_libro",
        entidad: "fin_movimientos",
        entidadId: m.id,
        detalle: `${m.descripcion} · ${usd(Number(m.monto))} (${String(m.periodo).slice(0, 7)}) · estaba anulado`,
      });
    }
    revalidar();
    return { borrados, omitidos, motivo };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudieron borrar." };
  }
}

/** La actividad de un movimiento para su ficha. Es una lectura: basta poder abrir el módulo. */
export async function obtenerHistorialMovimiento(id: string): Promise<{ eventos: { id: string; evento: string; creadoEn: string }[] } | { error: string }> {
  await requireModulo(MODULO);
  if (typeof id !== "string" || !UUID.test(id)) return { error: "Movimiento inválido." };
  const acceso = await sinAccesoARegistros(createServiceClient(), "fin_movimientos", [id]);
  if (acceso) return { error: acceso };
  const { data, error } = await createServiceClient()
    .from("historial_auditoria")
    .select("id, accion, usuario_nombre, detalle, antes, despues, creado_en")
    .eq("entidad", "fin_movimientos")
    .eq("entidad_id", id)
    .order("creado_en", { ascending: false })
    .limit(30);
  if (error) return { error: "No se pudo cargar la actividad." };
  return { eventos: (data ?? []).map((e) => ({ id: e.id, evento: formatearEventoAuditoria(e), creadoEn: e.creado_en })) };
}

/**
 * «Pegar filas desde Excel»: guarda un lote de filas ya leídas en el navegador (origen «pegado», nunca borra nada). Una
 * fila con una tienda que no existe se rechaza (el panel ya la marcó como error): pegar no crea tiendas.
 */
export async function guardarPegado(filas: unknown[]): Promise<{ error: string } | { guardados: number; rechazados: number; conservados: number; sinTipo: number }> {
  try {
    await requireModuloEscritura(MODULO);
    if (!Array.isArray(filas) || !filas.length || filas.length > TAMANO_LOTE) return { error: "Lote inválido." };
    const supabase = createServiceClient();
    const [{ data: unidades, error }, permitidas] = await Promise.all([supabase.from("fin_unidades").select("id, nombre"), cargarTiendasPermitidas()]);
    if (error) return { error: "No se pudieron leer las tiendas." };
    // Con tiendas limitadas, una fila de otra tienda se rechaza como una tienda que no existe.
    const existen = new Set((unidades ?? []).filter((u) => puedeVerUnidad(permitidas, u.id as string)).map((u) => claveCatalogo(u.nombre as string)));
    const buenos: MovimientoExcel[] = [];
    let rechazados = 0;
    for (const f of filas) {
      const r = validarMovimiento(f);
      if (r.ok && existen.has(claveCatalogo(r.mov.unidad))) buenos.push(r.mov);
      else rechazados++;
    }
    // La huella puede ser la de un movimiento que ya está: con tiendas limitadas, si ese es de otra tienda (o sin tienda), la
    // fila se rechaza para no pisarlo ni pasarlo a la suya (auditoría de seguridad, 18 nov 2026).
    const ajenas = permitidas ? await huellasDeOtrasTiendas(supabase, permitidas, buenos.map((m) => m.origen_clave)) : null;
    if (ajenas === "error") return { error: "No se pudo comprobar la tienda de los movimientos." };
    const propios = ajenas ? buenos.filter((m) => !ajenas.has(m.origen_clave)) : buenos;
    rechazados += buenos.length - propios.length;
    if (!propios.length) return { guardados: 0, rechazados, conservados: 0, sinTipo: 0 };
    const r = await guardarLoteMovimientos(supabase, ORIGEN_PEGADO, propios);
    // Lo de un mes cerrado no se guarda: cuenta como rechazado.
    return { guardados: r.guardados, rechazados: rechazados + r.enMesCerrado, conservados: r.conservados, sinTipo: r.sinTipo };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." };
  }
}

/** De estas huellas, las que ya existen en una tienda que la persona no puede ver (de a 100 para no alargar la dirección). */
async function huellasDeOtrasTiendas(supabase: ReturnType<typeof createServiceClient>, permitidas: string[], claves: string[]): Promise<Set<string> | "error"> {
  const ajenas = new Set<string>();
  const lista = [...new Set(claves)];
  for (let i = 0; i < lista.length; i += 100) {
    const { data, error } = await supabase.from("fin_movimientos").select("origen_clave, unidad_id").in("origen_clave", lista.slice(i, i + 100));
    if (error) return "error";
    for (const f of data ?? []) if (!puedeVerUnidad(permitidas, f.unidad_id as string | null)) ajenas.add(f.origen_clave as string);
  }
  return ajenas;
}

/** Cierra un pegado: deja una línea en la auditoría y vuelve a pedir las páginas. */
export async function terminarPegado(resumen: { guardados: number; meses: string[] }): Promise<{ error?: string }> {
  try {
    await requireModuloEscritura(MODULO);
    const guardados = Number.isInteger(resumen?.guardados) ? resumen.guardados : 0;
    const meses = Array.isArray(resumen?.meses) ? resumen.meses.filter((m) => /^\d{4}-\d{2}$/.test(m)).slice(0, 24) : [];
    await registrarAuditoria({ accion: "pegar_movimientos_libro", entidad: "fin_movimientos", detalle: `${guardados} movimientos pegados desde Excel (${meses.join(", ")})` });
    revalidar();
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo terminar." };
  }
}
