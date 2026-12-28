import type { SupabaseClient } from "@supabase/supabase-js";
import { chatsRecientesDesde } from "./por-atender-datos";
import type { ChatPorAtender } from "./por-atender";

// Respaldo de los chats de iComfly (28 dic 2026, pedido de Jhokser). iComfly entrega los chats por páginas de 100, de los más nuevos a los más viejos, y no tiene un filtro de «no
// leídos»: para saber cuáles siguen sin leer hay que recorrerlos todos. Esto los guarda (uno por conversación y tienda, solo WhatsApp) en `tienda_chats_icomfly` y la pantalla lee de ahí.
// Se guarda lo mínimo para una lista (nombre, los 4 últimos dígitos del teléfono, el último mensaje recortado y el estado); nunca el teléfono completo.

/** Páginas de las más recientes que se vuelven a leer en cada pasada (los chats que se mueven). */
export const PAGINAS_RECIENTES = 3;
/** Cuántas páginas más antiguas se avanzan en cada pasada programada (el recorrido sigue donde quedó). */
export const PAGINAS_POR_PASADA = 25;
/** Cuántos chats sin leer se muestran como mucho de una vez. */
export const MAX_SIN_LEER_MOSTRADOS = 1000;

export interface FilaRespaldo {
  tienda_id: string;
  conversacion: number;
  nombre: string;
  cola: string | null;
  ultimo_texto: string;
  ultimo_en: string | null;
  ultimo_de: "cliente" | "ia" | "equipo" | null;
  sin_leer: number;
  ia_apagada: boolean;
  pide_humano: boolean;
  visto_en: string;
}

export interface FilaGuardada extends Omit<FilaRespaldo, "visto_en"> {
  visto_en?: string | null;
}

/**
 * Un texto de un cliente listo para guardar: sin caracteres de control, sin mitades de emoji (un recorte a `max` letras puede partir uno y la base rechaza esa fila: «invalid input syntax for type json»,
 * visto el 28 dic 2026 en la primera vuelta de Kenku) y de a lo más `max` caracteres completos.
 */
export function textoSeguro(valor: string, max: number): string {
  const sinSueltas = valor.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "");
  return Array.from(sinSueltas).slice(0, max).join("");
}

/** La fila que se guarda de un chat que acaba de entregar iComfly. */
export function filaDeRespaldo(chat: ChatPorAtender, ahoraIso: string): FilaRespaldo {
  return {
    tienda_id: chat.tiendaId,
    conversacion: chat.conversacion,
    nombre: textoSeguro(chat.nombre, 80),
    cola: chat.cola ? textoSeguro(chat.cola, 8) : null,
    ultimo_texto: textoSeguro(chat.ultimo, 200),
    ultimo_en: chat.desde,
    ultimo_de: chat.ultimoDe ?? null,
    sin_leer: Math.max(0, Math.round(chat.cuenta)),
    ia_apagada: chat.iaApagada === true,
    pide_humano: chat.pideHumano === true,
    visto_en: ahoraIso,
  };
}

/** El chat de la lista de Por atender a partir de lo guardado. */
export function chatDeFila(fila: FilaGuardada, tienda: { id: string; nombre: string }, ahora: number): ChatPorAtender {
  const desdeMs = fila.ultimo_en ? Date.parse(fila.ultimo_en) : NaN;
  const delCliente = fila.ultimo_de === "cliente";
  return {
    tiendaId: tienda.id,
    tienda: tienda.nombre,
    conversacion: Number(fila.conversacion),
    nombre: fila.nombre,
    ultimo: fila.ultimo_texto,
    minutos: delCliente && Number.isFinite(desdeMs) ? Math.max(0, Math.round((ahora - desdeMs) / 60_000)) : null,
    desde: fila.ultimo_en,
    botApagado: false,
    apagadoPor: null,
    apagadoEn: null,
    noLlego: null,
    comprobado: true,
    cola: fila.cola,
    cuenta: Math.max(0, fila.sin_leer ?? 0),
    delCliente,
    ultimoDe: fila.ultimo_de,
    iaApagada: fila.ia_apagada,
    pideHumano: fila.pide_humano,
  };
}

