"use server";

// Acciones de la hoja de Costos de producto (migración 0992). Francis y María José llenan los costos asociados de cada
// compra; el % por financiamiento y el costo total los calcula la base. Todas piden poder modificar «Costos de producto»
// y devuelven el error como valor (en producción Next.js oculta el mensaje de una excepción).

import { revalidatePath } from "next/cache";
import { exigirAcceso, type ResultadoAcceso } from "@/lib/seguridad/exigir-acceso";
import { SIN_ACCESO_PAIS } from "@/lib/seguridad/pais-acceso";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { registrarAuditoria } from "@/lib/auditoria";
import { createServiceClient } from "@/lib/supabase/server";
import { hoyPanama } from "@/lib/af4/fecha";
import { COMISIONES_INFORMATIVAS, COSTOS_ASOCIADOS, ORIGEN_HOJA_COMPRAS, PREFIJO_QUITADA, TIENDAS_PRECIO, calcularFila, cerradaPorCierre, codigoComparable, esCampoAsociado, esTiendaPrecio, leerMontoAsociado, r2, repartirPorPeso, type Aprobacion, type CampoAsociado, type CampoComision } from "@/lib/finanzas/hoja-costos";
import { esAdministrador } from "@/lib/permisos/acceso";
import { formatearEventoAuditoria } from "@/lib/auditoria-cambios";
import { sincronizarCostosCompras } from "@/lib/finanzas/sincronizar-costos-compras";
import { normalizar } from "@/lib/finanzas/clasificacion";
import { SIN_MIGRACION_HOJA, ultimoMesCerrado } from "@/lib/finanzas/cargar-hoja-costos";
import { aplicarCambio, fechaDeVigenciaValida, ordenarHistorial, planearCambio, precioVigente, type PrecioVigencia } from "@/lib/finanzas/precios-tienda";

const MODULO = "costos-mercancia";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const usd = (v: number) => `$${v.toFixed(2)}`;
const etiquetaDe = (campo: string) => [...COSTOS_ASOCIADOS, ...COMISIONES_INFORMATIVAS].find((c) => c.id === campo)?.etiqueta ?? campo;

/** `sinAprobacion`: el cambio movió el costo calculado y la fila volvió a «por aprobar». */
type Resultado = { error: string } | { costoTotal: number; sinAprobacion?: boolean };

const SIN_MIGRACION_1032 = "Falta correr la migración 1032 (aprobar el costo de una compra) en Supabase.";
const QUITAR_APROBACION = { aprobacion: null, costo_aprobado: null, aprobado_por: null, aprobado_por_nombre: null, aprobado_en: null };

/** Las filas (de estas) que tienen una decisión de aprobación. Sin la migración 1032, ninguna. */
async function conAprobacion(ids: string[]): Promise<Set<string>> {
  const { data, error } = await createServiceClient().from("fin_costos_lotes").select("id").in("id", ids).not("aprobacion", "is", null);
  return new Set(error ? [] : (data ?? []).map((d) => String(d.id)));
}

/**
 * La guardia de la hoja: el módulo, toda la empresa (la hoja alimenta el costo de ventas de todas las tiendas) y Panamá (la hoja es de Panamá).
 * Antes solo se pedía el módulo (revisión semanal de seguridad, 30 nov 2026).
 */
async function exigirHoja(escritura: boolean): Promise<ResultadoAcceso> {
  const acceso = await exigirAcceso({ modulo: MODULO, escritura, todaLaEmpresa: true });
  if (!acceso.usuario) return acceso;
  if (!puedeVerPais(acceso.usuario.paisesPermitidos, "PA")) return { error: SIN_ACCESO_PAIS };
  return acceso;
}

/** Lo que vale la fila después del cambio (la base lo recalcula con su disparador). */
async function leerTotal(id: string): Promise<number> {
  const { data } = await createServiceClient().from("fin_costos_lotes").select("costo_total").eq("id", id).maybeSingle();
  return Number(data?.costo_total ?? 0);
}

const COLUMNAS_FILA: string = `id, en_hoja_costos, origen, estatus, linea, producto, fecha_llegada, cantidad, cantidad_pedida, costo_unitario, financiamiento, financiamiento_tipo, costo_final_manual, costo_final_excel, asoc_nota, ${[...COSTOS_ASOCIADOS, ...COMISIONES_INFORMATIVAS].map((c) => c.id).join(", ")}`;

async function filaDeHoja(id: string) {
  if (typeof id !== "string" || !UUID.test(id)) return { error: "Fila no válida." } as const;
  const { data, error } = await createServiceClient()
    .from("fin_costos_lotes")
    .select(COLUMNAS_FILA)
    .eq("id", id)
    .maybeSingle();
  if (error) return { error: SIN_MIGRACION_HOJA } as const;
  const fila = data as unknown as Record<string, unknown> | null;
  if (!fila || !fila.en_hoja_costos) return { error: "Esa fila no está en la hoja de costos." } as const;
  return { fila } as const;
}

type Usuario = { modulos: readonly string[]; modulosSoloLectura: readonly string[] };

/**
 * Una fila que llegó en o antes del último mes cerrado ya costeó pedidos de ese mes. El mes cerrado no se recalcula, pero
 * la hoja quedaría distinta de lo contabilizado: solo un administrador la cambia.
 */
async function bloqueoPorCierre(llegada: unknown, usuario: Usuario): Promise<string | null> {
  if (esAdministrador(usuario)) return null;
  const ultimo = await ultimoMesCerrado(createServiceClient());
  const fecha = typeof llegada === "string" ? llegada.slice(0, 10) : null;
  if (!cerradaPorCierre(fecha, ultimo)) return null;
  return `Esta compra llegó en un mes ya cerrado (${ultimo?.slice(0, 7)}): ya costeó pedidos de ese mes. Pídele el cambio a un administrador.`;
}

