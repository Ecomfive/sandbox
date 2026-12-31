// Envíos Delivery › Reprogramados (29 dic 2026): lee de `mon_despachos` los pedidos «Por devolver a bodega» con fecha nueva o fuera de ruta y las demás filas
// de esos pedidos (para saber si ya volvieron a salir y cuántas salidas llevan). Las reglas están en `reprogramados.ts`.

import type { SupabaseClient } from "@supabase/supabase-js";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { etiquetaLimpia } from "./etiquetas";
import { hayReprogramados, soloSusTiendas } from "./datos";
import { MOTIVO_FUERA_RUTA, sumarDias } from "./panel-repartidor";
import { sinPrueba } from "./practica";
import { grupoReprogramado, motivoDeFila, salidasHasta, siguienteSalida, type GrupoReprogramado, type Reprogramado, type SalidaPedido } from "./reprogramados";

export { hayReprogramados };

export const COLUMNAS_SALIDA = "item_id, orden_id, otras_ordenes, tienda_texto, numero_pedido, nombre, fecha_despacho, courier, estado, forma_pago, salida_de";
export const COLUMNAS_REPROGRAMADO = `${COLUMNAS_SALIDA}, reprogramado_para, motivo_devolver, reprogramado_horario, reprogramado_por_nombre, reprogramado_courier, por_cobrar, comentario, recibido_bodega_en, recibido_bodega_por_nombre`;

export function aSalida(r: Record<string, unknown>): SalidaPedido {
  return {
    itemId: String(r.item_id),
    ordenId: (r.orden_id as string | null) ?? null,
    otras: Array.isArray(r.otras_ordenes) ? (r.otras_ordenes as string[]) : [],
    tienda: etiquetaLimpia("tienda", r.tienda_texto as string | null),
    numero: (r.numero_pedido as string | null) ?? (r.nombre as string | null) ?? null,
    fecha: (r.fecha_despacho as string | null) ?? null,
    courier: etiquetaLimpia("courier", r.courier as string | null),
    estado: (r.estado as string | null) ?? null,
    formaPago: (r.forma_pago as string | null) ?? null,
    salidaDe: (r.salida_de as string | null) ?? null,
  };
}

export function aReprogramado(r: Record<string, unknown>): Reprogramado {
  return {
    ...aSalida(r),
    para: (r.reprogramado_para as string | null) ?? null,
    motivo: motivoDeFila(r.motivo_devolver as string | null, r.comentario as string | null),
    horario: (r.reprogramado_horario as string | null) ?? null,
    reprogramadoPor: (r.reprogramado_por_nombre as string | null) ?? null,
    lleva: etiquetaLimpia("courier", r.reprogramado_courier as string | null),
    porCobrar: r.por_cobrar === null || r.por_cobrar === undefined ? null : Number(r.por_cobrar),
    comentario: (r.comentario as string | null) ?? null,
    recibido: (r.recibido_bodega_en as string | null) ?? null,
  };
}

/** Las demás filas (sin archivar) de esos pedidos: por la orden, las unidas, las creadas desde aquí o, sin orden, por número. */
export async function filasDeLosPedidos(supabase: SupabaseClient, filas: SalidaPedido[], desde: string): Promise<SalidaPedido[]> {
  const ordenes = [...new Set(filas.flatMap((f) => [f.ordenId, ...f.otras]).filter(Boolean) as string[])];
  const ids = filas.map((f) => f.itemId);
  const numeros = [...new Set(filas.filter((f) => !f.ordenId && f.numero).map((f) => String(f.numero).replace(/["(),]/g, "")))];
  const condiciones: string[] = [];
  for (let i = 0; i < ordenes.length; i += 80) {
    const parte = ordenes.slice(i, i + 80).join(",");
    condiciones.push(`orden_id.in.(${parte})`, `otras_ordenes.ov.{${parte}}`);
  }
  for (let i = 0; i < ids.length; i += 80) condiciones.push(`salida_de.in.(${ids.slice(i, i + 80).join(",")})`);
  for (let i = 0; i < numeros.length; i += 80) condiciones.push(`numero_pedido.in.(${numeros.slice(i, i + 80).map((n) => `"${n}"`).join(",")})`);
  const salida = new Map<string, SalidaPedido>();
  // De a pocas condiciones por consulta (la dirección de la consulta tiene un largo máximo).
  for (let i = 0; i < condiciones.length; i += 2) {
    const { data } = await supabase
      .from("mon_despachos")
      .select(COLUMNAS_SALIDA)
      .eq("clase", "ciudad")
      .is("archivado_en", null)
      .gte("fecha_despacho", desde)
      .or(condiciones.slice(i, i + 2).join(","))
      .limit(2000);
    for (const r of (data ?? []) as Record<string, unknown>[]) salida.set(String(r.item_id), aSalida(r));
  }
  return [...salida.values()];
}

export interface PorSalir extends Reprogramado {
  grupo: GrupoReprogramado;
  salidas: number;
}
export interface Realizado extends Reprogramado {
  salidas: number;
  salida: SalidaPedido;
}

/**
 * Lo de Reprogramados: por salir (sin otra salida después) y realizados (de los últimos 30 días). Mira 60 días atrás. Con tiendas limitadas, solo las suyas.
 */
export async function cargarReprogramados(supabase: SupabaseClient, hoy: string): Promise<{ porSalir: PorSalir[]; realizados: Realizado[]; faltaMigracion: boolean }> {
  if (!(await hayReprogramados(supabase))) return { porSalir: [], realizados: [], faltaMigracion: true };
  const desde = sumarDias(hoy, -60);
  const permitidas = await cargarTiendasPermitidas();
  const { data, error } = await soloSusTiendas(
    supabase
      .from("mon_despachos")
      .select(COLUMNAS_REPROGRAMADO)
      .eq("clase", "ciudad")
      .eq("estado", "POSPUESTO")
      .is("archivado_en", null)
      .gte("fecha_despacho", desde)
      // El comentario cuenta solo sin motivo guardado (filas de Monday): «Que atención al cliente lo contacte» cambia el motivo y sale de aquí.
      .or(`reprogramado_para.not.is.null,motivo_devolver.eq."${MOTIVO_FUERA_RUTA}",and(motivo_devolver.is.null,comentario.ilike."${MOTIVO_FUERA_RUTA}*")`),
    permitidas,
  ).limit(1000);
  if (error) return { porSalir: [], realizados: [], faltaMigracion: true };
  const filas = sinPrueba((data ?? []) as unknown as Record<string, unknown>[]).map(aReprogramado);
  const otras = filas.length ? await filasDeLosPedidos(supabase, filas, sumarDias(desde, -30)) : [];
  const porSalir: PorSalir[] = [];
  const realizados: Realizado[] = [];
  const limiteRealizados = sumarDias(hoy, -30);
  for (const f of filas) {
    const salidas = salidasHasta(f, otras);
    const siguiente = siguienteSalida(f, otras);
    if (!siguiente) porSalir.push({ ...f, grupo: grupoReprogramado(f.para, hoy), salidas });
    else if ((siguiente.fecha ?? "") >= limiteRealizados) realizados.push({ ...f, salidas, salida: siguiente });
  }
  porSalir.sort((a, b) => String(a.para ?? "").localeCompare(String(b.para ?? "")) || String(a.numero).localeCompare(String(b.numero)));
  realizados.sort((a, b) => String(b.salida.fecha).localeCompare(String(a.salida.fecha)));
  return { porSalir, realizados, faltaMigracion: false };
}