export interface EstadoRespaldo {
  /** Desde dónde sigue el recorrido de los chats más antiguos (null = empieza otra vuelta después de las recientes). */
  siguiente: string | null;
  /** Cuándo terminó la última vuelta completa. */
  ultimaVueltaEn: string | null;
  /** Cuántas páginas lleva la vuelta en curso. */
  paginas: number;
}

const CURSOR_VALIDO = /^[A-Za-z0-9_.=+/-]{1,600}$/;

export function leerEstado(valor: unknown): EstadoRespaldo {
  const v = (valor && typeof valor === "object" ? valor : {}) as Record<string, unknown>;
  const siguiente = typeof v.siguiente === "string" && CURSOR_VALIDO.test(v.siguiente) ? v.siguiente : null;
  const ultimaVueltaEn = typeof v.ultimaVueltaEn === "string" && Number.isFinite(Date.parse(v.ultimaVueltaEn)) ? v.ultimaVueltaEn : null;
  const paginas = typeof v.paginas === "number" && Number.isFinite(v.paginas) ? Math.max(0, Math.round(v.paginas)) : 0;
  return { siguiente, ultimaVueltaEn, paginas };
}

const clave = (tiendaId: string) => `respaldo_chats|${tiendaId}`;

export async function estadoDelRespaldo(supabase: SupabaseClient, tiendaId: string): Promise<EstadoRespaldo> {
  const { data } = await supabase.from("ven_config").select("valor").eq("clave", clave(tiendaId)).maybeSingle();
  return leerEstado(data?.valor);
}

async function guardarEstado(supabase: SupabaseClient, tiendaId: string, estado: EstadoRespaldo): Promise<void> {
  await supabase.from("ven_config").upsert({ clave: clave(tiendaId), valor: estado, actualizado_en: new Date().toISOString() }, { onConflict: "clave" });
}

export interface ResultadoRespaldo {
  paginas: number;
  guardados: number;
  /** La vuelta completa de los chats terminó en esta pasada. */
  vueltaCompleta: boolean;
  error?: string;
}

/**
 * Una pasada del respaldo de una tienda: vuelve a leer las páginas más recientes y sigue el recorrido de las antiguas desde donde quedó, hasta `hasta` o `paginasMax`. Lo leído se guarda
 * de a una página, así que si se corta a la mitad no se pierde nada. Cuando el recorrido llega al final de la lista, anota la vuelta completa y la próxima empieza otra.
 */
export async function respaldarChatsDeTienda(
  supabase: SupabaseClient,
  tienda: { id: string; nombre: string },
  opciones: { hasta: number; paginasMax?: number },
): Promise<ResultadoRespaldo> {
  const estado = await estadoDelRespaldo(supabase, tienda.id);
  const resultado: ResultadoRespaldo = { paginas: 0, guardados: 0, vueltaCompleta: false };
  const paginasMax = opciones.paginasMax ?? PAGINAS_POR_PASADA;

  async function leerYGuardar(cursor: string | null): Promise<{ siguiente: string | null; hayMas: boolean } | { error: string }> {
    const r = await chatsRecientesDesde(supabase, tienda, cursor, Date.now());
    if ("error" in r) return { error: r.error };
    const ahora = new Date().toISOString();
    const filas = r.chats.map((c) => filaDeRespaldo(c, ahora));
    if (filas.length) {
      const { error } = await supabase.from("tienda_chats_icomfly").upsert(filas, { onConflict: "tienda_id,conversacion" });
      if (error) return { error: /relation|does not exist|schema cache/i.test(error.message) ? "Falta la migración 1242." : error.message.slice(0, 160) };
    }
    resultado.paginas++;
    resultado.guardados += filas.length;
    return { siguiente: r.pagina.siguiente, hayMas: r.pagina.hayMas };
  }

  // 1. Las páginas más recientes, siempre.
  let cursor: string | null = null;
  let hayMas = true;
  for (let i = 0; i < PAGINAS_RECIENTES && hayMas && Date.now() < opciones.hasta; i++) {
    const r = await leerYGuardar(cursor);
    if ("error" in r) return { ...resultado, error: r.error };
    cursor = r.siguiente;
    hayMas = r.hayMas;
  }
  if (!hayMas) {
    // Toda la lista cupo en las recientes: la vuelta está completa.
    resultado.vueltaCompleta = true;
    await guardarEstado(supabase, tienda.id, { siguiente: null, ultimaVueltaEn: new Date().toISOString(), paginas: resultado.paginas });
    return resultado;
  }

  // 2. Las antiguas, desde donde quedó el recorrido (o desde donde terminan las recientes).
  let seguir = estado.siguiente ?? cursor;
  let paginasVuelta = estado.siguiente ? estado.paginas : PAGINAS_RECIENTES;
  for (let i = 0; i < paginasMax && seguir && Date.now() < opciones.hasta; i++) {
    const r = await leerYGuardar(seguir);
    if ("error" in r) {
      // Un cursor que ya no sirve no debe trabar el recorrido: la próxima pasada vuelve a empezar después de las recientes.
      await guardarEstado(supabase, tienda.id, { siguiente: null, ultimaVueltaEn: estado.ultimaVueltaEn, paginas: 0 });
      return { ...resultado, error: r.error };
    }
    paginasVuelta++;
    if (!r.hayMas || !r.siguiente) {
      resultado.vueltaCompleta = true;
      await guardarEstado(supabase, tienda.id, { siguiente: null, ultimaVueltaEn: new Date().toISOString(), paginas: paginasVuelta });
      return resultado;
    }
    seguir = r.siguiente;
  }
  await guardarEstado(supabase, tienda.id, { siguiente: seguir, ultimaVueltaEn: estado.ultimaVueltaEn, paginas: paginasVuelta });
  return resultado;
}