/** Guarda un costo asociado (total de esa compra, en USD) en una fila de la hoja. */
export async function guardarCostoAsociado(id: string, campo: string, valor: unknown): Promise<Resultado> {
  try {
    const acceso = await exigirHoja(true);
    if (!acceso.usuario) return { error: acceso.error ?? "Sin acceso." };
    if (!esCampoAsociado(campo)) return { error: "Ese costo no existe en la hoja." };
    const monto = leerMontoAsociado(valor);
    if ("error" in monto) return monto;
    const f = await filaDeHoja(id);
    if ("error" in f) return { error: f.error ?? "Fila no válida." };
    const bloqueo = await bloqueoPorCierre(f.fila.fecha_llegada, acceso.usuario);
    if (bloqueo) return { error: bloqueo };
    const antes = Number(f.fila[campo] ?? 0);
    if (antes === monto.valor) return { costoTotal: await leerTotal(id) };
    // El costo calculado cambia: lo aprobado (o no aprobado) deja de valer y la fila vuelve a «por aprobar».
    const sinAprobacion = (await conAprobacion([id])).has(id);
    const { error } = await createServiceClient()
      .from("fin_costos_lotes")
      .update({ [campo]: monto.valor, ...(sinAprobacion ? QUITAR_APROBACION : {}), costos_por: acceso.usuario.id, costos_por_nombre: acceso.usuario.nombre || acceso.usuario.email, costos_en: new Date().toISOString(), actualizado_en: new Date().toISOString() })
      .eq("id", id);
    if (error) return { error: `No se pudo guardar: ${error.message}` };
    await registrarAuditoria({
      accion: "editar_costo_producto",
      entidad: "fin_costos_lotes",
      entidadId: id,
      detalle: `${String(f.fila.producto)} · ${String(f.fila.linea)}`,
      antes: { [etiquetaDe(campo)]: usd(antes) },
      despues: { [etiquetaDe(campo)]: usd(monto.valor) },
    });
    revalidatePath("/costos-mercancia");
    return { costoTotal: await leerTotal(id), sinAprobacion };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." };
  }
}

