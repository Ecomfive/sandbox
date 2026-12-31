import type { SupabaseClient } from "@supabase/supabase-js";
import { diaEnPanama } from "@/lib/dia-panama";
import { archivarBorradosEnMonday } from "@/lib/monday/borrados";
import { enlazarSinPedido, sincronizarMonday } from "@/lib/monday/sincronizar";
import { sincronizarTablerosExtra } from "@/lib/monday/tableros-extra";
import { actualizarEntregas, completarDatosEntrega } from "@/lib/tienda/actualizar-entregas";

// Leer Monday ahora, a pedido de quien lo necesita (Pedidos de tienda, Envíos Delivery, Devoluciones). Monday se lee solo cada 30 minutos (`/api/cron/monday-seguido`); esto
// es el botón «Actualizar Monday» para no esperar. Quien lo llama revisa antes sus permisos.

const ENFRIAMIENTO_MS = 2 * 60_000;
let ultimaSyncMonday = 0;
const CLAVE_MANUAL = "monday_lectura_manual";

export type ResultadoMonday = { ok: true; texto: string; leido: boolean } | { error: string };

/** Sincroniza Monday desde la nube (con enfriamiento de 2 minutos por servidor) y actualiza las entregas. `leido` = si de verdad se leyó (no se esperó el enfriamiento). */
export async function actualizarMondayAhora(supabase: SupabaseClient, ahora: number = Date.now()): Promise<ResultadoMonday> {
  if (ahora - ultimaSyncMonday < ENFRIAMIENTO_MS) {
    const seg = Math.max(1, Math.ceil((ENFRIAMIENTO_MS - (ahora - ultimaSyncMonday)) / 1000));
    return { ok: true, leido: false, texto: `Monday ya se actualizó hace menos de 2 minutos (espera ${seg} s para volver a consultar).` };
  }
  ultimaSyncMonday = ahora;
  const limite = Date.now() + 25_000;
  try {
    const r = await sincronizarMonday(supabase, limite, null);
    if (!r.pendiente) {
      await sincronizarTablerosExtra(supabase, limite).catch(() => "");
      // Lo que en Monday se borró, se unió o se archivó sin cerrar (31 dic 2026: el botón también lo revisa, no solo la tarea de cada 30 minutos). Con su propio tiempo:
      // leer los tableros se comía los 25 s y la revisión no llegaba a correr.
      await archivarBorradosEnMonday(supabase, Math.max(limite, Date.now() + 10_000), diaEnPanama(ahora)).catch(() => "");
      await enlazarSinPedido(supabase).catch(() => 0);
      await actualizarEntregas(supabase, "Pedidos de tienda", Math.max(limite, Date.now() + 8_000)).catch(() => null);
      if (Date.now() < limite + 4_000) await completarDatosEntrega(supabase, Math.max(limite, Date.now() + 4_000)).catch(() => 0);
    }
    // Para decir «última lectura» aunque la tarea programada no sea la que leyó.
    await supabase.from("ven_config").upsert({ clave: CLAVE_MANUAL, valor: { en: new Date().toISOString() }, actualizado_en: new Date().toISOString() }, { onConflict: "clave" });
    return { ok: true, leido: true, texto: r.pendiente ? "Monday actualizado parcialmente (el resto sigue en la próxima lectura)." : "Monday actualizado." };
  } catch (e) {
    ultimaSyncMonday = 0;
    return { error: e instanceof Error ? e.message : "No se pudo actualizar Monday." };
  }
}

/** Cuándo se leyó Monday por última vez (la tarea programada o el botón), en ISO; null si no hay registro. */
export async function ultimaLecturaMonday(supabase: SupabaseClient): Promise<string | null> {
  const [tarea, manual] = await Promise.all([
    supabase.from("fin_tareas_ejecuciones").select("fin").eq("tarea", "monday").eq("ok", true).not("fin", "is", null).order("fin", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("ven_config").select("valor").eq("clave", CLAVE_MANUAL).maybeSingle(),
  ]);
  const a = typeof tarea.data?.fin === "string" ? Date.parse(tarea.data.fin) : NaN;
  const valor = manual.data?.valor as { en?: unknown } | null | undefined;
  const b = typeof valor?.en === "string" ? Date.parse(valor.en) : NaN;
  const mayor = Math.max(Number.isFinite(a) ? a : -Infinity, Number.isFinite(b) ? b : -Infinity);
  return Number.isFinite(mayor) ? new Date(mayor).toISOString() : null;
}
