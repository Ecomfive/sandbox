// Pedidos de tienda › Jornada de asesores: el detalle de un día de un asesor, hora por hora: en qué páginas estuvo (los minutos de `actividad_minutos`) y qué hizo
// (`historial_auditoria`: confirmar, etiquetas, mensajes a clientes…). Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { formatearEventoAuditoria } from "@/lib/auditoria-cambios";
import { paginaDeRuta } from "@/lib/rendimiento/datos";
import { traerTodasConError } from "@/lib/supabase/paginar";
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
  horas: HoraDetalle[];
  conteo: Record<CategoriaAccion, number>;
}

export async function cargarDetalleDia(supabase: SupabaseClient, usuarioId: string, fecha: string, zona: ZonaHorarios): Promise<DetalleDia | null> {
  const desde = new Date(inicioDelDia(fecha, zona)).toISOString();
  const hasta = new Date(inicioDelDia(fecha, zona) + 24 * 60 * 60_000).toISOString();
  const [minutos, auditoria] = await Promise.all([
    traerTodasConError<{ minuto: string; ruta: string }>((a, b) => supabase.from("actividad_minutos").select("minuto, ruta").eq("usuario_id", usuarioId).gte("minuto", desde).lt("minuto", hasta).order("minuto").range(a, b)),
    traerTodasConError<{ accion: string; detalle: string | null; antes: Record<string, string> | null; despues: Record<string, string> | null; creado_en: string }>((a, b) =>
      supabase.from("historial_auditoria").select("accion, detalle, antes, despues, creado_en").eq("usuario_id", usuarioId).gte("creado_en", desde).lt("creado_en", hasta).order("creado_en").range(a, b),
    ),
  ]);
  if (minutos.error || auditoria.error) return null;

  const porHora = new Map<number, HoraDetalle>();
  const hora = (h: number) => porHora.get(h) ?? porHora.set(h, { hora: h, paginas: [], acciones: [] }).get(h)!;
  const minutosPorPagina = new Map<number, Map<string, number>>();
  for (const m of minutos.data ?? []) {
    if (fechaEnZona(m.minuto, zona) !== fecha) continue;
    const h = Math.floor(minutoDelDia(m.minuto, zona) / 60);
    const paginas = minutosPorPagina.get(h) ?? minutosPorPagina.set(h, new Map()).get(h)!;
    const pagina = paginaDeRuta(m.ruta);
    paginas.set(pagina, (paginas.get(pagina) ?? 0) + 1);
  }
  for (const [h, paginas] of minutosPorPagina) hora(h).paginas = [...paginas].map(([pagina, minutos]) => ({ pagina, minutos })).sort((x, y) => y.minutos - x.minutos || x.pagina.localeCompare(y.pagina));

  const conteo: Record<CategoriaAccion, number> = { conf: 0, etq: 0, msj: 0, otra: 0 };
  for (const e of auditoria.data ?? []) {
    if (fechaEnZona(e.creado_en, zona) !== fecha) continue;
    const minuto = minutoDelDia(e.creado_en, zona);
    const categoria = categoriaDeAccion(e.accion);
    conteo[categoria]++;
    hora(Math.floor(minuto / 60)).acciones.push({ minuto, categoria, texto: formatearEventoAuditoria({ ...e, usuario_nombre: null }), pedido: pedidoDeDetalle(e.detalle) });
  }
  return { fecha, horas: [...porHora.values()].sort((x, y) => x.hora - y.hora), conteo };
}