/** La nota de una fila y su costo final manual (vacío lo quita y el costo vuelve a calcularse). */
export async function guardarNotaYCostoFinal(id: string, nota: unknown, costoFinal: unknown): Promise<Resultado> {
  try {
    const acceso = await exigirHoja(true);
    if (!acceso.usuario) return { error: acceso.error ?? "Sin acceso." };
    const f = await filaDeHoja(id);
    if ("error" in f) return { error: f.error ?? "Fila no válida." };
    const bloqueo = await bloqueoPorCierre(f.fila.fecha_llegada, acceso.usuario);
    if (bloqueo) return { error: bloqueo };
    const textoNota = String(nota ?? "").trim().slice(0, 500) || null;
    const textoFinal = String(costoFinal ?? "").trim();
    let final: number | null = null;
    if (textoFinal) {
      const m = leerMontoAsociado(textoFinal, 6);
      if ("error" in m) return m;
      if (!(m.valor > 0)) return { error: "El costo final debe ser mayor que cero (o déjalo vacío)." };
      final = m.valor;
    }
    const antesFinal = f.fila.costo_final_manual === null ? null : Number(f.fila.costo_final_manual);
    const antesNota = (f.fila.asoc_nota as string | null) ?? null;
    // El costo de la carga inicial guardado tal cual pasa a ser de quien lo revisó (16 dic 2026, pedido de María José: con
    // el mismo monto no se guardaba y la fila seguía como de la carga inicial).
    const confirmaCarga = final !== null && f.fila.costo_final_excel === true;
    if (antesFinal === final && antesNota === textoNota && !confirmaCarga) return { costoTotal: await leerTotal(id) };
    const { error } = await createServiceClient()
      .from("fin_costos_lotes")
      .update({ asoc_nota: textoNota, costo_final_manual: final, ...(antesFinal !== final || confirmaCarga ? { costo_final_excel: false } : {}), costos_por: acceso.usuario.id, costos_por_nombre: acceso.usuario.nombre || acceso.usuario.email, costos_en: new Date().toISOString(), actualizado_en: new Date().toISOString() })
      .eq("id", id);
    if (error) return { error: `No se pudo guardar: ${error.message}` };
    await registrarAuditoria({
      accion: "editar_costo_producto",
      entidad: "fin_costos_lotes",
      entidadId: id,
      detalle: `${String(f.fila.producto)} · ${String(f.fila.linea)}`,
      antes: { "Costo final manual": antesFinal === null ? "—" : `${antesFinal}${confirmaCarga ? " (carga inicial)" : ""}`, Nota: antesNota ?? "—" },
      despues: { "Costo final manual": final === null ? "—" : String(final), Nota: textoNota ?? "—" },
    });
    revalidatePath("/costos-mercancia");
    return { costoTotal: await leerTotal(id) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." };
  }
}

/** Una fila a mano para un imprevisto (o un producto con stock sin compra vinculada). */
export async function crearCostoManual(formData: FormData): Promise<{ error?: string }> {
  try {
    const acceso = await exigirHoja(true);
    if (!acceso.usuario) return { error: acceso.error ?? "Sin acceso." };
    const sku = String(formData.get("sku_maestro_id") ?? "");
    if (!UUID.test(sku)) return { error: "Elige el producto." };
    const referencia = String(formData.get("referencia") ?? "").trim().slice(0, 80);
    if (!referencia) return { error: "Escribe la referencia (código de la compra, factura o motivo)." };
    const llegada = String(formData.get("fecha_llegada") ?? "").trim();
    if (!FECHA.test(llegada)) return { error: "Elige la fecha de llegada." };
    const cierre = await bloqueoPorCierre(llegada, acceso.usuario);
    if (cierre) return { error: cierre.replace("Esta compra llegó", "Esa fecha de llegada cae") };
    const cantidad = Math.round(Number(formData.get("cantidad")));
    if (!(cantidad > 0 && cantidad < 10_000_000)) return { error: "Escribe las unidades (mayor que cero)." };
    const unitario = leerMontoAsociado(formData.get("costo_unitario"), 6);
    if ("error" in unitario) return unitario;
    const finalTexto = String(formData.get("costo_final") ?? "").trim();
    const final = finalTexto ? leerMontoAsociado(finalTexto, 6) : null;
    if (final && "error" in final) return final;
    if (!(unitario.valor > 0) && !(final && final.valor > 0)) return { error: "Escribe el costo unitario de compra o el costo final." };
    const nota = String(formData.get("nota") ?? "").trim().slice(0, 500) || null;

    const supabase = createServiceClient();
    const { data: s } = await supabase.from("skus_maestros").select("id, codigo, nombre").eq("id", sku).maybeSingle();
    if (!s) return { error: "Ese producto no existe." };
    const { data: previa } = await supabase.from("fin_costos_lotes").select("producto_clave").eq("sku_maestro_id", sku).order("creado_en").limit(1).maybeSingle();
    const { error } = await supabase.from("fin_costos_lotes").insert({
      hoja: "Costos de producto",
      fila: 0,
      linea: referencia,
      fecha_llegada: llegada,
      producto: String(s.nombre),
      producto_clave: (previa?.producto_clave as string | undefined) ?? normalizar(String(s.nombre)),
      codigo: String(s.codigo ?? ""),
      sku_maestro_id: sku,
      cantidad,
      costo_unitario: unitario.valor > 0 ? unitario.valor : (final as { valor: number }).valor,
      financiamiento: 0,
      costo_total: final && final.valor > 0 ? final.valor : unitario.valor,
      costo_final_manual: final && final.valor > 0 ? final.valor : null,
      asoc_nota: nota,
      estatus: "Cargado a mano",
      origen: "manual",
      origen_clave: `manual:${crypto.randomUUID()}`,
      en_hoja_costos: true,
      costos_por: acceso.usuario.id,
      costos_por_nombre: acceso.usuario.nombre || acceso.usuario.email,
      costos_en: new Date().toISOString(),
    });
    if (error) return { error: error.message.includes("en_hoja_costos") ? SIN_MIGRACION_HOJA : `No se pudo guardar: ${error.message}` };
    await registrarAuditoria({ accion: "crear_costo_producto", entidad: "fin_costos_lotes", detalle: `${String(s.nombre)} · ${referencia} · ${cantidad} u.` });
    revalidatePath("/costos-mercancia");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." };
  }
}

/**
 * Quita una fila cargada a mano, o una de Compras marcada «Revisar» (su compra o su línea ya no la trae: la fila quedó sola).
 * Las demás de Compras no se quitan: se corrige la compra.
 */
export async function eliminarCostoManual(id: string): Promise<{ error?: string }> {
  try {
    const acceso = await exigirHoja(true);
    if (!acceso.usuario) return { error: acceso.error ?? "Sin acceso." };
    const f = await filaDeHoja(id);
    if ("error" in f) return { error: f.error };
    const revisar = f.fila.origen === "compras" && String(f.fila.estatus ?? "").startsWith("Revisar");
    if (f.fila.origen !== "manual" && !revisar) return { error: "Solo se quitan las filas cargadas a mano o las marcadas «Revisar». Las de Compras salen solas si la compra deja de estar En Bodega o Completado." };
    const cierre = await bloqueoPorCierre(f.fila.fecha_llegada, acceso.usuario);
    if (cierre) return { error: cierre };
    const { error } = await createServiceClient().from("fin_costos_lotes").delete().eq("id", id).eq("origen", String(f.fila.origen));
    if (error) return { error: error.message };
    const asociados = COSTOS_ASOCIADOS.filter((c) => Number(f.fila[c.id]) > 0).map((c) => `${c.etiqueta} ${usd(Number(f.fila[c.id]))}`);
    await registrarAuditoria({
      accion: "eliminar_costo_producto",
      entidad: "fin_costos_lotes",
      entidadId: id,
      // Lo que tenía, por si hay que volver a cargarlo.
      detalle: [String(f.fila.producto), String(f.fila.linea), revisar ? String(f.fila.estatus) : null, ...asociados, f.fila.costo_final_manual !== null ? `Costo final ${String(f.fila.costo_final_manual)}` : null].filter(Boolean).join(" · "),
    });
    revalidatePath("/costos-mercancia");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo quitar." };
  }
}

/** Trae ahora las compras de Panamá En Bodega o Completado (lo mismo que pasa solo al cambiar la etapa en Compras). */
export async function traerComprasAHoja(): Promise<{ error: string } | { lotes: number; quitados: number; unidas: number }> {
  try {
    const acceso = await exigirHoja(true);
    if (!acceso.usuario) return { error: acceso.error ?? "Sin acceso." };
    const r = await sincronizarCostosCompras(createServiceClient(), hoyPanama());
    if ("error" in r) return r;
    await registrarAuditoria({ accion: "traer_compras_costos", entidad: "fin_costos_lotes", detalle: `${r.lotes} filas de compras, ${r.quitados} quitadas, ${r.unidas} de la carga inicial unidas a su compra` });
    revalidatePath("/costos-mercancia");
    return r;
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudieron traer las compras." };
  }
}

/**
 * Los costos asociados de toda una compra (los de sus productos juntos): se escriben una vez y se reparten entre los
 * productos por su costo de compra (FOB), con los centavos exactos. Un campo vacío no cambia lo que había.
 */
export async function guardarAsociadosCompra(
  ids: string[],
  totales: Record<string, unknown>,
): Promise<{ error: string } | { filas: { id: string; asociados: Partial<Record<CampoAsociado, number>>; comisiones: Partial<Record<CampoComision, number>>; costoTotal: number; sinAprobacion: boolean }[] }> {
  try {
    const acceso = await exigirHoja(true);
    if (!acceso.usuario) return { error: acceso.error ?? "Sin acceso." };
    if (!Array.isArray(ids) || !ids.length || ids.length > 50 || !ids.every((i) => typeof i === "string" && UUID.test(i))) return { error: "Compra no válida." };
    // Los costos asociados suman al costo; las comisiones del pago al proveedor solo se guardan como dato (no suman).
    const campos: { campo: CampoAsociado | CampoComision; total: number; informativo: boolean }[] = [];
    for (const c of [...COSTOS_ASOCIADOS, ...COMISIONES_INFORMATIVAS]) {
      const v = totales?.[c.id];
      if (v === undefined || v === null || String(v).trim() === "") continue;
      const m = leerMontoAsociado(v);
      if ("error" in m) return { error: `${c.etiqueta}: ${m.error}` };
      campos.push({ campo: c.id, total: m.valor, informativo: COMISIONES_INFORMATIVAS.some((x) => x.id === c.id) });
    }
    if (!campos.length) return { error: "Escribe al menos un costo o una comisión." };
    const cambiaCosto = campos.some((c) => !c.informativo);
    const supabase = createServiceClient();
    const { data, error } = await supabase.from("fin_costos_lotes").select(COLUMNAS_FILA).in("id", ids);
    if (error) return { error: SIN_MIGRACION_HOJA };
    const filas = ((data ?? []) as unknown as Record<string, unknown>[]).filter((f) => f.en_hoja_costos);
    if (filas.length !== new Set(ids).size) return { error: "Alguna fila ya no está en la hoja. Recarga la página." };
    const codigos = new Set(filas.map((f) => codigoComparable(String(f.linea ?? ""))));
    if (codigos.size !== 1) return { error: "Las filas no son de la misma compra." };
    // Una comisión informativa no cambia el costo de un mes cerrado: solo los costos asociados piden el candado.
    if (cambiaCosto) {
      for (const f of filas) {
        const bloqueo = await bloqueoPorCierre(f.fecha_llegada, acceso.usuario);
        if (bloqueo) return { error: bloqueo };
      }
    }
    filas.sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const pesos = filas.map((f) => (Number(f.cantidad_pedida ?? f.cantidad) || 0) * (Number(f.costo_unitario) || 0));
    const cambios = filas.map(() => ({}) as Partial<Record<CampoAsociado | CampoComision, number>>);
    for (const { campo, total } of campos) repartirPorPeso(total, pesos).forEach((v, i) => (cambios[i][campo] = v));
    const quien = { costos_por: acceso.usuario.id, costos_por_nombre: acceso.usuario.nombre || acceso.usuario.email, costos_en: new Date().toISOString(), actualizado_en: new Date().toISOString() };
    const aprobadas = cambiaCosto ? await conAprobacion(ids) : new Set<string>();
    for (let i = 0; i < filas.length; i++) {
      const { error: e } = await supabase.from("fin_costos_lotes").update({ ...cambios[i], ...(aprobadas.has(String(filas[i].id)) ? QUITAR_APROBACION : {}), ...quien }).eq("id", String(filas[i].id));
      if (e) return { error: `No se pudo guardar: ${e.message}` };
      await registrarAuditoria({
        accion: "editar_costo_producto",
        entidad: "fin_costos_lotes",
        entidadId: String(filas[i].id),
        detalle: `${String(filas[i].producto)} · ${String(filas[i].linea)} · repartido de la compra entre ${filas.length} productos`,
        antes: Object.fromEntries(campos.map(({ campo }) => [etiquetaDe(campo), usd(Number(filas[i][campo] ?? 0))])),
        despues: Object.fromEntries(campos.map(({ campo }) => [etiquetaDe(campo), usd(cambios[i][campo] ?? 0)])),
      });
    }
    const { data: despues } = await supabase.from("fin_costos_lotes").select("id, costo_total").in("id", ids);
    const total = new Map((despues ?? []).map((d) => [String(d.id), Number(d.costo_total)]));
    revalidatePath("/costos-mercancia");
    const solo = <K extends string>(c: Partial<Record<string, number>>, lista: readonly { id: K }[]) => Object.fromEntries(lista.filter((x) => c[x.id] !== undefined).map((x) => [x.id, c[x.id]])) as Partial<Record<K, number>>;
    return {
      filas: filas.map((f, i) => ({ id: String(f.id), asociados: solo(cambios[i], COSTOS_ASOCIADOS), comisiones: solo(cambios[i], COMISIONES_INFORMATIVAS), costoTotal: total.get(String(f.id)) ?? 0, sinAprobacion: aprobadas.has(String(f.id)) })),
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." };
  }
}

export interface MovimientoLibro {
  id: string;
  fecha: string | null;
  descripcion: string;
  tipo: string;
  monto: number;
  comision: boolean;
}

/**
 * Lo que hay en el Libro de movimientos con el código de esta compra (en la descripción o la factura): las comisiones
 * bancarias y de cambio del pago al proveedor se proponen para no buscarlas a mano. Solo lectura.
 */
export async function buscarMovimientosCompra(codigo: string): Promise<{ error: string } | { movimientos: MovimientoLibro[] }> {
  // Lee el Libro de movimientos: hace falta editar la hoja y poder abrir el Libro.
  const acceso = await exigirHoja(true);
  if (!acceso.usuario) return { error: acceso.error ?? "Sin acceso." };
  if (!acceso.usuario.modulos.includes("libro-movimientos")) return { error: "Para buscar en el Libro de movimientos necesitas acceso a ese módulo." };
  const limpio = String(codigo ?? "").trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]{3,30}$/.test(limpio)) return { movimientos: [] };
  const supabase = createServiceClient();
  const sel = "id, fecha_pago, fecha_registro, periodo, descripcion, monto, tipo_texto, fin_tipos(nombre)";
  const [porDesc, porFactura] = await Promise.all([
    supabase.from("fin_movimientos").select(sel).ilike("descripcion", `%${limpio}%`).limit(30),
    supabase.from("fin_movimientos").select(sel).ilike("factura_numero", `%${limpio}%`).limit(30),
  ]);
  if (porDesc.error) return { error: "No se pudo leer el Libro de movimientos." };
  const vistos = new Set<string>();
  const movimientos: MovimientoLibro[] = [];
  for (const m of [...(porDesc.data ?? []), ...(porFactura.data ?? [])] as Record<string, unknown>[]) {
    if (vistos.has(String(m.id))) continue;
    vistos.add(String(m.id));
    const t = m.fin_tipos as { nombre?: string } | { nombre?: string }[] | null;
    const tipo = String((Array.isArray(t) ? t[0]?.nombre : t?.nombre) ?? m.tipo_texto ?? "");
    const texto = `${tipo} ${String(m.descripcion ?? "")}`.toLowerCase();
    movimientos.push({
      id: String(m.id),
      fecha: String(m.fecha_pago ?? m.fecha_registro ?? m.periodo ?? "").slice(0, 10) || null,
      descripcion: String(m.descripcion ?? ""),
      tipo,
      monto: Number(m.monto ?? 0),
      comision: /comisi|banc|cargo|cambio|swift|transfer/.test(texto),
    });
  }
  movimientos.sort((a, b) => Number(b.comision) - Number(a.comision) || (a.fecha ?? "").localeCompare(b.fecha ?? ""));
  return { movimientos: movimientos.slice(0, 30) };
}

