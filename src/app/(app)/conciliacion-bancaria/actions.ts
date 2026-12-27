"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoriaLote } from "@/lib/auditoria";
import { formatearEventoAuditoria } from "@/lib/auditoria-cambios";
import { requireModulo, requireModuloEscritura } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase/server";
import { leerReglas } from "@/lib/finanzas/guardar-libro";
import { reglaPara } from "@/lib/finanzas/clasificacion";
import { UNIDAD_SIN_ASIGNAR } from "@/lib/finanzas/libro-excel";
import { estadoDeLinea, redondeoPendiente, type EstadoLinea } from "@/lib/conciliacion/emparejar";
import { ORIGEN_CONCILIACION, enTrozos, leerToleranciaCent, planIngresos, recalcularCuentaMes, SIN_MIGRACION_V2 } from "@/lib/conciliacion/guardar";
import { PREFIJO_INGRESO, movimientosIngreso } from "@/lib/conciliacion/ingreso";
import { etiquetaFuente } from "@/lib/conciliacion/cargar";
import { enlazarFacturasAlLibro } from "@/lib/compras/factura-libro";
import { PREFIJO_PAGO_COMPRA, TIPOS_DESGLOSE, UNIDAD_DESGLOSE, desglosePago, revisarCargos, type CargosDelBanco, type ClaveTipoDesglose, type OrdenDelPago, type OrigenPago } from "@/lib/conciliacion/pago-compra";
import { codigoPago } from "@/lib/finanzas/financiamientos";
import { BUCKET_COMPROBANTES, tipoComprobante } from "@/lib/finanzas/comprobantes-servidor";
import { hoyPanama } from "@/lib/af4/fecha";
import { dinero } from "@/lib/af4/formato";

const MODULO = "conciliacion-bancaria";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MES = /^\d{4}-\d{2}-01$/;
const MAX_LOTE = 500;

type Resultado<T = object> = ({ error: string } | ({ ok: true } & T));

/** Los ids que manda el navegador: todos con forma de UUID (si alguno no, se rechaza todo), sin repetir. */
const idsValidos = (ids: unknown): string[] | null => {
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_LOTE) return null;
  if (!ids.every((x) => typeof x === "string" && UUID.test(x))) return null;
  return [...new Set(ids as string[])];
};
const usd = (n: number) => dinero(n, "USD", { decimales: 2 });
const ahora = () => new Date().toISOString();

function revalidar() {
  revalidatePath("/conciliacion-bancaria", "layout");
}

interface LineaBase {
  id: string;
  cuenta_id: string;
  fecha: string;
  descripcion: string;
  referencia?: string | null;
  monto: number | string;
  estado: EstadoLinea;
  huella: string;
}

async function leerLineas(ids: string[]): Promise<LineaBase[]> {
  const supabase = createServiceClient();
  return enTrozos<LineaBase>(ids, (t) => supabase.from("conc_lineas").select("id, cuenta_id, fecha, descripcion, referencia, monto, estado, huella").in("id", t));
}

/** Un cambio a muchas filas, de a trozos (devuelve el primer error o null). */
async function cambiarEnTrozos(ids: string[], cambio: (t: string[]) => PromiseLike<{ error: { code?: string; message: string } | null }>) {
  for (let i = 0; i < ids.length; i += 150) {
    const { error } = await cambio(ids.slice(i, i + 150));
    if (error) return error;
  }
  return null;
}

/** Vuelve a calcular el estado de unas líneas según sus parejas (lo que confirmó o descartó una persona). */
async function actualizarEstados(ids: string[], quien: string | null): Promise<void> {
  const supabase = createServiceClient();
  const [lineas, pares] = await Promise.all([
    leerLineas(ids),
    enTrozos<{ linea_id: string; estado: "sugerido" | "confirmado" | "descartado"; monto: number | string; principal: boolean }>(ids, (t) =>
      supabase.from("conc_pares").select("linea_id, estado, monto, principal").in("linea_id", t),
    ),
  ]);
  const porLinea = new Map<string, { estado: "sugerido" | "confirmado" | "descartado"; monto: number; principal: boolean }[]>();
  for (const p of pares) porLinea.set(p.linea_id as string, [...(porLinea.get(p.linea_id as string) ?? []), { estado: p.estado, monto: Number(p.monto), principal: p.principal }]);
  const grupos = new Map<EstadoLinea, string[]>();
  for (const l of lineas) {
    const nuevo = estadoDeLinea(l.estado, Number(l.monto), porLinea.get(l.id) ?? []);
    if (nuevo !== l.estado) grupos.set(nuevo, [...(grupos.get(nuevo) ?? []), l.id]);
  }
  for (const [estado, lista] of grupos) {
    const conciliada = estado === "conciliada";
    const error = await cambiarEnTrozos(lista, (t) =>
      supabase.from("conc_lineas").update({ estado, conciliada_en: conciliada ? ahora() : null, conciliada_por: conciliada ? quien : null, actualizado_en: ahora() }).in("id", t),
    );
    if (error) throw new Error("No se pudo actualizar el estado de las líneas.");
  }
}

const TIPO_REDONDEO = { a_favor: "Redondeo bancario a favor", en_contra: "Redondeo bancario en contra" } as const;

/**
 * Diferencia de centavos que se ajusta sola (mejora 13, migración 0986): una línea confirmada contra movimientos del libro
 * que difieren en más de un centavo y no más del tope queda conciliada con un movimiento de redondeo en la tienda del
 * primero. Solo cuando lo confirmado son movimientos del libro. Devuelve cuántas se ajustaron (0 sin la migración).
 */
async function asentarRedondeos(ids: string[], quien: string): Promise<number> {
  if (!ids.length) return 0;
  const supabase = createServiceClient();
  const tope = await leerToleranciaCent(supabase);
  if (tope <= 1) return 0;
  const [lineas, pares, tipos] = await Promise.all([
    leerLineas(ids),
    enTrozos<{ linea_id: string; clase: string; movimiento_id: string | null; monto: number | string; grupo: string }>(ids, (t) =>
      supabase.from("conc_pares").select("linea_id, clase, movimiento_id, monto, grupo").in("linea_id", t).eq("estado", "confirmado"),
    ),
    supabase.from("fin_tipos").select("id, nombre").in("nombre", Object.values(TIPO_REDONDEO)),
  ]);
  const idTipo = new Map((tipos.data ?? []).map((t) => [t.nombre as string, t.id as string]));
  if (idTipo.size < 2) return 0;
  let hechos = 0;
  for (const l of lineas) {
    const propios = pares.filter((p) => p.linea_id === l.id);
    if (!propios.length || propios.some((p) => p.clase !== "movimiento" || !p.movimiento_id)) continue;
    const r = redondeoPendiente(Number(l.monto), propios.map((p) => ({ monto: Number(p.monto) })), tope);
    if (!r) continue;
    const { data: base } = await supabase.from("fin_movimientos").select("unidad_id").eq("id", propios[0].movimiento_id!).maybeSingle();
    if (!base) continue;
    const clave = `conc-redondeo:${l.huella}`;
    const { data: mov, error } = await supabase
      .from("fin_movimientos")
      .upsert(
        {
          periodo: `${String(l.fecha).slice(0, 7)}-01`,
          fecha_registro: hoyPanama(),
          fecha_pago: String(l.fecha).slice(0, 10),
          unidad_id: base.unidad_id,
          tipo_id: idTipo.get(TIPO_REDONDEO[r.tipo])!,
          descripcion: `Redondeo bancario · ${l.descripcion.slice(0, 120)}`,
          monto: r.importe,
          en_eerr: true,
          en_flujo: true,
          cuenta_id: l.cuenta_id,
          origen: ORIGEN_CONCILIACION,
          origen_clave: clave,
          creado_por: quien,
        },
        { onConflict: "origen_clave" },
      )
      .select("id")
      .single();
    if (error || !mov) continue;
    const p = await supabase.from("conc_pares").insert({
      linea_id: l.id,
      clase: "movimiento",
      movimiento_id: mov.id,
      monto: r.monto,
      puntaje: 100,
      metodo: "exacto",
      grupo: `${l.id}|redondeo`,
      detalle: `Redondeo de ${usd(r.importe)}`,
      estado: "confirmado",
      confirmado_en: ahora(),
      confirmado_por: quien,
    });
    if (!p.error) hechos++;
  }
  return hechos;
}

