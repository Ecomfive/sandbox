// Lectura de lo que funciona en ventas para Test (23 dic 2026). Solo servidor. Lee el análisis que Anuncios Meta ya deja guardado y el historial de los tests terminados; no calcula
// nada nuevo ni gasta crédito de IA.

import type { SupabaseClient } from "@supabase/supabase-js";
import { leerAnalisisGuardado } from "@/lib/meta-ads/analisis-guardado";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { historialDeTests, senalesDeVentas, type HistorialTests, type SenalesDeVentas } from "./senales-ventas";

/** Los tests ya terminados del país (winners y fallidos), resumidos. Null si no hay ninguno o no se pudo leer. */
async function cargarHistorialDeTests(supabase: SupabaseClient, paisId: string): Promise<HistorialTests | null> {
  const { data, error } = await traerTodasConError<{ nombre: string; categoria: string | null; angulo_venta: string | null; estado: string }>((desde, hasta) =>
    supabase.from("wms_productos_test").select("nombre, categoria, angulo_venta, estado").eq("pais_id", paisId).in("estado", ["winner", "enviado_a_compras", "fallido"]).range(desde, hasta),
  );
  return error || !data ? null : historialDeTests(data);
}

/**
 * Lo que vende hoy según el último análisis de campañas del país, junto con lo que han dado los tests anteriores. Null si no hay ni una cosa ni la otra; sin análisis de campañas
 * pero con tests, solo trae el historial de tests.
 */
export async function cargarSenalesDeVentas(supabase: SupabaseClient, paisId: string): Promise<SenalesDeVentas | null> {
  const [guardado, tests] = await Promise.all([leerAnalisisGuardado(supabase, paisId).catch(() => null), cargarHistorialDeTests(supabase, paisId).catch(() => null)]);
  if (guardado) return { ...senalesDeVentas(guardado), tests };
  return tests ? { generadoEn: null, periodo: null, tests, angulos: [], ganchos: [], formatos: [], productos: [], productosApagados: [], tiposHistorial: [], tipos: [], resumenPorTipo: [], porTipo: [] } : null;
}
