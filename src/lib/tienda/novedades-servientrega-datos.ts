// Novedades de Servientrega en la base (1 dic 2026, migración 0382): las pendientes de cada pedido (para el rojo y la vista de Pedidos de tienda), la de
// la ficha y el aviso a las personas marcadas en Configuración › «Avisos» («Novedad de Servientrega»). Las reglas están en `novedades-servientrega.ts`.
// Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { destinatariosDe } from "@/lib/compras/llegadas-servidor";
import { armarAvisoNovedades, claveNovedad, lineaNovedad, textoNovedad, type GuiaConNovedad, type PedidoConNovedad } from "./novedades-servientrega";

const AUTOR = "Sistema (Servientrega)";
/** Los pedidos que ya se cerraron no se avisan: la novedad quedó atrás. */
const CERRADOS = ["entregada", "devuelta", "cancelada"];

type FilaGuia = GuiaConNovedad & { orden_id: string; tienda_id: string | null; fecha_emision: string | null; novedad_avisada?: string | null; novedad_gestionada?: string | null };

const COLUMNAS = "guia, orden_id, tienda_id, estado, ultimo_motivo, fecha_estado, fecha_emision, visitas_sin_entregar";

/** La más nueva de cada pedido (por emisión y día del estado), como en Pedidos y Logística. */
function laMasNueva<T extends { orden_id: string; fecha_emision: string | null; fecha_estado: string | null }>(filas: T[]): Map<string, T> {
  const mapa = new Map<string, T>();
  const clave = (g: T) => `${g.fecha_emision ?? ""}|${g.fecha_estado ?? ""}`;
  for (const g of filas) {
    const previa = mapa.get(g.orden_id);
    if (!previa || clave(g) > clave(previa)) mapa.set(g.orden_id, g);
  }
  return mapa;
}

/**
 * Las novedades sin gestionar de los pedidos de esas tiendas: el texto de Servientrega por pedido. Sin la migración 0382 salen todas (no se puede saber
 * cuáles se gestionaron).
 */
export async function novedadesPendientes(supabase: SupabaseClient, tiendaIds: string[]): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  if (!tiendaIds.length) return mapa;
  const leer = (columnas: string) => supabase.from("tienda_guias").select(columnas).in("tienda_id", tiendaIds).eq("estado_grupo", "novedad").not("orden_id", "is", null).limit(2000);
  let r = await leer(`${COLUMNAS}, novedad_gestionada`);
  if (r.error) r = await leer(COLUMNAS);
  if (r.error) return mapa;
  for (const g of laMasNueva((r.data ?? []) as unknown as FilaGuia[]).values()) {
    if (g.novedad_gestionada && g.novedad_gestionada === claveNovedad(g)) continue;
    mapa.set(g.orden_id, textoNovedad(g));
  }
  return mapa;
}

export interface NovedadDeOrden {
  guia: string;
  /** Lo que dice Servientrega, con las visitas sin entregar. */
  texto: string;
  /** El día del estado (AAAA-MM-DD). */
  fecha: string | null;
  /** Si nadie la gestionó todavía. */
  pendiente: boolean;
  /** Quién la gestionó y cuándo (ISO). */
  gestionada: { por: string | null; en: string | null } | null;
}

/** La novedad de Servientrega del pedido, si su guía más nueva está en novedad; si no, null. Sin la migración 0382, siempre pendiente. */
export async function novedadDeOrden(supabase: SupabaseClient, ordenId: string): Promise<NovedadDeOrden | null> {
  const leer = (columnas: string) => supabase.from("tienda_guias").select(columnas).eq("orden_id", ordenId).limit(20);
  let r = await leer(`${COLUMNAS}, estado_grupo, novedad_gestionada, novedad_gestionada_en, perfiles:novedad_gestionada_por(nombre)`);
  if (r.error) r = await leer(`${COLUMNAS}, estado_grupo`);
  if (r.error) return null;
  type Fila = FilaGuia & { estado_grupo: string; novedad_gestionada_en?: string | null; perfiles?: { nombre: string | null } | { nombre: string | null }[] | null };
  const g = laMasNueva((r.data ?? []) as unknown as Fila[]).get(ordenId);
  if (!g || g.estado_grupo !== "novedad") return null;
  const gestionada = !!g.novedad_gestionada && g.novedad_gestionada === claveNovedad(g);
  const perfil = Array.isArray(g.perfiles) ? g.perfiles[0] : g.perfiles;
  return {
    guia: g.guia,
    texto: textoNovedad(g),
    fecha: g.fecha_estado ? String(g.fecha_estado).slice(0, 10) : null,
    pendiente: !gestionada,
    gestionada: gestionada ? { por: perfil?.nombre ?? null, en: g.novedad_gestionada_en ?? null } : null,
  };
}