/** Un pago (de Compras o de Financiamientos) con las órdenes que cubre. */
interface PagoConOrdenes {
  dia: string;
  referencia: string | null;
  ruta: string | null;
  /** Dónde está su comprobante. */
  bucket: string;
  origen: OrigenPago;
  ordenes: OrdenDelPago[];
}

const ocDe = (numero: unknown) => (numero === null || numero === undefined ? "OC" : `OC-${String(numero).padStart(4, "0")}`);

/** Las órdenes que cubre cada pago de Compras › Pagos asignados, con el código, el proveedor y el producto de su compra. */
async function ordenesDePagos(
  supabase: ReturnType<typeof createServiceClient>,
  pagoIds: string[],
): Promise<Map<string, PagoConOrdenes>> {
  const salida = new Map<string, PagoConOrdenes>();
  if (!pagoIds.length) return salida;
  const [pagos, marcas] = await Promise.all([
    supabase.from("compras_pagos_comprobantes").select("id, dia, referencia, ruta").in("id", pagoIds),
    supabase.from("compras_pagos_finanzas").select("id, comprobante_id, pago, monto, wms_compras(numero, codigo, nombre, proveedor)").in("comprobante_id", pagoIds).order("creado_en"),
  ]);
  if (pagos.error || marcas.error) throw new Error("No se pudieron leer los pagos de Compras (¿falta la migración 1009?).");
  for (const p of pagos.data ?? []) salida.set(p.id as string, { dia: String(p.dia).slice(0, 10), referencia: (p.referencia as string | null) ?? null, ruta: (p.ruta as string | null) ?? null, bucket: "wms-compras", origen: "compra", ordenes: [] });
  for (const m of (marcas.data ?? []) as Record<string, unknown>[]) {
    const c = (Array.isArray(m.wms_compras) ? m.wms_compras[0] : m.wms_compras) as { numero: number | null; codigo: string | null; nombre: string | null; proveedor: string | null } | null;
    salida.get(m.comprobante_id as string)?.ordenes.push({
      id: m.id as string,
      pago: Number(m.pago),
      monto: Number(m.monto),
      codigo: c?.codigo ?? null,
      orden: ocDe(c?.numero),
      proveedor: c?.proveedor ?? null,
      producto: c?.nombre ?? null,
    });
  }
  return salida;
}

/** Las órdenes que cubre cada pago por lote de Financiamientos (PAG-0002): sus abonos al financista, sin las cuentas entre países. */
async function ordenesDePagosFinanciamiento(supabase: ReturnType<typeof createServiceClient>, pagoIds: string[]): Promise<Map<string, PagoConOrdenes>> {
  const salida = new Map<string, PagoConOrdenes>();
  if (!pagoIds.length) return salida;
  const [pagos, abonos] = await Promise.all([
    supabase.from("fin_financiamiento_pagos").select("id, numero, fecha, comprobante_ruta").in("id", pagoIds),
    supabase.from("fin_grupo_movimientos").select("id, pago_id, monto, concepto, ordenes").in("pago_id", pagoIds).eq("tipo", "abono").is("vinculo_de", null).order("creado_en"),
  ]);
  if (pagos.error || abonos.error) throw new Error("No se pudieron leer los pagos de Financiamientos (¿falta la migración 1002?).");
  for (const p of pagos.data ?? [])
    salida.set(p.id as string, {
      dia: String(p.fecha).slice(0, 10),
      referencia: codigoPago(Number(p.numero)),
      ruta: (p.comprobante_ruta as string | null) ?? null,
      bucket: BUCKET_COMPROBANTES,
      origen: "financiamiento",
      ordenes: [],
    });
  for (const a of (abonos.data ?? []) as Record<string, unknown>[]) {
    const pago = salida.get(a.pago_id as string);
    if (!pago) continue;
    const ordenes = ((a.ordenes as string[] | null) ?? []).filter(Boolean);
    pago.ordenes.push({
      id: a.id as string,
      pago: 2,
      monto: Number(a.monto),
      codigo: ordenes.length ? ordenes.join(", ") : null,
      orden: pago.referencia ?? "PAG",
      proveedor: null,
      producto: ordenes.length ? null : ((a.concepto as string | null) ?? null),
    });
  }
  return salida;
}

/** Los pagos de las dos fuentes por su id (los ids no se repiten entre tablas). */
async function pagosConOrdenes(supabase: ReturnType<typeof createServiceClient>, deCompras: string[], deFinanciamientos: string[]): Promise<Map<string, PagoConOrdenes>> {
  const [a, b] = await Promise.all([ordenesDePagos(supabase, deCompras), ordenesDePagosFinanciamiento(supabase, deFinanciamientos)]);
  return new Map([...a, ...b]);
}

/**
 * Pagos de compras (10 dic 2026, idea de María José): un débito conciliado con un pago de Compras › Pagos asignados se
 * desglosa en el libro en una línea por orden (código ECOM, orden, proveedor) y otra por la diferencia de cambio o comisión,
 * para que sume lo del banco. Las órdenes quedan por clasificar salvo que una regla las reconozca. Se puede repetir: cada
 * línea tiene su clave. El comprobante del pago se copia al primer movimiento. Devuelve cuántos movimientos dejó.
 */
