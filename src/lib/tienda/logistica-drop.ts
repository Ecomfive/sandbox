// Gestión de tienda › Logística de Costa Rica (16 dic 2026, pedido de Jhokser): el despacho es Drop, así que en vez de Monday y SISCORE se ven los pedidos del sistema que todavía no se
// entregan con lo que iComfly sabe de su guía (transportadora, guía, estado). Lo puro (armar y ordenar las filas) tiene prueba; la lectura de iComfly vive en `drop-icomfly.ts`.

import { buscarEnIcomfly, indexarPorNumero, situacionDeDrop, type PedidoIcomfly, type SituacionDrop } from "./drop-icomfly";
import type { EstadoIcomfly } from "./estado-icomfly";

export { buscarEnIcomfly, indexarPorNumero };

/** Un pedido del sistema sin entregar, en la forma mínima que necesita esta pantalla. */
export interface PedidoSinEntregar {
  id: string;
  /** La tienda del pedido (para consultar su iComfly). */
  tiendaId: string;
  /** La guía y la transportadora ya guardadas en el pedido (de iComfly o de Shopify). */
  guia?: string | null;
  transportista?: string | null;
  numero: string;
  cliente: string | null;
  /** Cuándo entró el pedido (ISO). */
  creado: string;
  total: number;
  /** El estado del pedido en el sistema («confirmado», «en_camino»). */
  estado: string;
}

export interface FilaDrop extends PedidoSinEntregar {
  situacion: SituacionDrop;
  transportadora: string | null;
  guia: string | null;
  /** El estado del pedido en iComfly, tal cual («Enviado», «Confirmada»…), o null si iComfly no lo listó. */
  estadoIcomfly: string | null;
  /** Días desde que entró el pedido. */
  dias: number;
  /** Lo último que le pasó en iComfly («Enviado · 2026-12-01…»), si se consultó su detalle. */
  ultimoEvento?: string | null;
}

const diasEntre = (desde: string, ahora: number) => Math.max(0, Math.floor((ahora - Date.parse(desde)) / 86_400_000));

/**
 * Une los pedidos sin entregar del sistema con lo que iComfly sabe de cada uno (por el número) y los ordena: primero lo que pide atención (novedad, devolución) y, dentro de cada
 * grupo, lo que lleva más tiempo. Un pedido que iComfly ya da por entregado se deja fuera (el sistema lo pasa a entregado en la próxima carga). Los que iComfly no lista como pendientes
 * (ya cerrados o cancelados allá, viejos, o un número que no calza) **sí salen**, al final y como «iComfly no lo lista»: el sistema los tiene en camino y esconderlos tapaba el problema.
 */
export function armarFilasDrop(pedidos: PedidoSinEntregar[], deIcomfly: ReadonlyMap<string, PedidoIcomfly>, ahora: number): FilaDrop[] {
  const filas: FilaDrop[] = [];
  for (const p of pedidos) {
    const i = buscarEnIcomfly(deIcomfly, p.numero);
    // Sin lo que dice iComfly: si el pedido ya tiene guía guardada se dice, y si no, «iComfly no lo lista».
    const situacion: SituacionDrop = i
      ? situacionDeDrop(i)
      : p.guia
        ? { clave: "guia", texto: "Con guía (sin estado todavía)", atencion: false, orden: 4 }
        : { clave: "sin_datos", texto: "iComfly no lo lista", atencion: false, orden: 7 };
    if (situacion.clave === "entregado") continue;
    filas.push({ ...p, situacion, transportadora: i?.transportadora ?? p.transportista ?? null, guia: i?.guia ?? p.guia ?? null, estadoIcomfly: i?.estado ?? null, dias: diasEntre(p.creado, ahora) });
  }
  return filas.sort((a, b) => a.situacion.orden - b.situacion.orden || b.dias - a.dias || a.numero.localeCompare(b.numero));
}

/**
 * Completa las filas con el detalle de cada pedido en iComfly (`detalle_pedido`): la guía y la transportadora que las listas no traen, el estado de verdad y lo último que le pasó. Un pedido
 * que el detalle da por entregado o cancelado sale de la lista y se devuelve en `entregados`/`cancelados` (el sistema lo pone al día); uno que iComfly no encuentra queda como tal. Un número
 * que no está en `detalles` (no se alcanzó a consultar) no cambia.
 */
export function enriquecerConDetalle(filas: readonly FilaDrop[], detalles: ReadonlyMap<string, EstadoIcomfly | null>): { filas: FilaDrop[]; entregados: string[]; cancelados: string[] } {
  const entregados: string[] = [];
  const cancelados: string[] = [];
  const salida: FilaDrop[] = [];
  for (const f of filas) {
    if (!detalles.has(f.numero)) {
      salida.push(f);
      continue;
    }
    const d = detalles.get(f.numero);
    if (!d) {
      salida.push({ ...f, situacion: { clave: "sin_datos", texto: "iComfly no lo encuentra", atencion: false, orden: 7 } });
      continue;
    }
    if (d.cancelado) {
      cancelados.push(f.numero);
      continue;
    }
    if (d.entregado) {
      entregados.push(f.numero);
      continue;
    }
    const ultimo = d.linea.length ? d.linea[d.linea.length - 1] : null;
    const guia = d.guia ?? f.guia;
    const situacion = situacionDeDrop({ estado: d.estado, guiaEstado: d.guiaEstado, guia });
    salida.push({
      ...f,
      situacion,
      guia,
      transportadora: d.transportadora ?? f.transportadora,
      estadoIcomfly: d.estado ?? f.estadoIcomfly,
      ultimoEvento: ultimo ? `${ultimo.evento}${ultimo.fecha ? ` · ${ultimo.fecha.slice(0, 10)}` : ""}` : null,
    });
  }
  return { filas: salida.sort((a, b) => a.situacion.orden - b.situacion.orden || b.dias - a.dias || a.numero.localeCompare(b.numero)), entregados, cancelados };
}

/** Cuántos hay de cada situación, para las tarjetas de arriba. */
export function contarSituaciones(filas: readonly FilaDrop[]): { total: number; atencion: number; enCamino: number; sinGuia: number; sinDatos: number } {
  return {
    total: filas.length,
    atencion: filas.filter((f) => f.situacion.atencion).length,
    enCamino: filas.filter((f) => ["reparto", "transito", "guia"].includes(f.situacion.clave)).length,
    sinGuia: filas.filter((f) => f.situacion.clave === "sin_guia").length,
    sinDatos: filas.filter((f) => f.situacion.clave === "sin_datos").length,
  };
}
