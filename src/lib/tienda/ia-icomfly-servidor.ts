// Vigila si la IA de iComfly se quedó sin créditos (30 dic 2026, pedido de Jhokser). El saldo del proveedor de IA (DeepSeek) es **uno solo para todas las tiendas**: cuando se acaba, se
// acaba en todas. Lo corre el cron de los chats de iComfly una vez por pasada: lee los errores del bot de cada tienda conectada (`get_bot_logs`, solo lectura), decide con `ia-icomfly.ts`
// y, si hay que avisar, deja **un solo** aviso en pantalla, solo para Jhokser, que lleva a «Por atender». Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { guardarEnLaBase, leerDeLaBase } from "@/lib/compartir-lectura-base";
import { RECIBEN_AVISOS_SEGURIDAD } from "@/lib/seguridad/avisos-seguridad-reglas";
import { herramientaIcomfly } from "./icomfly";
import { analizarLogs, decidirAviso, textoDelAviso, textoDelAvisoDeSaldo, type EstadoDeIa, type NivelDeIa } from "./ia-icomfly";
import { leerSaldoDeepseek } from "./saldo-deepseek";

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
    // El saldo de DeepSeek (si hay llave) es la señal más directa: avisa antes de que se acabe y no depende de lo que anote iComfly.
    const lectura = await leerSaldoDeepseek();
    const saldo = lectura.estado === "ok" ? lectura.saldo : null;
    const saldoNota = lectura.estado === "ok" ? `saldo ${lectura.saldo.texto}` : lectura.estado === "error" ? `saldo: ${lectura.motivo}` : "sin llave de DeepSeek";
    if (!leidas.length && !saldo) return `no se pudo leer los errores del bot${lecturas[0]?.error ? `: ${lecturas[0].error}` : ""} · ${saldoNota}`;
    const conSenal = leidas.filter((l) => l.analisis?.sinCreditos);
    const nivel: NivelDeIa | null = conSenal.length > 0 || saldo?.nivel === "agotado" ? "agotado" : saldo?.nivel === "bajo" ? "bajo" : null;
    const previo = await leerDeLaBase<EstadoDeIa>(supabase, CLAVE_ESTADO, UN_ANIO_MS);
    const d = decidirAviso(previo, nivel !== null, ahora, nivel ?? "agotado");
    await guardarEnLaBase(supabase, CLAVE_ESTADO, d.estado);
    if (d.avisar && nivel) {
      const ids = await destinatarios(supabase);
      // Si lo dice el saldo, el texto es del saldo; si solo lo dicen los errores del bot, el de los errores.
      const t = saldo && (saldo.nivel === "agotado" || saldo.nivel === "bajo") ? textoDelAvisoDeSaldo(saldo) : textoDelAviso(conSenal.map((l) => l.tienda.nombre), conSenal[0]?.analisis?.ejemplo ?? null);
      const tienda = conSenal[0]?.tienda ?? tiendas[0];
      if (ids.length)
        await supabase.from("notificaciones_usuario").insert(
          ids.map((usuario_id) => ({ usuario_id, tipo: "ia_icomfly", titulo: t.titulo, texto: t.texto, href: tienda ? `/tienda-pedidos/confirmacion/por-atender?tienda=${tienda.id}` : "/tienda-pedidos/confirmacion/por-atender", autor_nombre: "Sistema" })),
        );
    }
    const sinLeer = lecturas.length - leidas.length;
    const estado = d.avisar && nivel ? (nivel === "bajo" ? "POCOS CRÉDITOS: aviso enviado" : "SIN CRÉDITOS: aviso enviado") : nivel ? `${nivel === "bajo" ? "pocos créditos" : "sin créditos"} (ya avisado)` : d.resuelto ? "volvió a responder" : "bien";
    return `${estado} · ${saldoNota} · errores vistos en ${conSenal.length} de ${leidas.length} tiendas${sinLeer ? ` · ${sinLeer} sin leer` : ""}`;
  } catch (e) {
    return `error: ${e instanceof Error ? e.message.slice(0, 80) : "desconocido"}`;
  }
}