async function asentarPagosDeCompras(
  supabase: ReturnType<typeof createServiceClient>,
  pedidos: { linea: LineaBase; pagoId: string; origen: OrigenPago; cargos?: unknown }[],
  quien: string,
): Promise<{ error: string } | { creados: number }> {
  if (!pedidos.length) return { creados: 0 };
  const idsDe = (o: OrigenPago) => [...new Set(pedidos.filter((p) => p.origen === o).map((p) => p.pagoId))];
  const [unidades, tipos, pagos] = await Promise.all([
    supabase.from("fin_unidades").select("id, nombre").in("nombre", Object.values(UNIDAD_DESGLOSE)).order("orden"),
    supabase.from("fin_tipos").select("id, nombre").in("nombre", Object.values(TIPOS_DESGLOSE).flat()),
    pagosConOrdenes(supabase, idsDe("compra"), idsDe("financiamiento")),
  ]);
  // Cada línea sale ya clasificada (definido por María José): la unidad y el tipo son fijos, no los decide una regla.
  const idUnidad = new Map<string, string>();
  for (const u of unidades.data ?? []) if (!idUnidad.has(u.nombre as string)) idUnidad.set(u.nombre as string, u.id as string);
  const porNombre = new Map((tipos.data ?? []).map((t) => [t.nombre as string, t.id as string]));
  // De cada tipo vale el nombre nuevo o el de antes de renombrarlo.
  const idTipo = (clave: ClaveTipoDesglose) => TIPOS_DESGLOSE[clave].map((n) => porNombre.get(n)).find(Boolean) ?? null;
  const hoy = hoyPanama();
  const filas: Record<string, unknown>[] = [];
  const primeraClave = new Map<string, string>();
  for (const { linea: l, pagoId, cargos: pedidos_cargos } of pedidos) {
    const pago = pagos.get(pagoId);
    if (!pago?.ordenes.length) return { error: "El pago de compras ya no tiene órdenes (¿se deshizo en Pagos asignados?). Vuelve a buscar coincidencias." };
    const revisados = revisarCargos(Number(l.monto), pago.ordenes, pedidos_cargos);
    if ("error" in revisados) return revisados;
    const cargos: CargosDelBanco | null = revisados.cargos;
    const desglose = desglosePago(pagoId, Number(l.monto), pago.ordenes, pago.origen, pago.referencia, cargos, l.referencia ?? null);
    if (!desglose.length) return { error: "El pago no tiene órdenes con monto. Revísalo en su pantalla y vuelve a buscar coincidencias." };
    const sinUnidad = desglose.find((d) => !idUnidad.has(d.unidad));
    if (sinUnidad) return { error: `Falta la unidad «${sinUnidad.unidad}» en el libro: sin ella no se puede clasificar el desglose.` };
    const sinTipo = desglose.find((d) => !idTipo(d.tipo));
    if (sinTipo) return { error: `Falta el tipo «${TIPOS_DESGLOSE[sinTipo.tipo][0]}» en el libro (migración 1012).` };
    primeraClave.set(pagoId, desglose[0].clave);
    const nota =
      pago.origen === "financiamiento"
        ? [`Pago al financista ${pago.referencia ?? ""} del ${pago.dia}`.replace("  ", " "), "comprobante en Tesorería › Financiamientos"].join(" · ")
        : [`Pago de compras del ${pago.dia}`, pago.referencia ? `referencia ${pago.referencia}` : null, "comprobante en Compras › Pagos asignados"].filter(Boolean).join(" · ");
    for (const d of desglose) {
      filas.push({
        periodo: `${String(l.fecha).slice(0, 7)}-01`,
        fecha_registro: hoy,
        fecha_pago: String(l.fecha).slice(0, 10),
        unidad_id: idUnidad.get(d.unidad)!,
        tipo_id: idTipo(d.tipo)!,
        regla_id: null,
        descripcion: d.descripcion,
        monto: d.monto,
        itbms: d.itbms ?? null,
        en_eerr: d.enEerr,
        en_flujo: d.enFlujo,
        cuenta_id: l.cuenta_id,
        nota_interna: nota.slice(0, 1000),
        origen: ORIGEN_CONCILIACION,
        origen_clave: d.clave,
        editado_a_mano: true,
        editado_por: quien,
        editado_en: ahora(),
        creado_por: quien,
      });
    }
  }
  const { data: creados, error } = await supabase.from("fin_movimientos").upsert(filas, { onConflict: "origen_clave" }).select("id, origen_clave");
  if (error || !creados) return { error: `No se pudo crear el desglose en el libro: ${error?.message ?? "sin respuesta"}` };
  // El comprobante del pago, en el primer movimiento de cada pago. Si no se puede copiar, el desglose queda igual.
  const movDe = new Map(creados.map((c) => [c.origen_clave as string, c.id as string]));
  for (const [pagoId, clave] of primeraClave) {
    const pago = pagos.get(pagoId);
    const ruta = pago?.ruta;
    const movId = movDe.get(clave);
    if (!ruta || !movId) continue;
    try {
      const { data: archivo } = await supabase.storage.from(pago?.bucket ?? "wms-compras").download(ruta);
      if (!archivo) continue;
      const bytes = new Uint8Array(await archivo.arrayBuffer());
      const tipo = tipoComprobante(bytes);
      if (!tipo) continue;
      const destino = `movimientos/${movId}/comprobante-pago-compras.${tipo.extension}`;
      const subida = await supabase.storage.from(BUCKET_COMPROBANTES).upload(destino, bytes, { contentType: tipo.tipo, upsert: true });
      if (subida.error) continue;
      await supabase.from("fin_movimiento_adjuntos").upsert(
        { movimiento_id: movId, ruta: destino, nombre: `Comprobante del pago.${tipo.extension}`, tipo: tipo.tipo, tamano: bytes.length, creado_por: quien },
        { onConflict: "ruta", ignoreDuplicates: true },
      );
    } catch {
      // Sin comprobante copiado: sigue en Compras › Pagos asignados.
    }
  }
  // La factura de cada compra (migración 1016), en la línea de su orden. Sin facturas subidas no hace nada.
  await enlazarFacturasAlLibro(supabase, { pagoIds: idsDe("compra") }, quien);
  await registrarAuditoriaLote(
    creados.map((c) => ({ accion: "desglosar_pago_compras", entidad: "fin_movimientos", entidadId: c.id as string, detalle: "Creado al conciliar un pago de compras o al financista" })),
  );
  return { creados: creados.length };
}

/** Borra del libro el desglose de unos pagos de compras (al volver a pendiente su línea del banco), con sus comprobantes copiados. */
async function borrarDesgloseDePagos(supabase: ReturnType<typeof createServiceClient>, pagoIds: string[]): Promise<string | null> {
  for (const pagoId of pagoIds) {
    const { data: movs } = await supabase.from("fin_movimientos").select("id").eq("origen", ORIGEN_CONCILIACION).like("origen_clave", `${PREFIJO_PAGO_COMPRA}${pagoId}:%`);
    const ids = (movs ?? []).map((m) => m.id as string);
    if (!ids.length) continue;
    const { data: adjuntos } = await supabase.from("fin_movimiento_adjuntos").select("ruta").in("movimiento_id", ids);
    const { error } = await supabase.from("fin_movimientos").delete().in("id", ids);
    if (error) return "No se pudo borrar del libro el desglose del pago de compras.";
    const rutas = (adjuntos ?? []).map((a) => a.ruta as string);
    if (rutas.length) await supabase.storage.from(BUCKET_COMPROBANTES).remove(rutas);
  }
  return null;
}

/**
 * Las líneas sin pareja de una cuenta y mes que cumplen una regla «crear sola desde el banco» (con tienda y tipo) se crean
 * en el libro y quedan conciliadas (mejora 12, migración 0986). Solo si la persona puede modificar el libro.
 */
async function crearPorReglas(
  supabase: ReturnType<typeof createServiceClient>,
  cuentaId: string,
  mes: string,
  usuario: { id: string; modulos: string[]; modulosSoloLectura: string[] },
): Promise<number> {
  if (!usuario.modulos.includes("libro-movimientos") || usuario.modulosSoloLectura.includes("libro-movimientos")) return 0;
  const { data: auto, error } = await supabase
    .from("fin_reglas")
    .select("id, patron, unidad_id, tipo_id, activo")
    .eq("activo", true)
    .eq("conciliar_auto", true)
    .not("unidad_id", "is", null)
    .not("tipo_id", "is", null);
  if (error || !auto?.length) return 0;
  const fin = `${new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10)}`;
  const { data: pendientes } = await supabase
    .from("conc_lineas")
    .select("id, cuenta_id, fecha, descripcion, referencia, monto, estado, huella")
    .eq("cuenta_id", cuentaId)
    .eq("estado", "pendiente")
    .gte("fecha", mes)
    .lte("fecha", fin)
    .limit(MAX_LOTE);
  const lineas = ((pendientes ?? []) as LineaBase[]).filter((l) => reglaPara(l.descripcion, auto as Parameters<typeof reglaPara>[1]));
  if (!lineas.length) return 0;
  const r = await crearDesdeLineas(supabase, lineas, usuario.id);
  return "error" in r ? 0 : r.creados.length;
}

