// Leer en Monday solo el tablero de un delivery (30 dic 2026), para el botón «Actualizar» de su app: la lectura de todos es cada 30 minutos
// (`/api/cron/monday-seguido`) y él necesita ver ya lo que le acaban de cargar. Monday solo se lee. Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { diaEnPanama } from "@/lib/dia-panama";
import { sincronizarTablerosExtra } from "./tableros-extra";
import { ENFRIAMIENTO_REPARTIDOR_MS, porLeer, tablerosDelRepartidor, type TableroRegistrado } from "./tableros-repartidor";

const NO_SE_PUDO = "No se pudo leer Monday: ves lo último guardado.";

export async function leerMondayDelRepartidor(supabase: SupabaseClient, couriers: readonly string[], ahora: number = Date.now()): Promise<{ leido: boolean } | { error: string }> {
  try {
    const desde = new Date(Date.parse(`${diaEnPanama()}T12:00:00Z`) - 14 * 86_400_000).toISOString().slice(0, 10);
    const [registrados, filas] = await Promise.all([
      supabase.from("mon_tableros_extra").select("tablero_id, nombre, prueba, ultima_lectura").eq("activo", true).eq("clase", "despachos"),
      supabase.from("mon_despachos").select("tablero_id").eq("clase", "ciudad").in("courier", [...couriers]).gte("fecha_despacho", desde).order("fecha_despacho", { ascending: false }).limit(300),
    ]);
    if (registrados.error) return { error: NO_SE_PUDO };
    const conFilas = new Set(((filas.data ?? []) as { tablero_id: string | null }[]).map((f) => String(f.tablero_id ?? "")));
    const suyos = porLeer(tablerosDelRepartidor((registrados.data ?? []) as TableroRegistrado[], couriers, conFilas), ahora);
    // Se aparta antes de leer: si abre la app en dos celulares, o entra a la vez la lectura de todos, Monday se lee una sola vez.
    const vence = new Date(ahora - ENFRIAMIENTO_REPARTIDOR_MS).toISOString();
    const apartados: string[] = [];
    for (const t of suyos) {
      const { data } = await supabase
        .from("mon_tableros_extra")
        .update({ ultima_lectura: new Date(ahora).toISOString() })
        .eq("tablero_id", t.tablero_id)
        .or(`ultima_lectura.is.null,ultima_lectura.lte.${vence}`)
        .select("tablero_id");
      if (data?.length) apartados.push(t.tablero_id);
    }
    if (!apartados.length) return { leido: false };
    await sincronizarTablerosExtra(supabase, Date.now() + 20_000, apartados);
    const { data: conError } = await supabase.from("mon_tableros_extra").select("tablero_id").in("tablero_id", apartados).not("ultimo_error", "is", null).limit(1);
    return conError?.length ? { error: NO_SE_PUDO } : { leido: true };
  } catch (e) {
    console.info(`[repartidor] no se pudo leer su tablero de Monday: ${e instanceof Error ? e.message : String(e)}`);
    return { error: NO_SE_PUDO };
  }
}