/** La actividad de una fila de la hoja (quién cambió qué y cuándo). */
export async function obtenerHistorialCostoFila(id: string): Promise<{ eventos: { id: string; evento: string; creadoEn: string }[] } | { error: string }> {
  const acceso = await exigirHoja(false);
  if (!acceso.usuario) return { error: acceso.error ?? "Sin acceso." };
  if (typeof id !== "string" || !UUID.test(id)) return { error: "Fila no válida." };
  const { data, error } = await createServiceClient()
    .from("historial_auditoria")
    .select("id, accion, usuario_nombre, detalle, antes, despues, creado_en")
    .eq("entidad", "fin_costos_lotes")
    .eq("entidad_id", id)
    .order("creado_en", { ascending: false })
    .limit(40);
  if (error) return { error: "No se pudo cargar la actividad." };
  return { eventos: (data ?? []).map((e) => ({ id: e.id, evento: formatearEventoAuditoria(e), creadoEn: e.creado_en })) };
}

const SIN_MIGRACION_0995 = "Falta correr la migración 0995 (ajustes de Costos de producto) en Supabase.";
const SIN_MIGRACION_1213 = "Falta correr la migración 1213 (historial de precios) en Supabase.";
const quien = (u: { nombre?: string | null; email?: string | null }) => u.nombre || u.email || "";