/** «Buscar coincidencias»: vuelve a proponer para las líneas sin conciliar de una cuenta en un mes. */
export async function buscarCoincidencias(cuentaId: string, mes: string): Promise<Resultado<{ auto: number; sugeridas: number; pendientes: number; creadasPorRegla: number }>> {
  try {
    const usuario = await requireModuloEscritura(MODULO);
    if (typeof cuentaId !== "string" || !UUID.test(cuentaId) || typeof mes !== "string" || !MES.test(mes)) return { error: "Cuenta o mes inválidos." };
    const supabase = createServiceClient();
    const r = await recalcularCuentaMes(supabase, cuentaId, mes);
    const creadasPorRegla = await crearPorReglas(supabase, cuentaId, mes, usuario);
    revalidar();
    if (creadasPorRegla) revalidatePath("/libro-movimientos", "layout");
    return { ok: true, auto: r.auto, sugeridas: r.sugeridas, pendientes: Math.max(0, r.pendientes - creadasPorRegla), creadasPorRegla };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo buscar coincidencias." };
  }
}

/**
 * El espejo de un pago de tarjeta: por cada pareja confirmada línea A → línea B, deja en B la pareja B → A confirmada y
 * quita sus sugerencias. Devuelve las líneas B (hay que recalcular su estado). Si algo falla, A queda conciliada igual y B
 * se concilia desde su cuenta.
 */
async function conciliarLineasPar(
  supabase: ReturnType<typeof createServiceClient>,
  pares: { linea_id: string; linea_par_id?: string | null; puntaje: number; detalle: string | null }[],
  quien: string,
): Promise<string[]> {
  const lista = pares.filter((p): p is typeof p & { linea_par_id: string } => !!p.linea_par_id);
  if (!lista.length) return [];
  const otras = new Map((await leerLineas([...new Set(lista.map((p) => p.linea_par_id))])).map((l) => [l.id, l]));
  const hechas: string[] = [];
  for (const p of lista) {
    const b = otras.get(p.linea_par_id);
    if (!b || b.estado === "conciliada" || b.estado === "ignorada") continue;
    await supabase.from("conc_pares").delete().eq("linea_id", b.id).eq("estado", "sugerido");
    const { error } = await supabase.from("conc_pares").insert({
      linea_id: b.id,
      clase: "tarjeta",
      linea_par_id: p.linea_id,
      monto: Number(b.monto),
      comision: 0,
      puntaje: p.puntaje,
      metodo: "exacto",
      grupo: `${b.id}|exacto|tarjeta::${p.linea_id}`,
      detalle: "Pago de tarjeta · conciliado desde la otra cuenta",
      estado: "confirmado",
      auto: false,
      principal: true,
      confirmado_en: ahora(),
      confirmado_por: quien,
    });
    if (!error) hechas.push(b.id);
  }
  return hechas;
}

/**
 * Confirma una propuesta de una línea (o, sin `grupo`, la de más puntaje de cada línea). Las demás propuestas de esas
 * líneas se descartan. Una parte que otra línea ya tiene confirmada no se puede confirmar dos veces (lo impide la base).
 */
export async function confirmarPropuestas(seleccion: { lineaId: string; grupo?: string; cargos?: { comision: number; itbms: number } }[]): Promise<Resultado<{ confirmadas: number; sinPropuesta: number }>> {
  try {
    const usuario = await requireModuloEscritura(MODULO);
    if (!Array.isArray(seleccion) || !seleccion.length || seleccion.length > MAX_LOTE) return { error: "Selección inválida." };
    const pedidos = seleccion.filter((s) => s && typeof s.lineaId === "string" && UUID.test(s.lineaId) && (s.grupo === undefined || typeof s.grupo === "string"));
    if (pedidos.length !== seleccion.length) return { error: "Selección inválida." };
    const ids = [...new Set(pedidos.map((s) => s.lineaId))];
    const supabase = createServiceClient();
    const pares = await enTrozos<{ id: string; linea_id: string; grupo: string; puntaje: number; detalle: string | null; estado: string; principal: boolean; clase: string; pago_compra_id?: string | null; pago_financiamiento_id?: string | null; linea_par_id?: string | null }>(
      ids,
      (t) => supabase.from("conc_pares").select("*").in("linea_id", t).eq("estado", "sugerido"),
    );
    const elegido = new Map<string, { grupo: string; detalle: string }>();
    for (const s of pedidos) {
      const deLinea = (pares ?? []).filter((p) => p.linea_id === s.lineaId);
      // Sin grupo: la propuesta elegida de la línea (no una alternativa).
      const g = s.grupo ? deLinea.find((p) => p.grupo === s.grupo) : deLinea.find((p) => p.principal);
      if (g) elegido.set(s.lineaId, { grupo: g.grupo as string, detalle: (g.detalle as string | null) ?? "" });
    }
    const confirmar = (pares ?? []).filter((p) => elegido.get(p.linea_id as string)?.grupo === p.grupo).map((p) => p.id as string);
    const descartar = (pares ?? []).filter((p) => elegido.has(p.linea_id as string) && elegido.get(p.linea_id as string)!.grupo !== p.grupo).map((p) => p.id as string);
    // El redondeo y el desglose de un pago de compras escriben en el libro: solo si además se puede modificar el Libro.
    const escribeLibro = usuario.modulos.includes("libro-movimientos") && !usuario.modulosSoloLectura.includes("libro-movimientos");
    // Un pago de compras se desglosa en el libro ANTES de confirmarlo: si el desglose falla, no queda nada a medias.
    const dePago = (pares ?? [])
      .filter((p) => (p.clase === "pago_compra" || p.clase === "pago_financiamiento") && elegido.get(p.linea_id)?.grupo === p.grupo)
      .map((p) => ({ linea_id: p.linea_id, origen: (p.clase === "pago_compra" ? "compra" : "financiamiento") as OrigenPago, pagoId: (p.clase === "pago_compra" ? p.pago_compra_id : p.pago_financiamiento_id) ?? null }))
      .filter((p): p is { linea_id: string; origen: OrigenPago; pagoId: string } => !!p.pagoId);
    let desglosados = 0;
    if (dePago.length) {
      if (!escribeLibro) return { error: "Conciliar un pago de compras o al financista crea su desglose en el libro: necesitas poder modificar el Libro de movimientos." };
      const pagoIds = [...new Set(dePago.map((p) => p.pagoId))];
      const idsDe = (o: OrigenPago) => dePago.filter((p) => p.origen === o).map((p) => p.pagoId);
      const [usadosCompra, usadosFin] = await Promise.all([
        idsDe("compra").length ? supabase.from("conc_pares").select("id").eq("clase", "pago_compra").eq("estado", "confirmado").in("pago_compra_id", idsDe("compra")) : Promise.resolve({ data: [] as { id: string }[] }),
        idsDe("financiamiento").length
          ? supabase.from("conc_pares").select("id").eq("clase", "pago_financiamiento").eq("estado", "confirmado").in("pago_financiamiento_id", idsDe("financiamiento"))
          : Promise.resolve({ data: [] as { id: string }[] }),
      ]);
      if (usadosCompra.data?.length || usadosFin.data?.length || pagoIds.length !== dePago.length) return { error: "Ese pago ya está conciliado con otra línea del banco. Vuelve a buscar coincidencias." };
      const lineasPago = new Map((await leerLineas([...new Set(dePago.map((p) => p.linea_id))])).map((l) => [l.id, l]));
      const r = await asentarPagosDeCompras(
        supabase,
        dePago.filter((p) => lineasPago.has(p.linea_id)).map((p) => ({ linea: lineasPago.get(p.linea_id)!, pagoId: p.pagoId, origen: p.origen, cargos: pedidos.find((s) => s.lineaId === p.linea_id)?.cargos })),
        usuario.id,
      );
      if ("error" in r) return r;
      desglosados = r.creados;
    }
    if (confirmar.length) {
      const r = await cambiarEnTrozos(confirmar, (t) => supabase.from("conc_pares").update({ estado: "confirmado", confirmado_en: ahora(), confirmado_por: usuario.id }).in("id", t));
      if (r) {
        // Nada quedó confirmado: el desglose recién creado en el libro tampoco se queda.
        if (dePago.length) await borrarDesgloseDePagos(supabase, [...new Set(dePago.map((p) => p.pagoId))]);
        return {
          error: r.code === "23505" ? "Una de las partes ya está conciliada con otra línea. Vuelve a buscar coincidencias." : "No se pudo confirmar.",
        };
      }
    }
    await cambiarEnTrozos(descartar, (t) => supabase.from("conc_pares").update({ estado: "descartado" }).in("id", t));
    // Pago de tarjeta: la otra línea (la de la tarjeta o la del banco) queda conciliada con esta, sin pasar por su pantalla.
    const espejos = await conciliarLineasPar(
      supabase,
      (pares ?? []).filter((p) => p.clase === "tarjeta" && elegido.get(p.linea_id)?.grupo === p.grupo),
      usuario.id,
    );
    const conciliadas = [...elegido.keys()];
    const redondeos = escribeLibro ? await asentarRedondeos(conciliadas, usuario.id) : 0;
    if (conciliadas.length) await actualizarEstados([...conciliadas, ...espejos], usuario.id);
    if (redondeos || desglosados) revalidatePath("/libro-movimientos", "layout");
    const lineas = await leerLineas(conciliadas);
    await registrarAuditoriaLote(
      lineas.map((l) => ({
        accion: "conciliar_linea_banco",
        entidad: "conc_lineas",
        entidadId: l.id,
        detalle: `${l.fecha} · ${usd(Number(l.monto))} · ${elegido.get(l.id)?.detalle ?? ""}`,
      })),
    );
    revalidar();
    return { ok: true, confirmadas: conciliadas.length, sinPropuesta: ids.length - conciliadas.length };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo confirmar." };
  }
}

