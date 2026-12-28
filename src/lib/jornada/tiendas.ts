// Pedidos de tienda › Jornada de asesores: la tienda de cada asesor con fechas (28 dic 2026, pedido de Jhokser: a Olga se le pasaron los permisos de Oferfy a Kenku y la Jornada de Oferfy
// la seguía contando). Un asesor sale en la Jornada de una tienda solo los días que le tocó; con permisos de varias tiendas a la vez sale en todas. Sin base ni React, con prueba.

import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";
import { sumarDias } from "./zona";

/** «Desde siempre»: el primer día de lo que ya existía antes de llevar el historial. */
export const DESDE_SIEMPRE = "2000-01-01";

/** Una temporada de un asesor en una tienda: de `desde` a `hasta`, los dos incluidos (`hasta` null = sigue). */
export interface Ventana {
  tiendaId: string;
  desde: string;
  hasta: string | null;
}

/** Las tiendas que corresponden a las unidades de Finanzas de los permisos de una persona, en el orden de las tiendas. */
export function tiendasDeUnidades(unidades: { nombre: string }[], tiendas: { id: string; nombre: string }[]): string[] {
  return tiendas.filter((t) => unidades.some((u) => mismaTiendaUnidad(t.nombre, u.nombre))).map((t) => t.id);
}

/** ¿El día cae dentro de esa temporada? */
export function enVentana(v: Ventana, fecha: string): boolean {
  return fecha >= v.desde && (v.hasta === null || fecha <= v.hasta);
}

/** Las tiendas que tenía el asesor ese día (sin repetir). */
export function tiendasDelDia(ventanas: Ventana[], fecha: string): string[] {
  return [...new Set(ventanas.filter((v) => enVentana(v, fecha)).map((v) => v.tiendaId))];
}

/** ¿Ese día le tocaba esa tienda? */
export function diaEnTienda(ventanas: Ventana[], tiendaId: string, fecha: string): boolean {
  return ventanas.some((v) => v.tiendaId === tiendaId && enVentana(v, fecha));
}

/** ¿Alguna temporada de esa tienda toca algún día de [desde, hasta]? */
export function tocaElPeriodo(ventanas: Ventana[], tiendaId: string, desde: string, hasta: string): boolean {
  return ventanas.some((v) => v.tiendaId === tiendaId && v.desde <= hasta && (v.hasta === null || v.hasta >= desde));
}

/**
 * El primer día de la tienda nueva cuando cambian los permisos: el mismo día del cambio si la persona todavía no había trabajado ese día (cambio de madrugada o de noche, antes de que
 * empiece); si ya había trabajado, el día siguiente (ese día completo se queda en la tienda anterior).
 */
export function primerDiaDeLaTiendaNueva(diaDelCambio: string, trabajoAntesDelCambio: boolean): string {
  return trabajoAntesDelCambio ? sumarDias(diaDelCambio, 1) : diaDelCambio;
}

/** ¿Las tiendas de los permisos son otras que las de las temporadas abiertas? */
export function hayCambioDeTiendas(abiertas: string[], deseadas: string[]): boolean {
  const a = new Set(abiertas);
  const d = new Set(deseadas);
  return [...d].some((t) => !a.has(t)) || [...a].some((t) => !d.has(t));
}

export interface PlanDeTiendas {
  /** Temporadas que terminan el día antes del cambio. */
  cerrar: { tiendaId: string; hasta: string }[];
  /** Temporadas que empezaban ese mismo día o después: no llegaron a tener un día, se borran. */
  quitar: string[];
  /** Tiendas nuevas que empiezan el primer día. */
  abrir: { tiendaId: string; desde: string }[];
}

/** Qué hacer con las temporadas abiertas de un asesor para que coincidan con las tiendas de sus permisos. */
export function planDeTiendas(abiertas: Ventana[], deseadas: string[], primerDia: string): PlanDeTiendas {
  const quedan = new Set(deseadas);
  const tienen = new Set(abiertas.map((v) => v.tiendaId));
  const plan: PlanDeTiendas = { cerrar: [], quitar: [], abrir: [] };
  for (const v of abiertas) {
    if (quedan.has(v.tiendaId)) continue;
    if (v.desde >= primerDia) plan.quitar.push(v.tiendaId);
    else plan.cerrar.push({ tiendaId: v.tiendaId, hasta: sumarDias(primerDia, -1) });
  }
  for (const t of deseadas) if (!tienen.has(t) && !plan.abrir.some((a) => a.tiendaId === t)) plan.abrir.push({ tiendaId: t, desde: primerDia });
  return plan;
}
