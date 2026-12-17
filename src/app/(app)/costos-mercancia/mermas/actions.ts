"use server";

// Mermas y reclamos (migración 1035; regla de costeo del 16 dic 2026). Compras anota en qué quedó cada reclamo al
// proveedor; Administración aprueba las mermas y, al cierre, las pasa al libro: una línea por tienda que la asume y origen.
// Todas las acciones piden poder modificar Costos de producto, ver toda la empresa y Panamá. Devuelven el error como valor.

import { revalidatePath } from "next/cache";
import { hoyPanama } from "@/lib/af4/fecha";
import { dinero } from "@/lib/af4/formato";
import { registrarAuditoria } from "@/lib/auditoria";
import { cargarMermas, type CasoMerma } from "@/lib/finanzas/cargar-mermas";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { ORIGEN_LIBRO_MERMA, TIPO_MERMA, UNIDAD_DE_TIENDA, esResultadoReclamo, etiquetaOrigen, lineasParaLibro, numeroDiferencia, type Tienda } from "@/lib/wms/diferencias";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const usd = (v: number) => dinero(v, "USD", { decimales: 2 });
const idsValidos = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && UUID.test(x)))].slice(0, 500) : []);

async function exigirMermas() {
  const acceso = await exigirAcceso({ modulo: "costos-mercancia", escritura: true, todaLaEmpresa: true });
  if (!acceso.usuario) return { error: acceso.error ?? "Sin acceso." } as const;
  if (!puedeVerPais(acceso.usuario.paisesPermitidos, "PA")) return { error: "Las mermas son de Panamá y tu usuario no tiene ese país." } as const;
  return { usuario: acceso.usuario, quien: acceso.usuario.nombre || acceso.usuario.email } as const;
}

async function casosPorId(ids: string[]): Promise<{ casos: Map<string, CasoMerma> } | { error: string }> {
  const r = await cargarMermas(createServiceClient());
  if ("error" in r) return r;
  const pedidos = new Set(ids);
  return { casos: new Map(r.casos.filter((c) => pedidos.has(c.id)).map((c) => [c.id, c])) };
}

function refrescar() {
  revalidatePath("/costos-mercancia/mermas");
  revalidatePath("/inventario/defectuosos");
}

/** En qué quedó un reclamo al proveedor: repuso, descontó o no respondió (entonces pasa a merma). Vacío lo deja abierto otra vez. */
export async function anotarReclamo(id: string, resultado: unknown, nota: unknown): Promise<{ error?: string }> {
  try {
    const a = await exigirMermas();
    if ("error" in a) return { error: a.error };
    if (typeof id !== "string" || !UUID.test(id)) return { error: "Registro no válido." };
    const valor = resultado === "" || resultado === null ? null : resultado;
    if (valor !== null && !esResultadoReclamo(valor)) return { error: "Elige en qué quedó el reclamo." };
    const r = await casosPorId([id]);
    if ("error" in r) return r;
    const c = r.casos.get(id);
    if (!c) return { error: "Ese registro ya no existe." };
    if (c.tratamiento !== "reclamo") return { error: "Ese caso no alcanza los mínimos para reclamar al proveedor." };
    if (c.aprobadaPor || c.movimientoId) return { error: "Ya se aprobó como merma: quita la aprobación antes de cambiar el reclamo." };
    const texto = typeof nota === "string" ? nota.replace(/\s+/g, " ").trim().slice(0, 600) : "";
    const { error } = await createServiceClient()
      .from("wms_diferencias")
      .update({ reclamo_resultado: valor, reclamo_nota: texto || null, reclamo_por_nombre: valor ? a.quien : null, reclamo_en: valor ? new Date().toISOString() : null })
      .eq("id", id);
    if (error) return { error: "No se pudo guardar el reclamo." };
    await registrarAuditoria({
      accion: "reclamo_diferencia_bodega",
      entidad: "wms_diferencias",
      entidadId: id,
      detalle: `${numeroDiferencia(c.numero)} · ${c.producto}${texto ? ` · ${texto}` : ""}`,
      antes: { Reclamo: c.reclamoResultado ?? "abierto" },
      despues: { Reclamo: valor ?? "abierto" },
    });
    refrescar();
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." };
  }
}