/**
 * El desglose de una fila: el financiamiento por unidad escrito a mano (vacío = vuelve a calcularse desde Préstamos del
 * grupo) y, solo en filas a mano o de la carga inicial, el costo de compra por unidad (el de una fila de Compras sale de la
 * compra: se corrige allá). Pedido de María José, 2 dic 2026 (0995).
 */
export async function guardarDesgloseFila(id: string, costoCompra: unknown, financiamiento: unknown): Promise<Resultado> {
  try {
    const acceso = await exigirHoja(true);
    if (!acceso.usuario) return { error: acceso.error ?? "Sin acceso." };
    const f = await filaDeHoja(id);
    if ("error" in f) return { error: f.error ?? "Fila no válida." };
    const bloqueo = await bloqueoPorCierre(f.fila.fecha_llegada, acceso.usuario);
    if (bloqueo) return { error: bloqueo };
    const deCompras = f.fila.origen === "compras";
    const cambio: Record<string, unknown> = {};
    const antes: Record<string, string> = {};
    const despues: Record<string, string> = {};

    const textoCompra = String(costoCompra ?? "").trim();
    if (textoCompra && !deCompras) {
      const m = leerMontoAsociado(textoCompra, 6);
      if ("error" in m) return m;
      if (!(m.valor > 0)) return { error: "El costo de compra debe ser mayor que cero." };
      if (m.valor !== Number(f.fila.costo_unitario)) {
        cambio.costo_unitario = m.valor;
        antes["Costo de compra (u.)"] = String(f.fila.costo_unitario);
        despues["Costo de compra (u.)"] = String(m.valor);
      }
    }

    const textoFin = String(financiamiento ?? "").trim();
    const tipoAntes = (f.fila.financiamiento_tipo as string | null) ?? null;
    const finAntes = Number(f.fila.financiamiento ?? 0);
    let recalcular = false;
    if (textoFin) {
      const m = leerMontoAsociado(textoFin, 6);
      if ("error" in m) return m;
      if (m.valor !== finAntes || tipoAntes !== "manual") {
        cambio.financiamiento = m.valor;
        cambio.financiamiento_tipo = "manual";
        cambio.financiamiento_fijado_en = hoyPanama();
        antes["Financiamiento (u.)"] = `${finAntes}${tipoAntes === "manual" ? " (a mano)" : ""}`;
        despues["Financiamiento (u.)"] = `${m.valor} (a mano)`;
      }
    } else if (tipoAntes === "manual") {
      // Vuelve a lo automático: en una fila de Compras lo calcula la sincronización; en las demás queda en cero.
      cambio.financiamiento = 0;
      cambio.financiamiento_tipo = null;
      cambio.financiamiento_fijado_en = null;
      antes["Financiamiento (u.)"] = `${finAntes} (a mano)`;
      despues["Financiamiento (u.)"] = deCompras ? "automático" : "0";
      recalcular = deCompras;
    }
    if (!Object.keys(cambio).length) return { costoTotal: await leerTotal(id) };

    const supabase = createServiceClient();
    const sinAprobacion = (await conAprobacion([id])).has(id);
    const { error } = await supabase
      .from("fin_costos_lotes")
      .update({ ...cambio, ...(sinAprobacion ? QUITAR_APROBACION : {}), costos_por: acceso.usuario.id, costos_por_nombre: quien(acceso.usuario), costos_en: new Date().toISOString(), actualizado_en: new Date().toISOString() })
      .eq("id", id);
    if (error) return { error: error.message.includes("financiamiento_tipo") ? SIN_MIGRACION_0995 : `No se pudo guardar: ${error.message}` };
    if (recalcular) await sincronizarCostosCompras(supabase, hoyPanama());
    await registrarAuditoria({ accion: "editar_costo_producto", entidad: "fin_costos_lotes", entidadId: id, detalle: `${String(f.fila.producto)} · ${String(f.fila.linea)}`, antes, despues });
    revalidatePath("/costos-mercancia");
    return { costoTotal: await leerTotal(id), sinAprobacion };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." };
  }
}