/** Descarta una propuesta: no se vuelve a proponer para esa línea. */
export async function descartarPropuesta(lineaId: string, grupo: string): Promise<Resultado> {
  try {
    const usuario = await requireModuloEscritura(MODULO);
    if (typeof lineaId !== "string" || !UUID.test(lineaId) || typeof grupo !== "string" || grupo.length > 20_000) return { error: "Propuesta inválida." };
    const supabase = createServiceClient();
    const { data, error } = await supabase.from("conc_pares").update({ estado: "descartado" }).eq("linea_id", lineaId).eq("grupo", grupo).eq("estado", "sugerido").select("detalle");
    if (error) return { error: "No se pudo descartar." };
    await actualizarEstados([lineaId], usuario.id);
    await registrarAuditoriaLote([{ accion: "descartar_propuesta_banco", entidad: "conc_lineas", entidadId: lineaId, detalle: (data?.[0]?.detalle as string | undefined) ?? "" }]);
    revalidar();
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo descartar." };
  }
}

/** «Ignorar»: la línea no se concilia (traspaso entre cuentas propias, ajuste del banco…). El motivo es obligatorio. */
export async function ignorarLineas(ids: unknown, motivo: unknown): Promise<Resultado<{ ignoradas: number }>> {
  try {
    await requireModuloEscritura(MODULO);
    const lista = idsValidos(ids);
    const texto = typeof motivo === "string" ? motivo.trim().slice(0, 200) : "";
    if (!lista) return { error: "Selección inválida." };
    if (!texto) return { error: "Escribe el motivo." };
    const supabase = createServiceClient();
    const lineas = (await leerLineas(lista)).filter((l) => l.estado !== "conciliada");
    if (!lineas.length) return { error: "Las líneas elegidas ya están conciliadas: deshaz la conciliación primero." };
    const error = await cambiarEnTrozos(
      lineas.map((l) => l.id),
      (t) => supabase.from("conc_lineas").update({ estado: "ignorada", motivo: texto, actualizado_en: ahora() }).in("id", t),
    );
    if (error) return { error: "No se pudo ignorar." };
    await registrarAuditoriaLote(
      lineas.map((l) => ({
        accion: "ignorar_linea_banco",
        entidad: "conc_lineas",
        entidadId: l.id,
        detalle: `${l.fecha} · ${usd(Number(l.monto))}`,
        antes: { Estado: l.estado },
        despues: { Estado: "ignorada", Motivo: texto },
      })),
    );
    revalidar();
    return { ok: true, ignoradas: lineas.length };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo ignorar." };
  }
}

/**
 * «Volver a pendiente»: deshace lo confirmado (sus parejas se borran y vuelven a estar libres) o lo ignorado. Un
 * movimiento creado en el libro desde la conciliación queda en el libro (se borra allí si sobra); el ingreso registrado
 * en la cuenta («Registrar ingreso») sí se borra, porque sale de lo conciliado.
 */
export async function reabrirLineas(ids: unknown): Promise<Resultado<{ reabiertas: number }>> {
  try {
    await requireModuloEscritura(MODULO);
    const lista = idsValidos(ids);
    if (!lista) return { error: "Selección inválida." };
    const supabase = createServiceClient();
    const lineas = (await leerLineas(lista)).filter((l) => l.estado === "conciliada" || l.estado === "ignorada");
    if (!lineas.length) return { ok: true, reabiertas: 0 };
    const deshacer = lineas.map((l) => l.id);
    // Lo que se concilió en «Cobros de tiendas» acreditó pedidos: se deshace allá, que los devuelve.
    const deTiendas = await enTrozos<{ linea_id: string }>(deshacer, (t) => supabase.from("cob_lineas").select("linea_id").in("linea_id", t).in("estado", ["conciliado", "otro_ingreso"])).catch(() => []);
    if (deTiendas.length) return { error: "Esa línea se concilió en «Cobros de tiendas»: desconcíliala allá para que sus pedidos vuelvan a «no acreditado»." };
    // Los pagos de compras de estas líneas: su desglose del libro sale de lo conciliado y se borra con él (sin la 1012, ninguno).
    const pagosCompra = await enTrozos<Record<string, string | null>>(deshacer, (t) =>
      supabase.from("conc_pares").select("*").in("linea_id", t).eq("estado", "confirmado").in("clase", ["pago_compra", "pago_financiamiento"]),
    ).catch(() => [] as Record<string, string | null>[]);
    // Pago de tarjeta: la otra línea de la pareja también vuelve a pendiente (sin la 1028, ninguna).
    const espejo = await enTrozos<{ linea_id: string }>(deshacer, (t) =>
      supabase.from("conc_pares").select("linea_id").in("linea_par_id", t).eq("clase", "tarjeta").eq("estado", "confirmado"),
    ).catch(() => [] as { linea_id: string }[]);
    const lineasEspejo = [...new Set(espejo.map((e) => e.linea_id))].filter((id) => !deshacer.includes(id));
    const borrar = await cambiarEnTrozos(deshacer, (t) => supabase.from("conc_pares").delete().in("linea_id", t).eq("estado", "confirmado"));
    if (borrar) return { error: "No se pudo deshacer la conciliación." };
    if (lineasEspejo.length) {
      await cambiarEnTrozos(deshacer, (t) => supabase.from("conc_pares").delete().in("linea_par_id", t).eq("clase", "tarjeta"));
      await cambiarEnTrozos(lineasEspejo, (t) =>
        supabase.from("conc_lineas").update({ estado: "pendiente", motivo: null, conciliada_en: null, conciliada_por: null, actualizado_en: ahora() }).in("id", t),
      );
    }
    const pagoIds = [...new Set(pagosCompra.map((p) => p.pago_compra_id ?? p.pago_financiamiento_id).filter((x): x is string => !!x))];
    if (pagoIds.length) {
      const e = await borrarDesgloseDePagos(supabase, pagoIds);
      if (e) return { error: e };
      revalidatePath("/libro-movimientos", "layout");
    }
    const conIngreso = await enTrozos<{ id: string; huella: string }>(deshacer, (t) => supabase.from("conc_lineas").select("id, huella").in("id", t).not("ingreso_en", "is", null)).catch(
      () => [] as { id: string; huella: string }[],
    );
    for (const l of conIngreso) {
      const { error: e } = await supabase.from("fin_movimientos").delete().eq("origen", ORIGEN_CONCILIACION).like("origen_clave", `${PREFIJO_INGRESO}${l.huella}:%`);
      if (e) return { error: "No se pudo borrar el ingreso registrado de una línea." };
    }
    if (conIngreso.length) {
      await cambiarEnTrozos(
        conIngreso.map((l) => l.id),
        (t) => supabase.from("conc_lineas").update({ ingreso_en: null, ingreso_por: null }).in("id", t),
      );
    }
    const error = await cambiarEnTrozos(deshacer, (t) =>
      supabase.from("conc_lineas").update({ estado: "pendiente", motivo: null, conciliada_en: null, conciliada_por: null, actualizado_en: ahora() }).in("id", t),
    );
    if (error) return { error: "No se pudo volver a pendiente." };
    await actualizarEstados(deshacer, null);
    await registrarAuditoriaLote(
      lineas.map((l) => ({
        accion: "reabrir_linea_banco",
        entidad: "conc_lineas",
        entidadId: l.id,
        detalle: `${l.fecha} · ${usd(Number(l.monto))}`,
        antes: { Estado: l.estado },
        despues: { Estado: "pendiente" },
      })),
    );
    revalidar();
    return { ok: true, reabiertas: lineas.length };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo volver a pendiente." };
  }
}

