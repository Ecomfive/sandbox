"use server";

import { revalidatePath } from "next/cache";
import { requireModuloEscritura } from "@/lib/auth";
import { registrarAuditoria } from "@/lib/auditoria";
import { createServiceClient } from "@/lib/supabase/server";
import { cerrarLotes, guardarLotes, guardarMapeo, validarLote, validarMapeo } from "@/lib/finanzas/guardar-costos";
import { origenDeArchivo } from "@/lib/finanzas/guardar-libro";
import type { LoteCosto, MapeoDropi } from "@/lib/finanzas/costos-excel";
import { sinAccesoTodaLaEmpresa } from "@/lib/finanzas/acceso-tienda";

const MODULO = "costos-mercancia";
const IMPORTAR_DESACTIVADO = true;
const CLAVE = /^[0-9a-f]{24}#\d{1,5}$/;

/** Guarda un lote de filas de costo (≤ 400). */
export async function importarLotesCosto(archivo: string, filas: unknown[]): Promise<{ error: string } | { guardados: number; rechazados: number }> {
  try {
    await requireModuloEscritura(MODULO);
    // Desde la hoja de Costos de producto (0992, pedido de María José) los costos no se importan de Excel: el Excel queda
    // como histórico y cada costo se carga en la hoja (o «Agregar a mano»).
    if (IMPORTAR_DESACTIVADO) return { error: "Los costos ya no se importan desde Excel: se cargan en Finanzas › Costos de producto." };
    if (!Array.isArray(filas) || !filas.length || filas.length > 400) return { error: "Lote inválido." };
    const buenos = filas.map(validarLote).filter((l): l is LoteCosto => l !== null);
    const guardados = await guardarLotes(createServiceClient(), origenDeArchivo(String(archivo ?? "")), buenos);
    return { guardados, rechazados: filas.length - buenos.length };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo guardar." };
  }
}

/** Cierra la importación: borra lotes de cada hoja que ya no están, guarda el mapeo y deja la auditoría. */
export async function terminarImportacionCostos(
  archivo: string,
  porHoja: Record<string, string[]>,
  mapeo: unknown[],
): Promise<{ error: string } | { borrados: number; mapeos: number }> {
  try {
    await requireModuloEscritura(MODULO);
    const origen = origenDeArchivo(String(archivo ?? ""));
    const supabase = createServiceClient();
    let borrados = 0;
    let total = 0;
    for (const [hoja, claves] of Object.entries(porHoja ?? {}).slice(0, 10)) {
      const validas = new Set((Array.isArray(claves) ? claves : []).filter((c) => typeof c === "string" && CLAVE.test(c)));
      total += validas.size;
      if (validas.size) borrados += await cerrarLotes(supabase, origen, String(hoja).slice(0, 80), validas);
    }
    const filasMapeo = (Array.isArray(mapeo) ? mapeo : []).slice(0, 5000).map(validarMapeo).filter((m): m is MapeoDropi => m !== null);
    const mapeos = await guardarMapeo(supabase, filasMapeo);
    await registrarAuditoria({ accion: "importar_costos", entidad: "fin_costos_lotes", detalle: `${origen}: ${total} lotes, ${borrados} borrados, ${mapeos} mapeos` });
    revalidatePath("/costos-mercancia", "layout");
    return { borrados, mapeos };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo terminar la importación." };
  }
}

/**
 * Cómo se calcula el costo vigente (mejora 32, migración 0987): «ultimo» = el lote más reciente; «promedio» = promedio
 * ponderado por unidades de los lotes de los 12 meses anteriores al más reciente. Cambia el costo de todo lo que lo usa
 * (margen por producto, ventas, inventario), así que pide ver toda la empresa.
 */
export async function cambiarMetodoCosto(metodo: string): Promise<{ error?: string }> {
  try {
    const usuario = await requireModuloEscritura(MODULO);
    if (metodo !== "ultimo" && metodo !== "promedio") return { error: "Método inválido." };
    const acceso = await sinAccesoTodaLaEmpresa();
    if (acceso) return { error: acceso };
    const supabase = createServiceClient();
    const { data: antes, error: ea } = await supabase.from("fin_config").select("valor").eq("clave", "costo_metodo").maybeSingle();
    if (ea) return { error: "No se pudo leer el ajuste." };
    if (!antes) return { error: "Falta correr la migración 0987 en Supabase." };
    const { error } = await supabase.from("fin_config").update({ valor: metodo, actualizado_por: usuario.id, actualizado_en: new Date().toISOString() }).eq("clave", "costo_metodo");
    if (error) return { error: error.message };
    const nombre = (m: unknown) => (m === "promedio" ? "Promedio ponderado (12 meses)" : "Último lote");
    await registrarAuditoria({ accion: "metodo_costo", entidad: "fin_config", antes: { "Costo vigente": nombre(antes.valor) }, despues: { "Costo vigente": nombre(metodo) } });
    revalidatePath("/costos-mercancia", "layout");
    revalidatePath("/rentabilidad", "layout");
    revalidatePath("/estado-resultados");
    return {};
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo cambiar el método." };
  }
}
