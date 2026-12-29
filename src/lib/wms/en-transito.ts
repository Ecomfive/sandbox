// Inventario «En tránsito» (22 dic 2026, pedido de Hernán): lo que ya salió de la bodega y todavía no se entrega ni se devuelve.
// «Salió» (29 dic 2026, María José: imprimir el ticket no es salida) = lo cargó el delivery, Servientrega lo recogió o su rastreo ya lo muestra
// en sus manos. Sigue «en la calle» hasta que se entregue o vuelva. El pago NO mueve el inventario: es cuentas por cobrar y lo lleva Finanzas aparte.
// Parte pura (sin base de datos) para poder probarla; la página `inventario/en-transito` la usa con lo que lee de la base.

import { diaPanama, type UnidadProducto } from "./salidas-venta";

export interface OrdenEnTransito {
  id: string;
  numero: string;
  unidadId: string;
  /** Primer momento conocido de la salida (ISO o AAAA-MM-DD). */
  salidaEn: string | null;
  total: number | null;
  transportista: string | null;
}

/**
 * Estados que no prueban que Servientrega tenga el paquete: «Recolectado» se marca solo, segundos después de generar la guía, y «Impresión de Manifiesto»
 * sale antes y también después de recibirlo. Cualquier otro (ingreso a un centro, inventario, traslado, asignado a ruta…) sí lo prueba.
 */
const SIN_PRUEBA = /^\s*(generado|recolectado|impresi[oó]n de manifiesto)/i;

export interface GuiaTransito {
  estado: string | null;
  estado_grupo: string | null;
  historial?: { estado?: string | null }[] | null;
}

/** Vale cualquier momento del historial, no solo el último estado. */
export const guiaDiceQueSalio = (g: GuiaTransito): boolean => !/anulad/i.test(g.estado ?? "") && [g.estado, ...(g.historial ?? []).map((h) => h.estado)].some((e) => !!e && !SIN_PRUEBA.test(e));

/** Por qué un pedido marcado «despachado» no se cuenta en la calle. */
export type FueraDeTransito = "volvio" | "guia_sin_recoger" | "sin_registro";

/**
 * `salioEn`: la última carga del delivery o recogida de Servientrega; `volvioEn`: la última devolución pistoleada; `recibido`: el delivery lo trajo
 * («Recibido en bodega»). Una salida posterior a la vuelta manda.
 */
export function situacionDeSalida(o: { salioEn: string | null; recibido: boolean; volvioEn: string | null; guias: GuiaTransito[] }): "en_calle" | FueraDeTransito {
  const vuelta = diaPanama(o.volvioEn);
  if (vuelta && (!o.salioEn || vuelta >= (diaPanama(o.salioEn) ?? ""))) return "volvio";
  if (o.salioEn) return "en_calle";
  if (o.recibido) return "volvio";
  const vigentes = o.guias.filter((g) => !/anulad/i.test(g.estado ?? ""));
  if (vigentes.some(guiaDiceQueSalio)) return "en_calle";
  return vigentes.length ? "guia_sin_recoger" : "sin_registro";
}

export type RangoAntiguedad = "0-3" | "4-7" | "8-15" | "15+";
export const RANGOS: RangoAntiguedad[] = ["0-3", "4-7", "8-15", "15+"];
/** Desde cuántos días en la calle un pedido se marca como alerta. */
export const DIAS_ALERTA = 7;

/** Días enteros entre el día de salida y hoy (ambos en hora de Panamá); null si no se sabe cuándo salió. */
export function diasEnCalle(salidaEn: string | null, hoy: string): number | null {
  const dia = diaPanama(salidaEn);
  if (!dia) return null;
  const t = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
  return Math.max(0, Math.round((t(hoy) - t(dia)) / 86_400_000));
}

export function rangoDe(dias: number | null): RangoAntiguedad {
  if (dias === null || dias <= 3) return "0-3";
  if (dias <= 7) return "4-7";
  if (dias <= 15) return "8-15";
  return "15+";
}

export interface ProductoEnTransito {
  productoId: string;
  unidades: number;
  pedidos: number;
  /** Días del pedido más antiguo que lo lleva. */
  masAntiguo: number;
  porTienda: Record<string, number>;
}

export interface ResumenTransito {
  pedidos: number;
  unidades: number;
  ventas: number;
  alertas: number;
  porRango: Record<RangoAntiguedad, number>;
  porTienda: Record<string, { pedidos: number; unidades: number; ventas: number }>;
  productos: ProductoEnTransito[];
  /** Pedidos con más de `DIAS_ALERTA` días en la calle, del más viejo al más nuevo. */
  demorados: { orden: OrdenEnTransito; dias: number }[];
}

export function resumirTransito(ordenes: OrdenEnTransito[], unidadesDe: Map<string, UnidadProducto[]>, hoy: string): ResumenTransito {
  const r: ResumenTransito = { pedidos: 0, unidades: 0, ventas: 0, alertas: 0, porRango: { "0-3": 0, "4-7": 0, "8-15": 0, "15+": 0 }, porTienda: {}, productos: [], demorados: [] };
  const productos = new Map<string, ProductoEnTransito>();
  for (const o of ordenes) {
    const dias = diasEnCalle(o.salidaEn, hoy);
    const us = unidadesDe.get(o.id) ?? [];
    const unidades = us.reduce((a, u) => a + u.cantidad, 0);
    r.pedidos++;
    r.unidades += unidades;
    r.ventas += o.total ?? 0;
    r.porRango[rangoDe(dias)]++;
    const t = (r.porTienda[o.unidadId] ??= { pedidos: 0, unidades: 0, ventas: 0 });
    t.pedidos++;
    t.unidades += unidades;
    t.ventas += o.total ?? 0;
    if (dias !== null && dias > DIAS_ALERTA) {
      r.alertas++;
      r.demorados.push({ orden: o, dias });
    }
    for (const u of us) {
      const p = productos.get(u.productoId) ?? { productoId: u.productoId, unidades: 0, pedidos: 0, masAntiguo: 0, porTienda: {} };
      p.unidades += u.cantidad;
      p.pedidos++;
      p.masAntiguo = Math.max(p.masAntiguo, dias ?? 0);
      p.porTienda[o.unidadId] = (p.porTienda[o.unidadId] ?? 0) + u.cantidad;
      productos.set(u.productoId, p);
    }
  }
  r.productos = [...productos.values()].sort((a, b) => b.unidades - a.unidades);
  r.demorados.sort((a, b) => b.dias - a.dias);
  return r;
}