/**
 * Crea en el libro un movimiento por línea del banco (con la regla que la describa) y deja la línea conciliada con él.
 * Lo usan «Crear en el libro» y las reglas que crean solas desde el banco (mejora 12).
 */
async function crearDesdeLineas(
  supabase: ReturnType<typeof createServiceClient>,
  lineas: LineaBase[],
  quien: string,
): Promise<{ error: string } | { creados: { id: string }[] }> {
  const [sinAsignar, reglas] = await Promise.all([
    supabase.from("fin_unidades").select("id").eq("nombre", UNIDAD_SIN_ASIGNAR).maybeSingle(),
    leerReglas(supabase),
  ]);
  if (!sinAsignar.data) return { error: `Falta la unidad «${UNIDAD_SIN_ASIGNAR}» del libro (migración 0901).` };
  const huellaDe = new Map(lineas.map((l) => [l.id, l.huella]));
  const hoy = hoyPanama();
  const filas = lineas.map((l) => {
    const monto = Number(l.monto);
    const regla = reglaPara(l.descripcion, reglas);
    return {
      periodo: `${String(l.fecha).slice(0, 7)}-01`,
      fecha_registro: hoy,
      fecha_pago: String(l.fecha).slice(0, 10),
      unidad_id: regla?.unidad_id ?? (sinAsignar.data!.id as string),
      tipo_id: regla?.tipo_id ?? null,
      regla_id: regla?.id ?? null,
      descripcion: l.descripcion.slice(0, 500) || "Movimiento del banco",
      monto: Math.abs(monto),
      en_eerr: monto < 0,
      en_flujo: true,
      cuenta_id: l.cuenta_id,
      origen: ORIGEN_CONCILIACION,
      origen_clave: `conc:${huellaDe.get(l.id) ?? l.id}`,
      editado_a_mano: true,
      editado_por: quien,
      editado_en: ahora(),
      creado_por: quien,
    };
  });
  const { data: creados, error } = await supabase.from("fin_movimientos").upsert(filas, { onConflict: "origen_clave" }).select("id, origen_clave");
  if (error || !creados) return { error: `No se pudo crear en el libro: ${error?.message ?? "sin respuesta"}` };
  const movDe = new Map(creados.map((c) => [c.origen_clave as string, c.id as string]));
  // Las sugerencias de esas líneas sobran: quedan conciliadas con el movimiento nuevo.
  await cambiarEnTrozos(
    lineas.map((l) => l.id),
    (t) => supabase.from("conc_pares").update({ estado: "descartado" }).in("linea_id", t).eq("estado", "sugerido"),
  );
  const pares = lineas.map((l) => ({
    linea_id: l.id,
    clase: "movimiento",
    movimiento_id: movDe.get(`conc:${huellaDe.get(l.id) ?? l.id}`)!,
    monto: Number(l.monto),
    puntaje: 100,
    metodo: "exacto",
    grupo: `${l.id}|creado`,
    detalle: "Creado en el libro",
    estado: "confirmado",
    confirmado_en: ahora(),
    confirmado_por: quien,
  }));
  const p = await supabase.from("conc_pares").insert(pares.filter((x) => x.movimiento_id));
  if (p.error) return { error: "El movimiento se creó, pero no se pudo conciliar la línea. Búscalo en el libro." };
  await actualizarEstados(lineas.map((l) => l.id), quien);
  await registrarAuditoriaLote([
    ...lineas.map((l) => ({
      accion: "crear_movimiento_desde_banco",
      entidad: "conc_lineas",
      entidadId: l.id,
      detalle: `${l.fecha} · ${usd(Number(l.monto))} · ${l.descripcion.slice(0, 80)}`,
    })),
    ...creados.map((c) => ({
      accion: "crear_movimiento_libro",
      entidad: "fin_movimientos",
      entidadId: c.id as string,
      detalle: "Creado desde la conciliación bancaria",
    })),
  ]);
  return { creados: creados.map((c) => ({ id: c.id as string })) };
}

/**
 * «Crear en el libro»: lo que el banco tiene y el libro no. Cada línea pendiente o sugerida se carga como movimiento
 * del libro (origen «conciliacion», corregido a mano: reimportar el Excel no lo pisa), sin tienda ni tipo salvo que una
 * regla de clasificación los dé (queda en «Por clasificar» del libro), y la línea queda conciliada con él.
 * Un crédito entra al flujo pero no al EERR: los ingresos por venta ya están en el libro por tienda (ver FINANZAS-360.md).
 */
export async function crearEnLibro(ids: unknown): Promise<Resultado<{ creados: number }>> {
  try {
    const usuario = await requireModuloEscritura(MODULO);
    // Escribir en el libro pide además poder modificar el Libro de movimientos.
    if (!usuario.modulos.includes("libro-movimientos") || usuario.modulosSoloLectura.includes("libro-movimientos")) {
      return { error: "Para crear movimientos hace falta poder modificar el Libro de movimientos." };
    }
    const lista = idsValidos(ids);
    if (!lista) return { error: "Selección inválida." };
    const supabase = createServiceClient();
    const lineas = (await leerLineas(lista)).filter((l) => l.estado === "pendiente" || l.estado === "sugerida");
    if (!lineas.length) return { error: "Solo se crean en el libro las líneas pendientes o sugeridas." };
    const r = await crearDesdeLineas(supabase, lineas, usuario.id);
    if ("error" in r) return r;
    const creados = r.creados;
    revalidar();
    revalidatePath("/libro-movimientos", "layout");
    return { ok: true, creados: creados.length };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo crear en el libro." };
  }
}

/**
 * «Registrar ingreso»: el cobro de una línea conciliada (crédito cubierto por cobros, órdenes o deliverys) pasa de «sin
 * forma de pago» a la cuenta del banco en el libro, por tienda, con un traspaso que no toca el EERR (migración 0916,
 * `src/lib/conciliacion/ingreso.ts`). Pide además poder modificar el Libro de movimientos.
 */