/** Aprueba (o devuelve a «por aprobar») mermas. Al aprobar queda guardado el costo por unidad con el que se aprobó. */
export async function aprobarMermas(ids: unknown, aprobar: boolean): Promise<{ error?: string; hechas?: number }> {
  try {
    const a = await exigirMermas();
    if ("error" in a) return { error: a.error };
    const lista = idsValidos(ids);
    if (!lista.length) return { error: "Elige al menos una merma." };
    const r = await casosPorId(lista);
    if ("error" in r) return r;
    const supabase = createServiceClient();
    let hechas = 0;
    for (const c of r.casos.values()) {
      if (aprobar ? c.estado !== "merma_por_aprobar" : c.estado !== "merma_aprobada") continue;
      if (aprobar && !(c.costo && c.costo > 0)) return { error: `${numeroDiferencia(c.numero)} no tiene costo: carga el costo del producto en Costos de producto antes de aprobarla.` };
      const { error } = await supabase
        .from("wms_diferencias")
        .update(
          aprobar
            ? { merma_aprobada_en: new Date().toISOString(), merma_aprobada_por: a.usuario.id, merma_aprobada_por_nombre: a.quien, costo_unitario: c.costo }
            : { merma_aprobada_en: null, merma_aprobada_por: null, merma_aprobada_por_nombre: null, costo_unitario: null },
        )
        .eq("id", c.id)
        .is("movimiento_id", null);
      if (error) return { error: "No se pudo guardar la aprobación." };
      hechas++;
      await registrarAuditoria({
        accion: "aprobar_merma_bodega",
        entidad: "wms_diferencias",
        entidadId: c.id,
        detalle: `${numeroDiferencia(c.numero)} · ${c.producto} · ${c.unidades} u.${c.monto ? ` · ${usd(c.monto)}` : ""}`,
        antes: { Merma: aprobar ? "Por aprobar" : "Aprobada" },
        despues: { Merma: aprobar ? "Aprobada" : "Por aprobar" },
      });
    }
    if (!hechas) return { error: aprobar ? "Ninguna de las elegidas está por aprobar." : "Ninguna de las elegidas está aprobada y fuera del libro." };
    refrescar();
    return { hechas };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." };
  }
}

/** Marca lo de Clicksi como cobrado en su factura del mes (o lo devuelve a por cobrar). */
export async function marcarCobradoClicksi(ids: unknown, cobrado: boolean): Promise<{ error?: string; hechas?: number }> {
  try {
    const a = await exigirMermas();
    if ("error" in a) return { error: a.error };
    const lista = idsValidos(ids);
    const r = await casosPorId(lista);
    if ("error" in r) return r;
    const validos = [...r.casos.values()].filter((c) => (cobrado ? c.estado === "por_cobrar" : c.estado === "cobrado"));
    if (!validos.length) return { error: "Ninguno de los elegidos está por cobrar a Clicksi." };
    const { error } = await createServiceClient()
      .from("wms_diferencias")
      .update({ cobrado_en: cobrado ? new Date().toISOString() : null, cobrado_por_nombre: cobrado ? a.quien : null })
      .in("id", validos.map((c) => c.id));
    if (error) return { error: "No se pudo guardar." };
    await registrarAuditoria({
      accion: "cobrar_clicksi_diferencia",
      entidad: "wms_diferencias",
      detalle: `${cobrado ? "Cobrado a Clicksi" : "Devuelto a por cobrar"}: ${validos.map((c) => numeroDiferencia(c.numero)).join(", ")} · ${usd(validos.reduce((t, c) => t + (c.monto ?? 0), 0))}`.slice(0, 500),
    });
    refrescar();
    return { hechas: validos.length };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." };
  }
}

/**
 * Pasa al libro las mermas aprobadas elegidas: una línea por mes, tienda que la asume y origen, tipo «Merma y faltantes de
 * inventario», en el EERR y fuera del flujo, con la fecha de la última llegada (o registro) del grupo. Cada registro queda
 * «En libro», enlazado a su línea. Lo de Clicksi no va: se le cobra en su factura. Pide además poder modificar el Libro.
 */
