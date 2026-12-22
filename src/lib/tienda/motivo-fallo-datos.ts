// El motivo de un WhatsApp que no salió (22 dic 2026). `ver_conversacion_whatsapp` no lo trae (solo el estado «failed»); iComfly lo da en `mensajes_sin_responder`,
// en «respuestas que no llegaron», mientras el chat está en esa lista. Lo que se aprende de cada mensaje se guarda para que no desaparezca cuando el chat salga de ella.

import type { SupabaseClient } from "@supabase/supabase-js";
import { conTtl } from "@/lib/cache-ttl";
import { guardarEnLaBase, leerDeLaBase } from "@/lib/compartir-lectura-base";
import { ponerMotivos, type MensajeChat } from "./chat-tienda";
import { herramientaIcomfly } from "./icomfly";
import { motivoDeNoLlegada } from "./por-atender";

/** Cuánto se espera la lista de iComfly antes de mostrar el chat sin el motivo (sale en la siguiente lectura). */
const ESPERA_MS = 2_500;
const VIGENCIA_MS = 60 * 24 * 3_600_000;

const noLlegaron = conTtl(
  45_000,
  (tiendaId: string) => tiendaId,
  async (tiendaId: string, supabase: SupabaseClient) => {
    const r = await herramientaIcomfly(supabase, tiendaId, "mensajes_sin_responder", { limite: 500 });
    return "error" in r ? herramientaIcomfly(supabase, tiendaId, "mensajes_sin_responder", { limite: 50 }) : r;
  },
  { esValido: (r) => !("error" in r) },
);

/** A los mensajes que no salieron les pone la razón: la que ya se sabía y, al último, la que iComfly diga ahora. */
export async function conMotivos(supabase: SupabaseClient, tiendaId: string, conversacionId: number | null, mensajes: MensajeChat[]): Promise<MensajeChat[]> {
  const fallidos = mensajes.filter((m) => m.fallo !== undefined);
  if (!fallidos.length || conversacionId === null) return ponerMotivos(mensajes, {}, null);
  const clave = `motivos_whatsapp|${tiendaId}|${conversacionId}`;
  const sabidos = (await leerDeLaBase<Record<string, string>>(supabase, clave, VIGENCIA_MS)) ?? {};
  const ultimo = fallidos[fallidos.length - 1];
  let nuevo: string | null = null;
  if (!ultimo.fallo && !sabidos[ultimo.id]) {
    let reloj: ReturnType<typeof setTimeout> | undefined;
    const lista = await Promise.race([noLlegaron(tiendaId, supabase), new Promise<null>((listo) => (reloj = setTimeout(() => listo(null), ESPERA_MS)))]).catch(() => null);
    clearTimeout(reloj);
    if (lista && !("error" in lista)) nuevo = motivoDeNoLlegada(lista.datos, conversacionId);
    if (nuevo) await guardarEnLaBase(supabase, clave, { ...sabidos, [ultimo.id]: nuevo });
  }
  return ponerMotivos(mensajes, sabidos, nuevo);
}