export async function registrarIngresos(ids: unknown): Promise<Resultado<{ registradas: number; movimientos: number }>> {
  try {
    const usuario = await requireModuloEscritura(MODULO);
    if (!usuario.modulos.includes("libro-movimientos") || usuario.modulosSoloLectura.includes("libro-movimientos")) {
      return { error: "Para registrar ingresos hace falta poder modificar el Libro de movimientos." };
    }
    const lista = idsValidos(ids);
    if (!lista) return { error: "Selección inválida." };
    const supabase = createServiceClient();
    const planes = await planIngresos(supabase, lista);
    if (!planes.length) return { error: "Solo se registran las líneas de crédito conciliadas con cobros, órdenes o deliverys, una vez." };
    const tipo = await supabase.from("fin_tipos").select("id").eq("seccion", "ingresos").eq("nombre", "Ingresos").maybeSingle();
    if (!tipo.data) return { error: "Falta el tipo «Ingresos» del libro (migración 0901)." };
    const hoy = hoyPanama();
    const filas = planes.flatMap((p) =>
      movimientosIngreso(
        { huella: p.huella, fecha: p.fecha, cuentaId: p.cuentaId, cuenta: p.cuenta, descripcion: p.descripcion },
        p.reparto,
        { tipoIngresosId: tipo.data!.id as string, usuarioId: usuario.id, hoy, ahora: ahora(), origen: ORIGEN_CONCILIACION },
      ),
    );
    const { data: creados, error } = await supabase.from("fin_movimientos").upsert(filas, { onConflict: "origen_clave" }).select("id, origen_clave");
    if (error || !creados) return { error: `No se pudo registrar en el libro: ${error?.message ?? "sin respuesta"}` };
    const marca = await cambiarEnTrozos(
      planes.map((p) => p.lineaId),
      (t) => supabase.from("conc_lineas").update({ ingreso_en: ahora(), ingreso_por: usuario.id }).in("id", t),
    );
    if (marca) return { error: SIN_MIGRACION_V2 };
    await registrarAuditoriaLote([
      ...planes.map((p) => ({
        accion: "registrar_ingreso_banco",
        entidad: "conc_lineas",
        entidadId: p.lineaId,
        detalle: `${p.fecha} · ${usd(p.monto)} · ${p.reparto.map((r) => `${r.tienda} ${usd(r.monto)}`).join(", ")} en ${p.cuenta}`,
      })),
      ...creados.map((c) => ({
        accion: "crear_movimiento_libro",
        entidad: "fin_movimientos",
        entidadId: c.id as string,
        detalle: "Ingreso registrado en su cuenta desde la conciliación bancaria",
      })),
    ]);
    revalidar();
    revalidatePath("/libro-movimientos", "layout");
    revalidatePath("/flujo-caja", "layout");
    return { ok: true, registradas: planes.length, movimientos: creados.length };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo registrar el ingreso." };
  }
}

// ---------------------------------------------------------------------------------------------
// Lectura para la ficha
// ---------------------------------------------------------------------------------------------

export interface ParteDetalle {
  clase: "movimiento" | "cobro" | "orden" | "delivery" | "retiro" | "pago_compra" | "pago_financiamiento" | "tarjeta";
  fecha: string | null;
  texto: string;
  monto: number;
  comision: number;
}

export interface PropuestaDetalle {
  grupo: string;
  detalle: string;
  puntaje: number;
  metodo: string;
  estado: "sugerido" | "confirmado";
  auto: boolean;
  /** De dónde sale: «Órdenes de las tiendas», «Cruce del Excel», «Deliverys»… */
  fuente: string;
  partes: ParteDetalle[];
}

/** Lo que haría «Registrar ingreso» con la línea (solo si se puede). */
export interface IngresoPropuesto {
  cuenta: string;
  tiendas: { tienda: string; monto: number }[];
}

const ETIQUETA_FUENTE: Record<string, string> = { yappy: "Yappy", mipos: "MiPOS", servientrega: "Servientrega" };
const formatoCorto = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;