export async function pasarMermasAlLibro(ids: unknown): Promise<{ error?: string; lineas?: number; total?: number }> {
  try {
    const a = await exigirMermas();
    if ("error" in a) return { error: a.error };
    const libro = await exigirAcceso({ modulo: "libro-movimientos", escritura: true, todaLaEmpresa: true });
    if (!libro.usuario) return { error: "Para pasar las mermas al libro necesitas poder modificar el Libro de movimientos." };
    const lista = idsValidos(ids);
    if (!lista.length) return { error: "Elige al menos una merma aprobada." };
    const r = await casosPorId(lista);
    if ("error" in r) return r;
    const aprobadas = [...r.casos.values()].filter((c) => c.estado === "merma_aprobada" && c.asume !== "Clicksi" && c.costo && c.costo > 0);
    if (!aprobadas.length) return { error: "Ninguna de las elegidas está aprobada y pendiente de pasar al libro." };
    const lineas = lineasParaLibro(aprobadas.map((c) => ({ id: c.id, numero: c.numero, fecha: c.fecha, origen: c.origen, asume: c.asume, unidades: c.unidades, costo: c.costo as number })));

    const supabase = createServiceClient();
    const nombresUnidad = [...new Set(lineas.flatMap((l) => UNIDAD_DE_TIENDA[l.asume as Exclude<Tienda, "Clicksi">]))];
    const [tipo, unidades, cuenta] = await Promise.all([
      supabase.from("fin_tipos").select("id").eq("nombre", TIPO_MERMA).maybeSingle(),
      supabase.from("fin_unidades").select("id, nombre").in("nombre", nombresUnidad),
      supabase.from("fin_cuentas").select("id").eq("nombre", "MANUAL").limit(1).maybeSingle(),
    ]);
    if (!tipo.data?.id) return { error: `No existe el tipo «${TIPO_MERMA}» en el libro (migración 0935).` };
    const unidadDe = (t: Tienda) => {
      for (const n of UNIDAD_DE_TIENDA[t as Exclude<Tienda, "Clicksi">] ?? []) {
        const u = (unidades.data ?? []).find((x) => x.nombre === n);
        if (u) return u;
      }
      return null;
    };
    const sinUnidad = lineas.find((l) => !unidadDe(l.asume));
    if (sinUnidad) return { error: `No encontré en el libro la tienda ${sinUnidad.asume}. No se pasó nada.` };

    let total = 0;
    let hechas = 0;
    for (const l of lineas) {
      const u = unidadDe(l.asume)!;
      const { data: mov, error } = await supabase
        .from("fin_movimientos")
        .insert({
          periodo: l.periodo,
          fecha_registro: hoyPanama(),
          fecha_servicio: l.fecha,
          unidad_id: u.id,
          tipo_id: tipo.data.id,
          descripcion: l.descripcion,
          monto: l.monto,
          en_eerr: true,
          en_flujo: false,
          cuenta_id: cuenta.data?.id ?? null,
          origen: ORIGEN_LIBRO_MERMA,
          origen_clave: `merma-bodega:${crypto.randomUUID()}`,
          creado_por: a.usuario.id,
        })
        .select("id")
        .maybeSingle();
      if (error || !mov) {
        const cerrado = error?.message.includes("está cerrado");
        return { error: `${cerrado ? error!.message : "No se pudo guardar en el libro."}${hechas ? ` Ya pasaron ${hechas} de ${lineas.length} líneas; las demás siguen aprobadas.` : ""}` };
      }
      const { error: e2 } = await supabase.from("wms_diferencias").update({ movimiento_id: mov.id, en_libro_en: new Date().toISOString() }).in("id", l.ids);
      if (e2) return { error: `Se creó la línea de ${u.nombre} en el libro, pero no se pudieron marcar sus registros: avisa a técnica (${l.descripcion.slice(0, 80)}).` };
      await registrarAuditoria({
        accion: "merma_bodega_al_libro",
        entidad: "fin_movimientos",
        entidadId: mov.id as string,
        detalle: `${u.nombre} · ${etiquetaOrigen(l.origen)} · ${l.periodo.slice(0, 7)} · ${usd(l.monto)} · ${l.ids.length} registros`,
      });
      total += l.monto;
      hechas++;
    }
    refrescar();
    revalidatePath("/libro-movimientos", "layout");
    revalidatePath("/estado-resultados");
    return { lineas: hechas, total: Math.round(total * 100) / 100 };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudieron pasar las mermas al libro." };
  }
}

/**
 * Saca del libro una línea de mermas pasada por error: borra el movimiento y sus registros vuelven a «Merma aprobada».
 * El libro lo rechaza si el mes está cerrado; una línea ya conciliada con el banco no se toca.
 */
export async function quitarMermaDelLibro(movimientoId: string): Promise<{ error?: string }> {
  try {
    const a = await exigirMermas();
    if ("error" in a) return { error: a.error };
    const libro = await exigirAcceso({ modulo: "libro-movimientos", escritura: true, todaLaEmpresa: true });
    if (!libro.usuario) return { error: "Necesitas poder modificar el Libro de movimientos." };
    if (typeof movimientoId !== "string" || !UUID.test(movimientoId)) return { error: "Línea no válida." };
    const supabase = createServiceClient();
    const { data: mov } = await supabase.from("fin_movimientos").select("id, origen, descripcion, monto").eq("id", movimientoId).maybeSingle();
    if (mov && mov.origen !== ORIGEN_LIBRO_MERMA) return { error: "Esa línea del libro no es de mermas de bodega." };
    if (mov) {
      const { count } = await supabase.from("conc_pares").select("id", { count: "exact", head: true }).eq("movimiento_id", movimientoId);
      if ((count ?? 0) > 0) return { error: "Esa línea ya está conciliada con el banco: vuélvela a pendiente en Conciliación antes de quitarla." };
      const { error } = await supabase.from("fin_movimientos").delete().eq("id", movimientoId);
      if (error) return { error: error.message.includes("está cerrado") ? error.message : "No se pudo quitar la línea del libro." };
    }
    const { error: e2 } = await supabase.from("wms_diferencias").update({ movimiento_id: null, en_libro_en: null }).eq("movimiento_id", movimientoId);
    if (e2) return { error: "La línea se quitó del libro, pero sus registros no se pudieron devolver: avisa a técnica." };
    await registrarAuditoria({ accion: "merma_bodega_fuera_del_libro", entidad: "fin_movimientos", entidadId: movimientoId, detalle: mov ? `${String(mov.descripcion).slice(0, 200)} · ${usd(Number(mov.monto))}` : "La línea ya no estaba en el libro" });
    refrescar();
    revalidatePath("/libro-movimientos", "layout");
    revalidatePath("/estado-resultados");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo quitar del libro." };
  }
}