export interface SinLeerRespaldados {
  chats: ChatPorAtender[];
  /** Cuántos chats sin leer hay en total en el respaldo (puede pasar de los que se muestran). */
  total: number;
  /** Cuándo se terminó la última vuelta completa de cada tienda (null = todavía no se ha completado una). */
  vueltas: Record<string, string | null>;
  /** Lo más reciente que se vio de iComfly (cualquier tienda). */
  actualizadoEn: string | null;
}

/** Los chats que iComfly tiene sin leer, de lo guardado: de más reciente a más antiguo. */
export async function sinLeerRespaldados(supabase: SupabaseClient, tiendas: { id: string; nombre: string }[], ahora: number): Promise<SinLeerRespaldados> {
  const vacio: SinLeerRespaldados = { chats: [], total: 0, vueltas: {}, actualizadoEn: null };
  if (!tiendas.length) return vacio;
  const ids = tiendas.map((t) => t.id);
  const [filas, estados] = await Promise.all([
    supabase
      .from("tienda_chats_icomfly")
      .select("tienda_id, conversacion, nombre, cola, ultimo_texto, ultimo_en, ultimo_de, sin_leer, ia_apagada, pide_humano, visto_en", { count: "exact" })
      .in("tienda_id", ids)
      .gt("sin_leer", 0)
      .order("ultimo_en", { ascending: false, nullsFirst: false })
      .limit(MAX_SIN_LEER_MOSTRADOS),
    supabase.from("ven_config").select("clave, valor").in("clave", ids.map(clave)),
  ]);
  if (filas.error) return vacio;
  const salida: SinLeerRespaldados = { chats: [], total: filas.count ?? (filas.data ?? []).length, vueltas: {}, actualizadoEn: null };
  for (const t of tiendas) salida.vueltas[t.id] = null;
  for (const e of estados.data ?? []) {
    const id = String(e.clave).slice("respaldo_chats|".length);
    if (id in salida.vueltas) salida.vueltas[id] = leerEstado(e.valor).ultimaVueltaEn;
  }
  const porId = new Map(tiendas.map((t) => [t.id, t]));
  for (const f of (filas.data ?? []) as FilaGuardada[]) {
    const t = porId.get(f.tienda_id);
    if (!t) continue;
    salida.chats.push(chatDeFila(f, t, ahora));
    if (f.visto_en && (!salida.actualizadoEn || f.visto_en > salida.actualizadoEn)) salida.actualizadoEn = f.visto_en;
  }
  return salida;
}
