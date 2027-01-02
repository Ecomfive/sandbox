// Pedidos de tienda › Jornada de asesores: el detalle de un día de un asesor, hora por hora: en qué páginas estuvo (los minutos de `actividad_minutos`) y qué hizo
// (`historial_auditoria`: confirmar, etiquetas, mensajes a clientes…). Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { formatearEventoAuditoria } from "@/lib/auditoria-cambios";
import { paginaDeRuta } from "@/lib/rendimiento/datos";
import { minutosDePresencia } from "@/lib/rendimiento/presencia-icomfly";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";
import { categoriaDeAccion, pedidoDeDetalle, type CategoriaAccion } from "./acciones";
import { fechaEnZona, inicioDelDia, minutoDelDia, type ZonaHorarios } from "./zona";

export interface AccionDelDia {
  /** Minutos desde la medianoche de la zona. */
  minuto: number;
  categoria: CategoriaAccion;
  texto: string;
  pedido: string | null;
}

export interface HoraDetalle {
  hora: number;
  paginas: { pagina: string; minutos: number }[];
  acciones: AccionDelDia[];
}

export interface DetalleDia {
  fecha: string;
  /** Minutos conectado en iComfly ese día (presencia, aparte del tiempo activo). */
  conectadoIcomfly?: number;
  horas: HoraDetalle[];
  conteo: Record<CategoriaAccion, number>;
}

/** La tienda de cada pedido (por su unidad de Finanzas) para repartir lo que hizo una persona con dos tiendas abiertas. Un pedido que no se reconoce no está en el mapa. */
async function tiendaDeCadaPedido(supabase: SupabaseClient, pedidoIds: string[]): Promise<Map<string, string>> {
  const resultado = new Map<string, string>();
  if (!pedidoIds.length) return resultado;
  const [ordenes, tiendas] = await Promise.all([supabase.from("ven_ordenes").select("id, unidad_id").in("id", pedidoIds), supabase.from("tiendas").select("id, nombre")]);
  if (ordenes.error || tiendas.error) return resultado;
  const unidadIds = [...new Set((ordenes.data ?? []).map((o) => o.unidad_id as string).filter(Boolean))];
  const unidades = unidadIds.length ? await supabase.from("fin_unidades").select("id, nombre").in("id", unidadIds) : { data: [], error: null };
  if (unidades.error) return resultado;
  const nombreDeUnidad = new Map((unidades.data ?? []).map((u) => [u.id as string, u.nombre as string]));
  for (const o of ordenes.data ?? []) {
    const unidad = nombreDeUnidad.get(o.unidad_id as string);
    const tienda = unidad ? (tiendas.data ?? []).find((t) => mismaTiendaUnidad(t.nombre as string, unidad)) : null;
    if (tienda) resultado.set(o.id as string, tienda.id as string);
  }
  return resultado;
}

/**
 * Lo que hizo un asesor en un día. `soloDeTienda` (solo cuando ese día trabajó en dos tiendas a la vez): deja lo que hizo con esa tienda en pantalla y lo que no es de ninguna tienda;
 * de las acciones sobre pedidos, solo las de pedidos de esa tienda.
 */
