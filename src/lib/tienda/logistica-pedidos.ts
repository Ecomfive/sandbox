import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import type { PedidoFila, Tienda } from "./datos";
import { cargarPedidosFinanzas, fuenteFinanzas, pedidosDeTiendas } from "./datos-finanzas";
import { entregasDeOrdenes, guiasDeOrdenes, type EntregaMonday } from "./entregas-monday";
import { razonAVerificar } from "./logistica";
import { estadoDesdeFinanzas, etiquetasDe } from "./ordenes-finanzas";
import { hoyPanama, sumarDias } from "./rango";

/** Hasta dónde se buscan pedidos por preparar y en ruta (todos los pendientes, como Mi Reto Digital). */
export const DIAS_LOGISTICA = 60;
/** Cuántos días se siguen viendo en Entregados y Rechazados los pedidos que cerraron Monday o Servientrega. */
export const DIAS_CERRADOS = 7;

/**
 * Los pedidos de Logística (21 dic 2026, velocidad: en Panamá se cargaban completos ~7.000 pedidos de 60 días —7 MB— para mostrar unos cientos). Los abiertos
 * (por preparar y en ruta) van completos como siempre. De los entregados y devueltos se lee primero lo mínimo (estado y etiquetas) y sus entregas, y solo se
 * cargan completos los que la pantalla muestra: los que Monday o Servientrega cerraron en los últimos `DIAS_CERRADOS` días y los que quedan «A verificar». Es la
 * misma regla de `activos`, así que no se pierde ninguno. Con tiendas sin Finanzas o una foto del Excel, la forma de antes.
 */
export async function pedidosDeLogistica(
  supabase: SupabaseClient,
  miradas: Tienda[],
  codigoPais: string,
): Promise<{ pedidos: PedidoFila[]; fuente: Awaited<ReturnType<typeof fuenteFinanzas>>; entregasYa: { leidos: Set<string>; entregas: Map<string, EntregaMonday>; guias: Map<string, EntregaMonday> } | null }> {
  const hoyElegido = { tipo: "atajo", id: "hoy" } as const;
  const fuente = await fuenteFinanzas(supabase, miradas, codigoPais);
  const rapido = miradas.length > 0 && miradas.every((t) => fuente.unidadDe.has(t.id)) && miradas.some((t) => t.estado === "conectada");
  if (!rapido) {
    const r = await pedidosDeTiendas(supabase, miradas, codigoPais, hoyElegido, { minDias: DIAS_LOGISTICA, abiertos: ["confirmado", "en_camino", "entregado", "devuelto"] });
    return { pedidos: r.pedidos, fuente: r.fuente, entregasYa: null };
  }
  const hoy = hoyPanama();
  const minimo = sumarDias(hoy, -(DIAS_LOGISTICA - 1));
  const unidades = [...new Set(miradas.map((t) => fuente.unidadDe.get(t.id)!))];
  const leyendoAbiertos = pedidosDeTiendas(supabase, miradas, codigoPais, hoyElegido, { minDias: DIAS_LOGISTICA, abiertos: ["confirmado", "en_camino"] });
  leyendoAbiertos.catch(() => undefined);
  // Las entregas de los abiertos se leen apenas llegan, mientras se buscan los cerrados: la página ya no las espera al final.
  const entregasAbiertos = leyendoAbiertos.then((r) => {
    const ids = r.pedidos.map((p) => p.id);
    return Promise.all([entregasDeOrdenes(supabase, ids), guiasDeOrdenes(supabase, ids)]).then(([e, g]) => ({ ids, e, g }));
  });
  entregasAbiertos.catch(() => undefined);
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
  const idsCerrados = cerrados.map((c) => c.id);
  const [entregas, guias] = await Promise.all([entregasDeOrdenes(supabase, idsCerrados), guiasDeOrdenes(supabase, idsCerrados)]);
  const desde = new Date(Date.now() - DIAS_CERRADOS * 86_400_000).toISOString().slice(0, 10);
  const quedan = cerrados
    .filter((c) => {
      const entrega = guias.get(c.id) ?? entregas.get(c.id) ?? null;
      const estado = estadoDesdeFinanzas(c.estado_entrega, c.etiquetas);
      return !!razonAVerificar({ estado, etiquetas: etiquetasDe(c.etiquetas), entrega }) || (!!entrega?.fecha && entrega.fecha >= desde);
    })
    .map((c) => c.id);
  const tiendaIds = miradas.map((t) => t.id);
  const [abiertos, deAbiertos, completos] = await Promise.all([leyendoAbiertos, entregasAbiertos, quedan.length ? cargarPedidosFinanzas(supabase, fuente, tiendaIds, minimo, hoy, { soloIds: quedan }) : Promise.resolve({ pedidos: [] as PedidoFila[] })]);
  const vistos = new Set(abiertos.pedidos.map((p) => p.id));
  const pedidos = [...abiertos.pedidos, ...completos.pedidos.filter((p) => !vistos.has(p.id))];
  for (const [k, v] of deAbiertos.e) entregas.set(k, v);
  for (const [k, v] of deAbiertos.g) guias.set(k, v);
  return { pedidos, fuente: abiertos.fuente, entregasYa: { leidos: new Set([...idsCerrados, ...deAbiertos.ids]), entregas, guias } };
}