export type DecisionCosto = "aprobar" | "no_aprobar" | "quitar";
type ResultadoDecision = { error: string } | { costoTotal: number; aprobacion: Aprobacion | null; costoAprobado: number | null; aprobadoPor: string | null; quitoFinal?: boolean };

/**
 * Aprobar o no el costo calculado de una fila (pedido de María José, 16 dic 2026; migración 1032). Aprobar guarda el costo de
 * hoy (compra + impuestos + envío + otros + financiamiento) a 2 decimales y ese queda como costo de la fila; «no aprobar» solo
 * la marca para revisarla (el costo sigue siendo el calculado) y «quitar» la devuelve a «por aprobar».
 */
export async function decidirCostoFila(id: string, decision: DecisionCosto): Promise<ResultadoDecision> {
  try {
    const acceso = await exigirHoja(true);
    if (!acceso.usuario) return { error: acceso.error ?? "Sin acceso." };
    if (decision !== "aprobar" && decision !== "no_aprobar" && decision !== "quitar") return { error: "Decisión no válida." };
    const f = await filaDeHoja(id);
    if ("error" in f) return { error: f.error ?? "Fila no válida." };
    const bloqueo = await bloqueoPorCierre(f.fila.fecha_llegada, acceso.usuario);
    if (bloqueo) return { error: bloqueo };
    // El costo final de la carga inicial (26 nov 2026) no bloquea: al aprobar se cambia por el calculado (regla del 16 dic 2026).
    const deCarga = f.fila.costo_final_manual !== null && f.fila.costo_final_excel === true;
    if (decision !== "quitar" && f.fila.costo_final_manual !== null && !deCarga)
      return { error: "Esta fila tiene un costo final escrito a mano, que manda sobre el cálculo. Quítalo (lápiz) para aprobar el costo calculado." };

    const supabase = createServiceClient();
    const { data: previa, error: errPrevia } = await supabase.from("fin_costos_lotes").select("aprobacion, costo_aprobado").eq("id", id).maybeSingle();
    if (errPrevia) return { error: SIN_MIGRACION_1032 };
    const antes = previa?.aprobacion === "aprobado" ? `Aprobado ${usd(Number(previa.costo_aprobado))}` : previa?.aprobacion === "no_aprobado" ? "No aprobado" : "Por aprobar";

    const calculado = calcularFila({
      cantidad: Number(f.fila.cantidad) || 0,
      costoUnitario: Number(f.fila.costo_unitario) || 0,
      asociados: Object.fromEntries(COSTOS_ASOCIADOS.map((c) => [c.id, Number(f.fila[c.id]) || 0])) as Record<CampoAsociado, number>,
      financiamiento: Number(f.fila.financiamiento) || 0,
      costoFinalManual: null,
    }).costoCalculado;
    const nombre = quien(acceso.usuario);
    let cambio: Record<string, unknown> = QUITAR_APROBACION;
    let despues = "Por aprobar";
    if (decision === "aprobar") {
      const costo = r2(calculado);
      if (!(costo > 0)) return { error: "El costo calculado es cero: carga el costo de compra o los costos asociados antes de aprobar." };
      cambio = { ...(deCarga ? { costo_final_manual: null, costo_final_excel: false } : {}), aprobacion: "aprobado", costo_aprobado: costo, aprobado_por: acceso.usuario.id, aprobado_por_nombre: nombre, aprobado_en: new Date().toISOString() };
      despues = `Aprobado ${usd(costo)}`;
    } else if (decision === "no_aprobar") {
      cambio = { aprobacion: "no_aprobado", costo_aprobado: null, aprobado_por: acceso.usuario.id, aprobado_por_nombre: nombre, aprobado_en: new Date().toISOString() };
      despues = "No aprobado";
    }
    if (antes === despues) return { costoTotal: await leerTotal(id), aprobacion: (previa?.aprobacion as Aprobacion | null) ?? null, costoAprobado: previa?.costo_aprobado == null ? null : Number(previa.costo_aprobado), aprobadoPor: null };
    const { error } = await supabase.from("fin_costos_lotes").update({ ...cambio, actualizado_en: new Date().toISOString() }).eq("id", id);
    if (error) return { error: `No se pudo guardar: ${error.message}` };
    await registrarAuditoria({
      accion: "aprobar_costo_producto",
      entidad: "fin_costos_lotes",
      entidadId: id,
      detalle: `${String(f.fila.producto)} · ${String(f.fila.linea)} · calculado ${calculado}${deCarga && decision === "aprobar" ? ` · reemplaza el costo final de la carga inicial (${Number(f.fila.costo_final_manual)})` : ""}`,
      antes: { Aprobación: antes },
      despues: { Aprobación: despues },
    });
    revalidatePath("/costos-mercancia");
    return {
      costoTotal: await leerTotal(id),
      aprobacion: decision === "aprobar" ? "aprobado" : decision === "no_aprobar" ? "no_aprobado" : null,
      costoAprobado: decision === "aprobar" ? r2(calculado) : null,
      aprobadoPor: decision === "quitar" ? null : nombre,
      quitoFinal: deCarga && decision === "aprobar",
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." };
  }
}

/**
 * El precio de venta de un producto para una tienda (Kenku o ClickSi) desde una fecha (hoy si no se dice). No pisa los anteriores
 * (1213): ver `planearCambio`. Devuelve el historial como queda.
 */
export async function guardarPrecioTienda(skuId: string, tienda: string, valor: unknown, vigenteDesde?: string): Promise<{ error: string } | { historial: PrecioVigencia[] }> {
  try {
    const acceso = await exigirHoja(true);
    if (!acceso.usuario) return { error: acceso.error ?? "Sin acceso." };
    if (typeof skuId !== "string" || !UUID.test(skuId)) return { error: "Producto no válido." };
    if (!esTiendaPrecio(tienda)) return { error: "Esa tienda no lleva precio en la hoja." };
    const hoy = hoyPanama();
    const desde = vigenteDesde || hoy;
    if (!fechaDeVigenciaValida(desde, hoy)) return { error: "La fecha «vigente desde» no es válida (desde 2025 y hasta 60 días adelante)." };
    const supabase = createServiceClient();
    const { data: s } = await supabase.from("skus_maestros").select("id, nombre").eq("id", skuId).maybeSingle();
    if (!s) return { error: "Ese producto no existe." };
    const texto = String(valor ?? "").trim();
    let precio: number | null = null;
    if (texto) {
      const m = leerMontoAsociado(texto);
      if ("error" in m) return m;
      if (!(m.valor > 0)) return { error: "El precio debe ser mayor que cero (o déjalo vacío)." };
      precio = m.valor;
    }
    const { data: filas, error: errLeer } = await supabase.from("fin_precios_tienda").select("precio, vigente_desde, por_nombre").eq("sku_maestro_id", skuId).eq("tienda", tienda);
    if (errLeer) return { error: SIN_MIGRACION_1213 };
    const historial: PrecioVigencia[] = ordenarHistorial((filas ?? []).map((f) => ({ precio: f.precio === null ? null : Number(f.precio), desde: String(f.vigente_desde).slice(0, 10), por: (f.por_nombre as string | null) ?? null })));
    const cambio = planearCambio(historial, desde, precio);
    if (cambio.tipo === "nada") return { historial };
    const { error } =
      cambio.tipo === "borrar"
        ? await supabase.from("fin_precios_tienda").delete().eq("sku_maestro_id", skuId).eq("tienda", tienda).eq("vigente_desde", desde)
        : await supabase
            .from("fin_precios_tienda")
            .upsert({ sku_maestro_id: skuId, tienda, vigente_desde: desde, precio: cambio.precio, por: acceso.usuario.id, por_nombre: quien(acceso.usuario), actualizado_en: new Date().toISOString() }, { onConflict: "sku_maestro_id,tienda,vigente_desde" });
    if (error) return { error: `No se pudo guardar: ${error.message}` };
    const nombre = TIENDAS_PRECIO.find((t) => t.id === tienda)!.etiqueta;
    const etiqueta = `Precio ${nombre} desde ${desde}`;
    const antes = precioVigente(historial, desde);
    const queda = aplicarCambio(historial, cambio, quien(acceso.usuario));
    const despues = precioVigente(queda, desde);
    await registrarAuditoria({
      accion: "precio_tienda_costos",
      entidad: "fin_costos_lotes",
      detalle: String(s.nombre),
      antes: { [etiqueta]: antes === null ? "—" : usd(antes) },
      despues: { [etiqueta]: despues === null ? "—" : usd(despues) },
    });
    revalidatePath("/costos-mercancia");
    return { historial: queda };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." };
  }
}

/**
 * Quita un producto de la hoja (duplicado, marca que ya no se trae, inventario mal cargado): sus filas salen de la hoja (no
 * se borran: se devuelven con «Volver a la hoja»), la sincronización con Compras no lo vuelve a traer y deja de salir en
 * «Con stock y sin costo». Si alguna fila llegó en un mes cerrado, solo un administrador lo quita.
 */
export async function quitarProductoDeHoja(skuId: string, motivo: unknown): Promise<{ error?: string; filas?: number }> {
  try {
    const acceso = await exigirHoja(true);
    if (!acceso.usuario) return { error: acceso.error ?? "Sin acceso." };
    if (typeof skuId !== "string" || !UUID.test(skuId)) return { error: "Producto no válido." };
    const texto = String(motivo ?? "").trim().slice(0, 300);
    if (texto.length < 3) return { error: "Escribe por qué se quita (por ejemplo: producto duplicado, ya no se trae)." };
    const supabase = createServiceClient();
    const { data: s } = await supabase.from("skus_maestros").select("id, numero, nombre").eq("id", skuId).maybeSingle();
    if (!s) return { error: "Ese producto no existe." };
    const { data: filas, error: errFilas } = await supabase.from("fin_costos_lotes").select("id, fecha_llegada").eq("sku_maestro_id", skuId).eq("en_hoja_costos", true);
    if (errFilas) return { error: SIN_MIGRACION_HOJA };
    for (const f of filas ?? []) {
      const bloqueo = await bloqueoPorCierre(f.fecha_llegada, acceso.usuario);
      if (bloqueo) return { error: bloqueo.replace("Esta compra llegó", "Una compra de este producto llegó") };
    }
    const { error } = await supabase
      .from("fin_costos_excluidos")
      .upsert({ sku_maestro_id: skuId, motivo: texto, por: acceso.usuario.id, por_nombre: quien(acceso.usuario), creado_en: new Date().toISOString() }, { onConflict: "sku_maestro_id" });
    if (error) return { error: SIN_MIGRACION_0995 };
    if (filas?.length) {
      const { error: e2 } = await supabase.from("fin_costos_lotes").update({ en_hoja_costos: false, excluido_en: new Date().toISOString() }).eq("sku_maestro_id", skuId).eq("en_hoja_costos", true);
      if (e2) return { error: `Se marcó, pero sus filas no salieron de la hoja: ${e2.message}` };
    }
    await registrarAuditoria({ accion: "quitar_producto_costos", entidad: "fin_costos_lotes", detalle: `#${String(s.numero ?? "").padStart(4, "0")} ${String(s.nombre)} · ${texto} · ${filas?.length ?? 0} filas` });
    revalidatePath("/costos-mercancia");
    return { filas: filas?.length ?? 0 };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo quitar." };
  }
}

/**
 * Quita una sola compra de la hoja (16 dic 2026, pedido de María José: duplicadas, «None» sin registro, un producto que la
 * carga inicial puso en una compra que no lo trajo). La fila no se borra: sale de la hoja con su motivo, «Traer compras»
 * no la vuelve a crear y se devuelve con «Volver a la hoja». Las demás compras del producto siguen.
 */
export async function quitarCompraDeHoja(id: string, motivo: unknown): Promise<{ error?: string }> {
  try {
    const acceso = await exigirHoja(true);
    if (!acceso.usuario) return { error: acceso.error ?? "Sin acceso." };
    const texto = String(motivo ?? "").trim().slice(0, 200);
    if (texto.length < 3) return { error: "Escribe por qué se quita (por ejemplo: compra duplicada, sin registro)." };
    const f = await filaDeHoja(id);
    if ("error" in f) return { error: f.error };
    if (f.fila.origen === "manual") return { error: "Una fila cargada a mano se quita con «Quitar esta fila»." };
    const cierre = await bloqueoPorCierre(f.fila.fecha_llegada, acceso.usuario);
    if (cierre) return { error: cierre };
    const { error } = await createServiceClient()
      .from("fin_costos_lotes")
      .update({ en_hoja_costos: false, excluido_en: new Date().toISOString(), estatus: `${PREFIJO_QUITADA}${texto}`, actualizado_en: new Date().toISOString() })
      .eq("id", id)
      .eq("en_hoja_costos", true);
    if (error) return { error: SIN_MIGRACION_0995 };
    await registrarAuditoria({
      accion: "quitar_compra_costos",
      entidad: "fin_costos_lotes",
      entidadId: id,
      detalle: [String(f.fila.producto), String(f.fila.linea), `${String(f.fila.cantidad)} u.`, texto].join(" · "),
    });
    revalidatePath("/costos-mercancia");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo quitar." };
  }
}

/** Devuelve a la hoja una compra quitada sola. Si su producto entero está quitado, se devuelve el producto. */
export async function devolverCompraAHoja(id: string): Promise<{ error?: string }> {
  try {
    const acceso = await exigirHoja(true);
    if (!acceso.usuario) return { error: acceso.error ?? "Sin acceso." };
    if (typeof id !== "string" || !UUID.test(id)) return { error: "Fila no válida." };
    const supabase = createServiceClient();
    const { data: f } = await supabase.from("fin_costos_lotes").select("id, producto, linea, origen, estatus, en_hoja_costos").eq("id", id).maybeSingle();
    if (!f || f.en_hoja_costos) return { error: "Esa compra no estaba quitada de la hoja." };
    const { error } = await supabase
      .from("fin_costos_lotes")
      .update({ en_hoja_costos: true, excluido_en: null, estatus: f.origen === ORIGEN_HOJA_COMPRAS ? "Completado" : null, actualizado_en: new Date().toISOString() })
      .eq("id", id);
    if (error) return { error: error.message };
    // Una fila de Compras vuelve con lo que diga hoy su compra.
    if (f.origen === ORIGEN_HOJA_COMPRAS) await sincronizarCostosCompras(supabase, hoyPanama());
    await registrarAuditoria({ accion: "devolver_compra_costos", entidad: "fin_costos_lotes", entidadId: id, detalle: `${String(f.producto)} · ${String(f.linea)} · volvió a la hoja` });
    revalidatePath("/costos-mercancia");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo devolver." };
  }
}

/** Devuelve a la hoja un producto quitado, con las filas que tenía. */
export async function devolverProductoAHoja(skuId: string): Promise<{ error?: string }> {
  try {
    const acceso = await exigirHoja(true);
    if (!acceso.usuario) return { error: acceso.error ?? "Sin acceso." };
    if (typeof skuId !== "string" || !UUID.test(skuId)) return { error: "Producto no válido." };
    const supabase = createServiceClient();
    const { data: ex, error } = await supabase.from("fin_costos_excluidos").select("motivo").eq("sku_maestro_id", skuId).maybeSingle();
    if (error) return { error: SIN_MIGRACION_0995 };
    if (!ex) return { error: "Ese producto no estaba quitado de la hoja." };
    // Las compras quitadas solas (con su motivo) se quedan fuera: se devuelven una por una.
    const { data: fuera } = await supabase.from("fin_costos_lotes").select("id, estatus").eq("sku_maestro_id", skuId).not("excluido_en", "is", null);
    const volver = (fuera ?? []).filter((r) => !String(r.estatus ?? "").startsWith(PREFIJO_QUITADA)).map((r) => String(r.id));
    if (volver.length) {
      const { error: e1 } = await supabase.from("fin_costos_lotes").update({ en_hoja_costos: true, excluido_en: null }).in("id", volver);
      if (e1) return { error: `No se pudieron devolver sus filas: ${e1.message}` };
    }
    await supabase.from("fin_costos_excluidos").delete().eq("sku_maestro_id", skuId);
    // Si tiene compras En Bodega o Completado que no estaban en la hoja, entran ahora.
    await sincronizarCostosCompras(supabase, hoyPanama());
    await registrarAuditoria({ accion: "devolver_producto_costos", entidad: "fin_costos_lotes", detalle: `Volvió a la hoja (estaba quitado: ${String(ex.motivo)})` });
    revalidatePath("/costos-mercancia");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo devolver." };
  }
}
