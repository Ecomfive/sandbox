// Gestión de tienda › Logística de Costa Rica (16 dic 2026, pedido de Jhokser): el despacho es Drop, así que en vez de Monday y SISCORE se ven los pedidos del sistema que todavía no se
// entregan con lo que iComfly sabe de su guía (transportadora, guía, estado). Lo puro (armar y ordenar las filas) tiene prueba; la lectura de iComfly vive en `drop-icomfly.ts`.

import { buscarEnIcomfly, indexarPorNumero, situacionDeDrop, type PedidoIcomfly, type SituacionDrop } from "./drop-icomfly";
import type { EstadoIcomfly } from "./estado-icomfly";
import { diasEntre as diasEntreDias } from "./rango";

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
  /** El nombre de la tienda (para filtrar y agrupar cuando se miran varias). */
  tiendaNombre?: string;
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
  /** Lo que dice la página de rastreo de la transportadora (19 dic 2026), si se leyó: «Wyn: En camino a entrega». */
  rastreo?: { texto: string; leidoEn: string | null } | null;
  /** El cambio de dirección que falta pasar a Drop (19 dic 2026): pendiente o con error. */
  cambioDrop?: "pendiente" | "error" | null;
}

/** Hasta cuántos días atrás se buscan los pedidos abiertos cuando el periodo es «Todo» (Costa Rica empezó en octubre de 2026). */
export const DIAS_CON_TODO = 365;

/** Cuántos días hacia atrás hay que traer del sistema para que el periodo elegido quede completo: «Todo» mira `DIAS_CON_TODO`; los demás, desde su primer día hasta hoy. */
export function diasAMirar(periodo: { id: string; desde: string }, hoy: string): number {
  return periodo.id === "todo" ? DIAS_CON_TODO : Math.max(1, diasEntreDias(periodo.desde, hoy));
}

/** El pedido entró dentro del periodo (el día de Panamá, como todos los periodos de Gestión de tienda). */
export function enElPeriodo(creadoIso: string, periodo: { desde: string; hasta: string }): boolean {
  const dia = new Date(creadoIso).toLocaleDateString("en-CA", { timeZone: "America/Panama" });
  return dia >= periodo.desde && dia <= periodo.hasta;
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

/** Días sin movimiento desde los que una guía generada se marca en rojo (16 dic 2026, pedido de Jhokser): la transportadora probablemente nunca recogió el paquete. */
export const DIAS_GUIA_ESTANCADA = 10;

/**
 * Marca para atención las guías generadas que llevan `dias` o más sin moverse (por la fecha de su «Último movimiento»). Solo las de «guía generada»: lo que ya está en tránsito o en reparto,
 * con novedad o en devolución tiene su propio estado, y una sin fecha de movimiento no se puede medir. Devuelve las filas ya ordenadas.
 */
export function marcarEstancadas(filas: readonly FilaDrop[], ahora: number, dias = DIAS_GUIA_ESTANCADA): FilaDrop[] {
  const salida = filas.map((f) => {
    if (f.situacion.clave !== "guia") return f;
    const m = /(\d{4}-\d{2}-\d{2})/.exec(f.ultimoEvento ?? "");
    if (!m) return f;
    const sinMover = Math.floor((ahora - Date.parse(m[1])) / 86_400_000);
    if (!(sinMover >= dias)) return f;
    return { ...f, situacion: { clave: "estancado" as const, texto: `Guía generada, ${sinMover} días sin moverse`, atencion: true, orden: 1.5 } };
  });
  return salida.sort((a, b) => a.situacion.orden - b.situacion.orden || b.dias - a.dias || a.numero.localeCompare(b.numero));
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
