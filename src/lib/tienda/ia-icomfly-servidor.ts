// Vigila si la IA de iComfly se quedó sin créditos (30 dic 2026, pedido de Jhokser). El saldo del proveedor de IA (DeepSeek) es **uno solo para todas las tiendas**: cuando se acaba, se
// acaba en todas. Lo corre el cron de los chats de iComfly una vez por pasada: lee los errores del bot de cada tienda conectada (`get_bot_logs`, solo lectura), decide con `ia-icomfly.ts`
// y, si hay que avisar, deja **un solo** aviso en pantalla, solo para Jhokser, que lleva a «Por atender». Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { guardarEnLaBase, leerDeLaBase } from "@/lib/compartir-lectura-base";
import { RECIBEN_AVISOS_SEGURIDAD } from "@/lib/seguridad/avisos-seguridad-reglas";
import { herramientaIcomfly } from "./icomfly";
import { analizarLogs, decidirAviso, textoDelAviso, type EstadoDeIa } from "./ia-icomfly";

const PERSONAS_DE_AVISO = ["Jhokser"];
const UN_ANIO_MS = 365 * 24 * 3_600_000;
/** Un solo estado para todas las tiendas: el saldo es compartido. */
const CLAVE_ESTADO = "ia_icomfly|todas";

/** Los avisos salen solo para estas personas (y solo si siguen entre quienes reciben avisos del sistema). */
async function destinatarios(supabase: SupabaseClient): Promise<string[]> {
  const { data } = await supabase.from("perfiles").select("id, nombre").or(PERSONAS_DE_AVISO.map((n) => `nombre.ilike.${n}%`).join(",")).eq("activo", true);
  return (data ?? []).map((p) => p.id as string).filter((id) => RECIBEN_AVISOS_SEGURIDAD.has(id));
}

/**
 * Una pasada con todas las tiendas conectadas. Devuelve una línea corta para el registro del cron. Nunca lanza: un error de iComfly en una tienda solo se anota y no tapa a las demás.
 */
export async function vigilarIaDeIcomfly(supabase: SupabaseClient, tiendas: { id: string; nombre: string }[]): Promise<string> {
  try {
    const ahora = Date.now();
    // Solo errores y de las últimas horas; si iComfly no acepta el filtro, se pide sin él y el análisis mira el texto.
    const lecturas = await Promise.all(
      tiendas.map(async (t) => {
        let r = await herramientaIcomfly(supabase, t.id, "get_bot_logs", { dias: 1, limite: 30, solo_errores: true });
        if ("error" in r) r = await herramientaIcomfly(supabase, t.id, "get_bot_logs", { dias: 1, limite: 30 });
        return { tienda: t, analisis: "error" in r ? null : analizarLogs(r.datos, ahora), error: "error" in r ? r.error.replace(/\s+/g, " ").slice(0, 80) : null };
      }),
    );
    const leidas = lecturas.filter((l) => l.analisis);
    if (!leidas.length) return `no se pudo leer los errores del bot${lecturas[0]?.error ? `: ${lecturas[0].error}` : ""}`;
    const conSenal = leidas.filter((l) => l.analisis?.sinCreditos);
    const previo = await leerDeLaBase<EstadoDeIa>(supabase, CLAVE_ESTADO, UN_ANIO_MS);
    const d = decidirAviso(previo, conSenal.length > 0, ahora);
    await guardarEnLaBase(supabase, CLAVE_ESTADO, d.estado);
    if (d.avisar) {
      const ids = await destinatarios(supabase);
      const t = textoDelAviso(conSenal.map((l) => l.tienda.nombre), conSenal[0]?.analisis?.ejemplo ?? null);
      if (ids.length)
        await supabase.from("notificaciones_usuario").insert(
          ids.map((usuario_id) => ({ usuario_id, tipo: "ia_icomfly", titulo: t.titulo, texto: t.texto, href: `/tienda-pedidos/confirmacion/por-atender?tienda=${conSenal[0].tienda.id}`, autor_nombre: "Sistema" })),
        );
    }
    const sinLeer = lecturas.length - leidas.length;
    return `${d.avisar ? "SIN CRÉDITOS: aviso enviado" : conSenal.length ? "sin créditos (ya avisado)" : d.resuelto ? "volvió a responder" : "bien"} · vista en ${conSenal.length} de ${leidas.length} tiendas${sinLeer ? ` · ${sinLeer} sin leer` : ""}`;
  } catch (e) {
    return `error: ${e instanceof Error ? e.message.slice(0, 80) : "desconocido"}`;
  }
}
