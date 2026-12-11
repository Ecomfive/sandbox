"use server";

// Libro › Borrados (10 dic 2026): devolver al libro un movimiento borrado. Devuelve el error como valor.

import { revalidatePath } from "next/cache";
import { requireModuloEscritura } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/auditoria";
import { createServiceClient } from "@/lib/supabase/server";
import { errorAlRestaurar, filaParaRestaurar, motivoNoRestaura } from "@/lib/finanzas/borrados";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { mesesCerrados } from "@/lib/finanzas/guardar-libro";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";

const MODULO = "libro-movimientos";
const usd = (v: number) => `US$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Devuelve al libro un movimiento borrado, con su mismo id y sus mismos datos. No toca nada más. */
export async function restaurarBorrado(id: number): Promise<{ error?: string }> {
  try {
    await requireModuloEscritura(MODULO);
    if (!Number.isInteger(id) || id <= 0) return { error: "Registro inválido." };
    const supabase = createServiceClient();
    const { data: b, error } = await supabase.from("fin_movimientos_borrados").select("id, movimiento_id, fila").eq("id", id).maybeSingle();
    if (error) return { error: "No se pudo leer el registro de borrados (¿falta la migración 1001?)." };
    if (!b) return { error: "Ese registro ya no existe." };
    const fila = filaParaRestaurar(b.fila);
    if (!fila) return { error: "El registro no guardó la fila completa: no se puede devolver." };
    const permitidas = await cargarTiendasPermitidas();
    if (permitidas && !puedeVerUnidad(permitidas, fila.unidad_id as string)) return { error: "Ese movimiento es de una tienda que no puedes ver." };
    const clave = typeof fila.origen_clave === "string" ? fila.origen_clave : null;
    const [vivo, conClave, cerrados] = await Promise.all([
      supabase.from("fin_movimientos").select("id").eq("id", b.movimiento_id as string).maybeSingle(),
      clave ? supabase.from("fin_movimientos").select("id").eq("origen_clave", clave).maybeSingle() : Promise.resolve({ data: null }),
      mesesCerrados(supabase),
    ]);
    const motivo = motivoNoRestaura(
      { movimientoId: b.movimiento_id as string, periodo: String(fila.periodo), origenClave: clave },
      new Set(vivo.data ? [b.movimiento_id as string] : []),
      new Set(conClave.data && clave ? [clave] : []),
      cerrados,
    );
    if (motivo) return { error: motivo };
    const insertado = await supabase.from("fin_movimientos").insert(fila);
    if (insertado.error) return { error: errorAlRestaurar(insertado.error.message) };
    await registrarAuditoria({
      accion: "restaurar_borrado_libro",
      entidad: "fin_movimientos",
      entidadId: b.movimiento_id as string,
      detalle: `${String(fila.descripcion ?? "")} · ${usd(Number(fila.monto))} (${String(fila.periodo).slice(0, 7)})`.slice(0, 500),
    });
    revalidatePath("/libro-movimientos", "layout");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo devolver." };
  }
}
