import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import type { PedidoFila, Tienda } from "./datos";
import { compartida } from "@/lib/compartir-lectura";
import { cargarPedidosFinanzas, fuenteFinanzas, pedidosDeTiendas, type FuenteFinanzas } from "./datos-finanzas";
import { entregasDeOrdenes, guiasDeOrdenes, type EntregaMonday } from "./entregas-monday";
import { razonAVerificar } from "./logistica";
import { estadoDesdeFinanzas, etiquetasDe } from "./ordenes-finanzas";
import { hoyPanama, sumarDias } from "./rango";

/** Hasta dónde se buscan pedidos por preparar y en ruta (todos los pendientes, como Mi Reto Digital). */
export const DIAS_LOGISTICA = 60;
/** Cuántos días se siguen viendo en Entregados y Rechazados los pedidos que cerraron Monday o Servientrega. */
export const DIAS_CERRADOS = 7;

/** Una parte de los pedidos de Logística con las entregas que ya se leyeron de ellos (las demás se leen después). */
export interface ParteLogistica {
  pedidos: PedidoFila[];
  entregasYa: { leidos: Set<string>; entregas: Map<string, EntregaMonday>; guias: Map<string, EntregaMonday> } | null;
}

/**
 * Los pedidos de Logística, en dos partes (21 dic 2026, velocidad: en Panamá se cargaban completos ~7.000 pedidos de 60 días —7 MB— para mostrar unos
 * cientos, y la página esperaba todo). `abiertos`: los por preparar y en ruta, completos y con sus entregas; con eso sale la página. `cerrados`: de los
 * entregados y devueltos se lee primero lo mínimo (estado y etiquetas) y sus entregas, y solo se cargan completos los que la pantalla muestra (los que
 * Monday o Servientrega cerraron en los últimos `DIAS_CERRADOS` días y los «A verificar»: la misma regla de la página, así que no se pierde ninguno); llegan
 * detrás y se guardan 30 s (varias personas abriendo a la vez). Con tiendas sin Finanzas o una foto del Excel, todo junto como antes y `cerrados` null.
 */
export async function pedidosDeLogistica(
  supabase: SupabaseClient,
  miradas: Tienda[],
  codigoPais: string,
): Promise<{ fuente: FuenteFinanzas; abiertos: Promise<ParteLogistica>; cerrados: Promise<ParteLogistica> | null }> {
  const hoyElegido = { tipo: "atajo", id: "hoy" } as const;
  const fuente = await fuenteFinanzas(supabase, miradas, codigoPais);
  const rapido = miradas.length > 0 && miradas.every((t) => fuente.unidadDe.has(t.id)) && miradas.some((t) => t.estado === "conectada");
  if (!rapido) {
    const todo = pedidosDeTiendas(supabase, miradas, codigoPais, hoyElegido, { minDias: DIAS_LOGISTICA, abiertos: ["confirmado", "en_camino", "entregado", "devuelto"] }).then((r) => ({
      pedidos: r.pedidos,
      entregasYa: null,
    }));
    return { fuente, abiertos: todo, cerrados: null };
  }
  const abiertos = pedidosDeTiendas(supabase, miradas, codigoPais, hoyElegido, { minDias: DIAS_LOGISTICA, abiertos: ["confirmado", "en_camino"] }).then(async (r) => {
    const ids = r.pedidos.map((p) => p.id);
    const [entregas, guias] = await Promise.all([entregasDeOrdenes(supabase, ids), guiasDeOrdenes(supabase, ids)]);
    return { pedidos: r.pedidos, entregasYa: { leidos: new Set(ids), entregas, guias } };
  });
  const hoy = hoyPanama();
  const tiendaIds = miradas.map((t) => t.id).sort();
  // Los cerrados empiezan cuando terminan los abiertos (son ~60 consultas): leídos a la vez se quitaban la base y la lista tardaba más en salir.
  const cerrados = compartida(`logistica-cerrados|${tiendaIds.join(",")}|${hoy}`, 30_000, () =>
    abiertos.then(
      () => cerradosDeLogistica(supabase, fuente, tiendaIds, hoy),
      () => cerradosDeLogistica(supabase, fuente, tiendaIds, hoy),
    ),
  );
  // Se adjuntan manejadores ya: si la página se cae antes de usarlas, que no queden promesas rechazadas sin atender.
  abiertos.catch(() => undefined);
  cerrados.catch(() => undefined);
  return { fuente, abiertos, cerrados };
}

async function cerradosDeLogistica(supabase: SupabaseClient, fuente: FuenteFinanzas, tiendaIds: string[], hoy: string): Promise<ParteLogistica> {
  const minimo = sumarDias(hoy, -(DIAS_LOGISTICA - 1));
  const unidades = [...new Set(tiendaIds.map((t) => fuente.unidadDe.get(t)).filter((u): u is string => !!u))];
  type Cerrado = { id: string; estado_entrega: string | null; etiquetas: string | null };
  const cerrados = await traerTodasLasFilas<Cerrado>((d, h) =>
    supabase
      .from("ven_ordenes")
      .select("id, estado_entrega, etiquetas")
      .in("unidad_id", unidades)
      .gte("fecha", minimo)
      .lte("fecha", hoy)
      .not("creado_origen", "is", null)
      .in("estado_entrega", ["entregada", "devuelta"])
      .order("id")
      .range(d, h) as unknown as PromiseLike<{ data: Cerrado[] | null; error: unknown }>,
  );
  const ids = cerrados.map((c) => c.id);
  const [entregas, guias] = await Promise.all([entregasDeOrdenes(supabase, ids), guiasDeOrdenes(supabase, ids)]);
  const desde = new Date(Date.now() - DIAS_CERRADOS * 86_400_000).toISOString().slice(0, 10);
  const quedan = cerrados
    .filter((c) => {
      const entrega = guias.get(c.id) ?? entregas.get(c.id) ?? null;
      const estado = estadoDesdeFinanzas(c.estado_entrega, c.etiquetas);
      return !!razonAVerificar({ estado, etiquetas: etiquetasDe(c.etiquetas), entrega }) || (!!entrega?.fecha && entrega.fecha >= desde);
    })
    .map((c) => c.id);
  const pedidos = quedan.length ? (await cargarPedidosFinanzas(supabase, fuente, tiendaIds, minimo, hoy, { soloIds: quedan })).pedidos : [];
  return { pedidos, entregasYa: { leidos: new Set(ids), entregas, guias } };
}