/** Las propuestas de una línea con el detalle de cada parte (movimiento, cobro u orden). Basta poder abrir el módulo. */
export async function obtenerPropuestasLinea(id: string): Promise<{ error: string } | { propuestas: PropuestaDetalle[]; ingreso: IngresoPropuesto | null }> {
  try {
    await requireModulo(MODULO);
    if (typeof id !== "string" || !UUID.test(id)) return { error: "Línea inválida." };
    const supabase = createServiceClient();
    const { data: pares, error } = await supabase
      .from("conc_pares")
      .select("*")
      .eq("linea_id", id)
      .neq("estado", "descartado")
      .limit(400);
    if (error) return { error: "No se pudieron leer las propuestas." };
    // Retiros de plataforma vinculados (migración 1011): su número y cuándo se pidió.
    const retiroIds = [...new Set((pares ?? []).map((p) => (p as { retiro_id?: string | null }).retiro_id).filter((x): x is string => !!x))];
    const retirosDb = retiroIds.length ? await supabase.from("retiros").select("id, numero_correlativo, fecha, monto, plataformas(nombre)").in("id", retiroIds) : { data: [] as never[] };
    const ids = (c: string) => [...new Set((pares ?? []).map((p) => p[c as keyof typeof p] as string | null).filter((x): x is string => !!x))];
    const [movs, cobros, ordenes, repartidores, unidades, plan] = await Promise.all([
      ids("movimiento_id").length
        ? supabase.from("fin_movimientos").select("id, fecha_pago, descripcion, fin_unidades(nombre), fin_tipos(nombre)").in("id", ids("movimiento_id"))
        : Promise.resolve({ data: [] as never[] }),
      ids("cobro_id").length ? supabase.from("conc_fuentes_cobro").select("id, fuente, fecha, referencia, orden, tienda, lote").in("id", ids("cobro_id")) : Promise.resolve({ data: [] as never[] }),
      ids("orden_id").length ? supabase.from("conc_ordenes_fuente").select("id, numero, tienda, fecha, repartidor").in("id", ids("orden_id")) : Promise.resolve({ data: [] as never[] }),
      ids("del_repartidor_id").length ? supabase.from("del_repartidores").select("id, nombre").in("id", ids("del_repartidor_id")) : Promise.resolve({ data: [] as never[] }),
      ids("del_unidad_id").length ? supabase.from("fin_unidades").select("id, nombre").in("id", ids("del_unidad_id")) : Promise.resolve({ data: [] as never[] }),
      planIngresos(supabase, [id]).catch(() => []),
    ]);
    const nombreRep = new Map(((repartidores.data ?? []) as { id: string; nombre: string }[]).map((r) => [r.id, r.nombre]));
    const nombreUni = new Map(((unidades.data ?? []) as { id: string; nombre: string }[]).map((u) => [u.id, u.nombre]));
    const nombre = (v: unknown) => (Array.isArray(v) ? (v[0] as { nombre?: string } | undefined)?.nombre : (v as { nombre?: string } | null)?.nombre) ?? "—";
    const textoDe = new Map<string, { fecha: string | null; texto: string }>();
    for (const m of (movs.data ?? []) as Record<string, unknown>[]) {
      textoDe.set(m.id as string, { fecha: (m.fecha_pago as string | null) ?? null, texto: `${m.descripcion as string} · ${nombre(m.fin_unidades)} · ${nombre(m.fin_tipos)}` });
    }
    for (const c of (cobros.data ?? []) as Record<string, unknown>[]) {
      const partes = [ETIQUETA_FUENTE[c.fuente as string] ?? c.fuente, c.referencia, c.orden ? `orden ${c.orden}` : null, c.tienda].filter(Boolean);
      textoDe.set(c.id as string, { fecha: c.fecha as string, texto: partes.join(" · ") });
    }
    for (const o of (ordenes.data ?? []) as Record<string, unknown>[]) {
      textoDe.set(o.id as string, { fecha: (o.fecha as string | null) ?? null, texto: [`Orden ${o.numero as string}`, o.tienda, o.repartidor].filter(Boolean).join(" · ") });
    }
    for (const r of (retirosDb.data ?? []) as Record<string, unknown>[]) {
      textoDe.set(r.id as string, {
        fecha: (r.fecha as string | null) ?? null,
        texto: [`Retiro #${String(r.numero_correlativo ?? "").padStart(4, "0")}`, nombre(r.plataformas) === "—" ? null : nombre(r.plataformas), `pedido por ${Number(r.monto).toFixed(2)}`, "no crea nada en el libro"].filter(Boolean).join(" · "),
      });
    }
    // Pago de una tarjeta (migración 1028): la línea de la otra cuenta.
    const parIds = [...new Set((pares ?? []).map((p) => (p as { linea_par_id?: string | null }).linea_par_id).filter((x): x is string => !!x))];
    const paresDb = parIds.length ? await supabase.from("conc_lineas").select("id, fecha, descripcion, referencia, monto, fin_cuentas(nombre)").in("id", parIds) : { data: [] as never[] };
    for (const r of (paresDb.data ?? []) as Record<string, unknown>[]) {
      textoDe.set(r.id as string, {
        fecha: (r.fecha as string | null) ?? null,
        texto: [nombre(r.fin_cuentas), r.descripcion, r.referencia ? `ref. ${r.referencia as string}` : null, "concilia las dos líneas y no crea nada en el libro"].filter(Boolean).join(" · "),
      });
    }
    // Pagos de compras (migración 1012): las órdenes que cubre.
    const pagosCompra = await pagosConOrdenes(supabase, ids("pago_compra_id"), ids("pago_financiamiento_id")).catch(() => new Map<string, PagoConOrdenes>());
    for (const [pagoId, p] of pagosCompra) {
      const codigos = p.ordenes.map((o) => `${o.codigo ?? o.orden} ${o.monto.toFixed(2)}`);
      textoDe.set(pagoId, {
        fecha: p.dia,
        texto: [
          p.origen === "financiamiento" ? `Pago al financista${p.referencia ? ` ${p.referencia}` : ""}` : `Pago de compras${p.referencia ? ` (${p.referencia})` : ""}`,
          codigos.slice(0, 12).join(", ") + (codigos.length > 12 ? ` y ${codigos.length - 12} más` : ""),
          "al confirmar crea en el libro el total del banco, una línea por orden ya clasificada, la comisión de la transferencia si la indicas y la diferencia de cambio",
        ].join(" · "),
      });
    }
    const grupos = new Map<string, PropuestaDetalle>();
    const clasesDe = new Map<string, { clase: string; orden_fuente: string | null }[]>();
    for (const p of pares ?? []) clasesDe.set(p.grupo as string, [...(clasesDe.get(p.grupo as string) ?? []), { clase: p.clase as string, orden_fuente: p.orden_fuente as string | null }]);
    for (const p of pares ?? []) {
      const g = grupos.get(p.grupo as string) ?? {
        grupo: p.grupo as string,
        detalle: (p.detalle as string | null) ?? "—",
        puntaje: p.puntaje as number,
        metodo: p.metodo as string,
        estado: p.estado as PropuestaDetalle["estado"],
        auto: p.auto as boolean,
        fuente: etiquetaFuente(clasesDe.get(p.grupo as string) ?? []),
        partes: [],
      };
      const id = (p.movimiento_id ?? p.cobro_id ?? p.orden_id ?? p.retiro_id ?? p.pago_compra_id ?? p.pago_financiamiento_id ?? p.linea_par_id ?? null) as string | null;
      const t = id
        ? textoDe.get(id)
        : {
            fecha: p.del_semana as string | null,
            texto: [
              `Deliverys · ${nombreRep.get(p.del_repartidor_id as string) ?? "—"}`,
              `semana del ${formatoCorto(String(p.del_semana))}`,
              p.del_unidad_id ? (nombreUni.get(p.del_unidad_id as string) ?? "—") : "semana completa",
            ].join(" · "),
          };
      g.partes.push({ clase: p.clase as ParteDetalle["clase"], fecha: t?.fecha ? String(t.fecha).slice(0, 10) : null, texto: t?.texto ?? "—", monto: Number(p.monto), comision: Number(p.comision) });
      grupos.set(g.grupo, g);
    }
    const [primero] = plan;
    return {
      propuestas: [...grupos.values()].sort((a, b) => Number(b.estado === "confirmado") - Number(a.estado === "confirmado") || b.puntaje - a.puntaje),
      ingreso: primero ? { cuenta: primero.cuenta, tiendas: primero.reparto.map((r) => ({ tienda: r.tienda, monto: r.monto })) } : null,
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudieron leer las propuestas." };
  }
}

export async function obtenerHistorialLinea(id: string): Promise<{ eventos: { id: string; evento: string; creadoEn: string }[] } | { error: string }> {
  await requireModulo(MODULO);
  if (typeof id !== "string" || !UUID.test(id)) return { error: "Línea inválida." };
  const { data, error } = await createServiceClient()
    .from("historial_auditoria")
    .select("id, accion, usuario_nombre, detalle, antes, despues, creado_en")
    .eq("entidad", "conc_lineas")
    .eq("entidad_id", id)
    .order("creado_en", { ascending: false })
    .limit(30);
  if (error) return { error: "No se pudo cargar la actividad." };
  return { eventos: (data ?? []).map((e) => ({ id: e.id, evento: formatearEventoAuditoria(e), creadoEn: e.creado_en })) };
}

/**
 * Ajustes de la conciliación (migración 0986): el tope de la diferencia de centavos que se ajusta sola al confirmar
 * (hasta US$5.00) y los días sin conciliar para avisar (1 a 90).
 */
export async function guardarAjustesConciliacion(tope: string, dias: string): Promise<{ error: string } | { ok: true }> {
  try {
    const usuario = await requireModuloEscritura(MODULO);
    const t = Number(String(tope ?? "").trim().replace(",", "."));
    const d = Number(String(dias ?? "").trim());
    if (!Number.isFinite(t) || t < 0.01 || t > 5) return { error: "La diferencia que se ajusta sola va de 0.01 a 5.00." };
    if (!Number.isInteger(d) || d < 1 || d > 90) return { error: "Los días del aviso van de 1 a 90." };
    const supabase = createServiceClient();
    const centavos = Math.round(t * 100);
    const { data: antes, error: ea } = await supabase.from("fin_config").select("clave, valor").in("clave", ["conc_tolerancia_centavos", "conc_dias_alerta"]);
    if (ea) return { error: "No se pudieron leer los ajustes." };
    const { error } = await supabase.from("fin_config").upsert([
      { clave: "conc_tolerancia_centavos", valor: centavos, actualizado_por: usuario.id, actualizado_en: ahora() },
      { clave: "conc_dias_alerta", valor: d, actualizado_por: usuario.id, actualizado_en: ahora() },
    ]);
    if (error) return { error: `No se pudo guardar: ${error.message}` };
    const previo = (clave: string) => (antes ?? []).find((a) => a.clave === clave)?.valor;
    await registrarAuditoriaLote([
      {
        accion: "ajustes_conciliacion",
        entidad: "fin_config",
        antes: { "Diferencia que se ajusta sola": usd(Number(previo("conc_tolerancia_centavos") ?? 1) / 100), "Aviso a los días": String(previo("conc_dias_alerta") ?? 7) },
        despues: { "Diferencia que se ajusta sola": usd(centavos / 100), "Aviso a los días": String(d) },
      },
    ]);
    revalidar();
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudieron guardar los ajustes." };
  }
}
