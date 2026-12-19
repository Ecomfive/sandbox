import type { SupabaseClient } from "@supabase/supabase-js";
import { desfaseDeZona, emparejarLlamadas, filasHistorial, textoZadarma } from "./historial";
import { apiZadarma, type CuentaZadarma } from "./zadarma";

// Completa las llamadas del sistema con el historial de Zadarma (19 dic 2026). Zadarma deja pedir su historial pocas veces por minuto: se pide como mucho una vez por minuto por
// país, y solo si hay llamadas de los últimos 3 días sin completar.

export const SIN_MIGRACION_LLAMADAS = "Falta correr la migración 1056 (registro de llamadas) en Supabase.";
export const faltaTablaLlamadas = (m: string | undefined) => /ven_llamadas|schema cache|does not exist/i.test(m ?? "");

const ultimaVez = new Map<string, number>();

export async function completarLlamadas(supabase: SupabaseClient, cuenta: CuentaZadarma): Promise<void> {
  const ahora = Date.now();
  if (ahora - (ultimaVez.get(cuenta.pais) ?? 0) < 60000) return;
  const { data } = await supabase
    .from("ven_llamadas")
    .select("id, telefono, solicitada_en")
    .eq("pais_codigo", cuenta.pais)
    .eq("estado", "solicitada")
    .is("zadarma_id", null)
    .gte("solicitada_en", new Date(ahora - 3 * 86400000).toISOString())
    .lte("solicitada_en", new Date(ahora - 20000).toISOString())
    .limit(300);
  const pendientes = (data ?? []).map((l) => ({ id: l.id as string, telefono: String(l.telefono ?? ""), solicitadaMs: Date.parse(l.solicitada_en as string) }));
  if (!pendientes.length) return;
  ultimaVez.set(cuenta.pais, ahora);
  try {
    const zona = await apiZadarma<{ unixtime?: number; datetime?: string }>(cuenta, "/v1/info/timezone/").catch(() => null);
    const desfase = desfaseDeZona(zona);
    const desde = Math.min(...pendientes.map((p) => p.solicitadaMs)) - 5 * 60000;
    const r = await apiZadarma<{ stats?: unknown[] }>(cuenta, "/v1/statistics/", { start: textoZadarma(desde, desfase), end: textoZadarma(ahora + 5 * 60000, desfase) });
    const filas = filasHistorial(r.stats ?? [], desfase);
    const pares = emparejarLlamadas(pendientes, filas);
    const momento = new Date().toISOString();
    await Promise.all(
      [...pares].map(([id, f]) =>
        supabase
          .from("ven_llamadas")
          .update({ zadarma_id: f.id, inicio: new Date(f.inicio).toISOString(), duracion: f.duracion, disposicion: f.disposicion, costo: f.costo, sincronizada_en: momento })
          .eq("id", id),
      ),
    );
  } catch {
    // Sin historial esta vez (límite de Zadarma u otra cosa): se completa en la próxima.
  }
}