export async function cargarDetalleDia(supabase: SupabaseClient, usuarioId: string, fecha: string, zona: ZonaHorarios, soloDeTienda: string | null = null): Promise<DetalleDia | null> {
  const desde = new Date(inicioDelDia(fecha, zona)).toISOString();
  const hasta = new Date(inicioDelDia(fecha, zona) + 24 * 60 * 60_000).toISOString();
  const leerMinutos = (conTienda: boolean) =>
    traerTodasConError<{ minuto: string; ruta: string; tienda_id?: string | null }>((a, b) =>
      supabase.from("actividad_minutos").select(conTienda ? "minuto, ruta, tienda_id" : "minuto, ruta").eq("usuario_id", usuarioId).gte("minuto", desde).lt("minuto", hasta).order("minuto").range(a, b) as unknown as PromiseLike<{ data: { minuto: string; ruta: string; tienda_id?: string | null }[] | null; error: unknown }>,
    );
  const [minutosConTienda, auditoria] = await Promise.all([
    leerMinutos(!!soloDeTienda),
    traerTodasConError<{ accion: string; entidad: string | null; entidad_id: string | null; detalle: string | null; antes: Record<string, string> | null; despues: Record<string, string> | null; creado_en: string }>((a, b) =>
      supabase.from("historial_auditoria").select("accion, entidad, entidad_id, detalle, antes, despues, creado_en").eq("usuario_id", usuarioId).gte("creado_en", desde).lt("creado_en", hasta).order("creado_en").range(a, b),
    ),
  ]);
  // Sin la migración 1240 el minuto no lleva tienda: se piden de nuevo sin ella y no se reparten.
  const minutos = soloDeTienda && minutosConTienda.error ? await leerMinutos(false) : minutosConTienda;
  if (minutos.error || auditoria.error) return null;
  const tiendaDePedido = soloDeTienda ? await tiendaDeCadaPedido(supabase, [...new Set((auditoria.data ?? []).filter((e) => e.entidad === "ven_ordenes" && e.entidad_id).map((e) => e.entidad_id as string))]) : null;

  const porHora = new Map<number, HoraDetalle>();
  const hora = (h: number) => porHora.get(h) ?? porHora.set(h, { hora: h, paginas: [], acciones: [] }).get(h)!;
  const minutosPorPagina = new Map<number, Map<string, number>>();
  for (const m of minutos.data ?? []) {
    if (fechaEnZona(m.minuto, zona) !== fecha) continue;
    if (soloDeTienda && m.tienda_id && m.tienda_id !== soloDeTienda) continue;
    const h = Math.floor(minutoDelDia(m.minuto, zona) / 60);
    const paginas = minutosPorPagina.get(h) ?? minutosPorPagina.set(h, new Map()).get(h)!;
    const pagina = paginaDeRuta(m.ruta);
    paginas.set(pagina, (paginas.get(pagina) ?? 0) + 1);
  }
  for (const [h, paginas] of minutosPorPagina) hora(h).paginas = [...paginas].map(([pagina, minutos]) => ({ pagina, minutos })).sort((x, y) => y.minutos - x.minutos || x.pagina.localeCompare(y.pagina));

  const conteo: Record<CategoriaAccion, number> = { conf: 0, etq: 0, msj: 0, otra: 0 };
  for (const e of auditoria.data ?? []) {
    if (fechaEnZona(e.creado_en, zona) !== fecha) continue;
    if (tiendaDePedido && e.entidad === "ven_ordenes" && e.entidad_id) {
      const deEsta = tiendaDePedido.get(e.entidad_id);
      if (deEsta && deEsta !== soloDeTienda) continue;
    }
    const minuto = minutoDelDia(e.creado_en, zona);
    const categoria = categoriaDeAccion(e.accion);
    conteo[categoria]++;
    hora(Math.floor(minuto / 60)).acciones.push({ minuto, categoria, texto: formatearEventoAuditoria({ ...e, usuario_nombre: null }), pedido: pedidoDeDetalle(e.detalle) });
  }
  // La presencia en iComfly (1283): sin la tabla, sale sin ella. Con `soloDeTienda` (dos tiendas a la vez) solo la de esa tienda.
  const presencia = await (async () => {
    try {
      const consulta = supabase.from("icomfly_presencia").select("minuto").eq("usuario_id", usuarioId).gte("minuto", desde).lt("minuto", hasta).limit(1000);
      const r = await (soloDeTienda ? consulta.eq("tienda_id", soloDeTienda) : consulta);
      return r.error ? [] : ((r.data ?? []) as { minuto: string }[]);
    } catch {
      return [];
    }
  })();
  return { fecha, horas: [...porHora.values()].sort((x, y) => x.hora - y.hora), conteo, conectadoIcomfly: minutosDePresencia(presencia) };
}