export interface ResultadoAvisoNovedades {
  /** Pedidos con una novedad nueva avisada en esta pasada. */
  pedidos: number;
  /** Avisos «Para ti» creados (uno por tienda y persona). */
  avisos: number;
  /** Por qué no se avisó nada, si no se pudo. */
  motivo?: string;
}

/**
 * Avisa las novedades nuevas de Servientrega: una línea en la cronología de cada pedido y un aviso por tienda a las personas marcadas. Sin nadie marcado
 * no hace nada (así, al marcar a alguien, le llegan las que estén vigentes). Cada novedad se avisa una sola vez: se reserva antes de avisar.
 */
export async function avisarNovedadesServientrega(supabase: SupabaseClient): Promise<ResultadoAvisoNovedades> {
  const r: ResultadoAvisoNovedades = { pedidos: 0, avisos: 0 };
  const personas = await destinatariosDe(supabase, "novedad_servientrega");
  if (!personas.length) return { ...r, motivo: "Nadie marcado en Configuración › Avisos (Novedad de Servientrega)." };
  const { data, error } = await supabase
    .from("tienda_guias")
    .select(`${COLUMNAS}, novedad_avisada, novedad_gestionada`)
    .eq("estado_grupo", "novedad")
    .not("orden_id", "is", null)
    .limit(1000);
  if (error) return { ...r, motivo: /novedad_/.test(error.message) ? "Falta correr en Supabase la migración 0382 (novedades de Servientrega)." : error.message };
  const nuevas = (data ?? []) as unknown as FilaGuia[];
  const porAvisar = [...laMasNueva(nuevas).values()].filter((g) => {
    const c = claveNovedad(g);
    return g.novedad_avisada !== c && g.novedad_gestionada !== c;
  });
  if (!porAvisar.length) return r;

  const ids = porAvisar.map((g) => g.orden_id);
  const ordenes = new Map<string, { numero: string; estado: string | null }>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data: o } = await supabase.from("ven_ordenes").select("id, numero, estado_entrega").in("id", ids.slice(i, i + 200));
    for (const x of o ?? []) ordenes.set(x.id as string, { numero: String(x.numero ?? ""), estado: (x.estado_entrega as string | null) ?? null });
  }

  const porTienda = new Map<string, PedidoConNovedad[]>();
  for (const g of porAvisar) {
    const o = ordenes.get(g.orden_id);
    // Se reserva: si otra pasada ya la tomó (la lectura de SISCORE y la carga programada a la vez), no se repite.
    let reserva = supabase.from("tienda_guias").update({ novedad_avisada: claveNovedad(g) }).eq("guia", g.guia);
    reserva = g.novedad_avisada ? reserva.eq("novedad_avisada", g.novedad_avisada) : reserva.is("novedad_avisada", null);
    const { data: tomada } = await reserva.select("guia");
    if (!tomada?.length) continue;
    // Los pedidos ya cerrados quedan marcados, sin aviso.
    if (!o || CERRADOS.includes(o.estado ?? "")) continue;
    await supabase.from("ven_orden_notas").insert({ orden_id: g.orden_id, texto: lineaNovedad(g), autor: AUTOR });
    const lista = porTienda.get(g.tienda_id ?? "") ?? [];
    lista.push({ ordenId: g.orden_id, numero: o.numero, motivo: textoNovedad(g) });
    porTienda.set(g.tienda_id ?? "", lista);
    r.pedidos++;
  }
  if (!porTienda.size) return r;

  const { data: tiendas } = await supabase.from("tiendas").select("id, nombre").in("id", [...porTienda.keys()].filter(Boolean));
  const nombre = new Map((tiendas ?? []).map((t) => [t.id as string, t.nombre as string]));
  const filas = [...porTienda.entries()].flatMap(([tiendaId, pedidos]) => {
    const aviso = armarAvisoNovedades({ id: tiendaId, nombre: nombre.get(tiendaId) ?? "Tienda" }, pedidos);
    return personas.map((usuario_id) => ({ usuario_id, tipo: "novedad", ...aviso, autor_nombre: "Sistema" }));
  });
  const { error: eA } = await supabase.from("notificaciones_usuario").insert(filas);
  if (eA) return { ...r, motivo: `No se pudo crear el aviso: ${eA.message}` };
  r.avisos = filas.length;
  return r;
}
