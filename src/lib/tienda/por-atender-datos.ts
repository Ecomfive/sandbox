// Confirmación › «Por atender»: lo que se pide a iComfly y a la base. Solo servidor y solo lectura; quien llama ya comprobó el permiso y pasa únicamente las tiendas de la persona.

import type { SupabaseClient } from "@supabase/supabase-js";
import { conexionesIcomfly, herramientaIcomfly } from "./icomfly";
import { ordenarPorEspera, sinResponderDe, ultimoDeConversacion, unirEnEspera, type ChatPorAtender } from "./por-atender";

/** De cuántos chats con el bot apagado (por tienda) se pregunta a iComfly si esperan respuesta, y cuántos a la vez. */
const MAX_A_COMPROBAR = 25;
const A_LA_VEZ = 5;

export interface PorAtender {
  sinResponder: ChatPorAtender[];
  botApagado: ChatPorAtender[];
  /** Cuántos dice iComfly que hay sin responder (puede entregar menos). */
  totalSinResponder: number;
  /** Lo que no se pudo leer, en palabras. */
  avisos: string[];
  leidoEn: string;
}

type Apagado = { tienda_id: string; conversacion_id: number; pausado_por: string | null; pausado_en: string | null };

export async function cargarPorAtender(supabase: SupabaseClient, tiendas: { id: string; nombre: string }[], ahora: number): Promise<PorAtender> {
  const salida: PorAtender = { sinResponder: [], botApagado: [], totalSinResponder: 0, avisos: [], leidoEn: new Date(ahora).toISOString() };
  if (!tiendas.length) return salida;
  const ids = tiendas.map((t) => t.id);
  const [conexiones, guardados] = await Promise.all([
    conexionesIcomfly(supabase, ids),
    supabase.from("tienda_chat_conversaciones").select("tienda_id, conversacion_id, pausado_por, pausado_en").in("tienda_id", ids).eq("bot_pausado", true).order("pausado_en", { ascending: false }).limit(300),
  ]);
  if (guardados.error) salida.avisos.push("No se pudo leer cuáles chats tienen el bot desactivado.");
  const apagados = (guardados.data ?? []) as Apagado[];
  const sinConectar = tiendas.filter((t) => !conexiones?.get(t.id)?.conectado);
  if (sinConectar.length) salida.avisos.push(`Sin conectar a iComfly: ${sinConectar.map((t) => t.nombre).join(", ")}.`);

  await Promise.all(
    tiendas
      .filter((t) => conexiones?.get(t.id)?.conectado)
      .map(async (t) => {
        const r = await herramientaIcomfly(supabase, t.id, "mensajes_sin_responder", { limite: 100 });
        const pendientes = "error" in r ? null : sinResponderDe(r.datos);
        if (!pendientes) salida.avisos.push(`${t.nombre}: iComfly no entregó los chats sin responder.`);
        const suyos = apagados.filter((a) => a.tienda_id === t.id);
        const apagado = new Map(suyos.map((a) => [Number(a.conversacion_id), a]));
        const base = { tiendaId: t.id, tienda: t.nombre, comprobado: true };
        for (const c of pendientes?.chats ?? []) {
          const a = apagado.get(c.conversacion);
          salida.sinResponder.push({ ...base, ...c, botApagado: !!a, apagadoPor: a?.pausado_por ?? null, apagadoEn: a?.pausado_en ?? null });
        }
        salida.totalSinResponder += pendientes?.total ?? 0;

        // Los del bot apagado: si ya salen entre los pendientes se usa eso; si no, se mira su último mensaje.
        const enEspera = new Map((pendientes?.chats ?? []).map((c) => [c.conversacion, c]));
        const porMirar = suyos.filter((a) => !enEspera.has(Number(a.conversacion_id)));
        const mirados = new Map<number, ReturnType<typeof ultimoDeConversacion>>();
        for (let i = 0; i < Math.min(porMirar.length, MAX_A_COMPROBAR); i += A_LA_VEZ) {
          await Promise.all(
            porMirar.slice(i, i + A_LA_VEZ).map(async (a) => {
              const v = await herramientaIcomfly(supabase, t.id, "ver_conversacion_whatsapp", { conversation_id: Number(a.conversacion_id), limite: 1 });
              if (!("error" in v)) mirados.set(Number(a.conversacion_id), ultimoDeConversacion(v.datos, ahora));
            }),
          );
        }
        for (const a of suyos) {
          const conversacion = Number(a.conversacion_id);
          const p = enEspera.get(conversacion);
          const m = p ?? mirados.get(conversacion);
          salida.botApagado.push({
            ...base,
            conversacion,
            nombre: m?.nombre ?? "",
            ultimo: m?.ultimo ?? "",
            minutos: m?.minutos ?? null,
            desde: m?.desde ?? null,
            noLlego: p?.noLlego ?? null,
            botApagado: true,
            apagadoPor: a.pausado_por,
            apagadoEn: a.pausado_en,
            comprobado: !!m,
          });
        }
      }),
  );
  salida.botApagado = ordenarPorEspera(salida.botApagado);
  salida.sinResponder = unirEnEspera(salida.sinResponder, salida.botApagado);
  return salida;
}
