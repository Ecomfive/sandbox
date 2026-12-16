// Gestión de tienda › Logística de Costa Rica (16 dic 2026, pedido de Jhokser): el despacho es Drop, así que en vez de Monday y SISCORE se ven los pedidos del sistema que todavía no se
// entregan con lo que iComfly sabe de su guía (transportadora, guía, estado). Lo puro (armar y ordenar las filas) tiene prueba; la lectura de iComfly vive en `drop-icomfly.ts`.

import { situacionDeDrop, type PedidoIcomfly, type SituacionDrop } from "./drop-icomfly";

/** Un pedido del sistema sin entregar, en la forma mínima que necesita esta pantalla. */
export interface PedidoSinEntregar {
  id: string;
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
}

const SOLO_DIGITOS = (n: string) => (/^[A-Z]{0,4}\d{3,}$/.test(n) ? n.replace(/\D/g, "") : null);

/**
 * Un mapa para buscar un pedido de iComfly por cualquiera de sus números. Primero el número de Shopify tal cual, luego el propio de iComfly y, al final, solo por los dígitos (16 dic 2026: iComfly puede
 * dar «1985» donde el sistema dice «NV1985»); un número exacto siempre gana a uno por dígitos.
 */
export function indexarPorNumero(pedidos: readonly PedidoIcomfly[]): Map<string, PedidoIcomfly> {
  const m = new Map<string, PedidoIcomfly>();
  const poner = (k: string, p: PedidoIcomfly) => {
    if (!m.has(k)) m.set(k, p);
  };
  for (const p of pedidos) poner(p.numero, p);
  for (const p of pedidos) for (const n of p.numeros) poner(n, p);
  for (const p of pedidos) for (const n of p.numeros) { const d = SOLO_DIGITOS(n); if (d) poner(`d:${d}`, p); }
  return m;
}

/** El pedido de iComfly de un número del sistema («NV1985»): exacto y, si no, por los dígitos. */
export function buscarEnIcomfly(indice: ReadonlyMap<string, PedidoIcomfly>, numero: string): PedidoIcomfly | null {
  const n = numero.replace(/^#+/, "").trim().toUpperCase();
  const d = SOLO_DIGITOS(n);
  return indice.get(n) ?? (d ? indice.get(`d:${d}`) : null) ?? null;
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
    const situacion: SituacionDrop = i ? situacionDeDrop(i) : { clave: "sin_datos", texto: "iComfly no lo lista", atencion: false, orden: 7 };
    if (situacion.clave === "entregado") continue;
    filas.push({ ...p, situacion, transportadora: i?.transportadora ?? null, guia: i?.guia ?? null, estadoIcomfly: i?.estado ?? null, dias: diasEntre(p.creado, ahora) });
  }
  return filas.sort((a, b) => a.situacion.orden - b.situacion.orden || b.dias - a.dias || a.numero.localeCompare(b.numero));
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
