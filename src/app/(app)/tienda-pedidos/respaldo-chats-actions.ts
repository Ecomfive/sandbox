"use server";

import { requireAlgunModulo } from "@/lib/auth";
import { getPaisActual } from "@/lib/pais";
import { createServiceClient } from "@/lib/supabase/server";
import { sinAccesoATiendas } from "@/lib/tienda/acceso";
import { cargarTiendas } from "@/lib/tienda/datos";
import { respaldarChatsDeTienda, sinLeerRespaldados, type ResultadoRespaldo, type SinLeerRespaldados } from "@/lib/tienda/respaldo-chats";

// «No leídos en iComfly» (28 dic 2026, pedido de Jhokser): los chats que iComfly tiene sin leer, también los más antiguos. iComfly no tiene un filtro de no leídos y entrega los chats por páginas
// de 100, así que un proceso programado los guarda (`tienda_chats_icomfly`) y esto los lee de ahí; «Actualizar ahora» hace una pasada a pedido.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MODULOS = ["tienda-pedidos", "tienda-confirmacion"];

/** Las tiendas del país y de la persona entre las pedidas. */
async function tiendasPermitidas(ids: string[]) {
  const supabase = createServiceClient();
  const pais = await getPaisActual(supabase);
  const delPais = (await cargarTiendas(supabase, pais.id, true)).tiendas.filter((t) => ids.includes(t.id));
  const permitidas = await Promise.all(delPais.map(async (t) => ((await sinAccesoATiendas(supabase, [t.id])) ? null : t)));
  return { supabase, tiendas: permitidas.filter((t) => t !== null) };
}

/** Los chats sin leer que iComfly tiene en esas tiendas (de lo guardado), con cuándo terminó la última vuelta completa de cada tienda. */
export async function chatsSinLeerIcomfly(tiendaIds: string[]): Promise<SinLeerRespaldados> {
  await requireAlgunModulo(MODULOS);
  const ids = (Array.isArray(tiendaIds) ? tiendaIds : []).filter((x) => UUID.test(String(x))).slice(0, 10);
  const vacio: SinLeerRespaldados = { chats: [], total: 0, vueltas: {}, actualizadoEn: null };
  if (!ids.length) return vacio;
  const { supabase, tiendas } = await tiendasPermitidas(ids);
  if (!tiendas.length) return vacio;
  return sinLeerRespaldados(supabase, tiendas, Date.now());
}

/**
 * «Actualizar ahora»: una pasada del respaldo de una tienda (hasta ~40 s). Si no alcanza a terminar la vuelta, la siguiente sigue donde quedó. Solo lee de iComfly y escribe el respaldo propio.
 */
export async function actualizarRespaldoChats(tiendaId: string): Promise<ResultadoRespaldo> {
  await requireAlgunModulo(MODULOS, true);
  const fallo = (error: string): ResultadoRespaldo => ({ paginas: 0, guardados: 0, vueltaCompleta: false, error });
  if (!UUID.test(String(tiendaId))) return fallo("No se reconoce la tienda.");
  const { supabase, tiendas } = await tiendasPermitidas([tiendaId]);
  if (!tiendas.length) return fallo("No tienes acceso a esa tienda.");
  return respaldarChatsDeTienda(supabase, tiendas[0], { hasta: Date.now() + 40_000, paginasMax: 60 }).catch((e: unknown) => fallo(e instanceof Error ? e.message : "No se pudo actualizar."));
}
