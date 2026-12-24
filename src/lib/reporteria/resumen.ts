// Reportería › Resumen y cierre, Costos del mes y Cargas y control (22 dic 2026): las sumas. Sin base ni React, con prueba.

import type { PedidoRep } from "./tipos";

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface PorCourier {
  courier: string;
  salidas: number;
  entregadas: number;
  devueltas: number;
  enRuta: number;
  costo: number;
  /** Entregadas ÷ terminadas; null si ninguna terminó. */
  efectividad: number | null;
}

export function porCourier(pedidos: readonly PedidoRep[]): PorCourier[] {
  const m = new Map<string, PorCourier>();
  for (const p of pedidos)
    for (const s of p.salidas) {
      const courier = s.courier?.trim() || "Sin courier";
      const x = m.get(courier) ?? { courier, salidas: 0, entregadas: 0, devueltas: 0, enRuta: 0, costo: 0, efectividad: null };
      x.salidas++;
      if (s.grupo === "entregado") x.entregadas++;
      else if (s.grupo === "devuelto") x.devueltas++;
      else x.enRuta++;
      x.costo = r2(x.costo + (s.costo ?? 0));
      m.set(courier, x);
    }
  return [...m.values()]
    .map((x) => ({ ...x, efectividad: x.entregadas + x.devueltas ? x.entregadas / (x.entregadas + x.devueltas) : null }))
    .sort((a, b) => b.salidas - a.salidas || a.courier.localeCompare(b.courier));
}

/** Lo que deja un pedido: lo vendido menos el producto y los envíos. Null si falta el costo de algún producto. */
export function margenDe(p: PedidoRep): number | null {
  const costo = costoProductos(p);
  if (costo === null) return null;
  return r2((p.estado === "entregada" ? p.total : 0) - costo - (p.costoEnvios ?? 0));
}

/** El costo de lo entregado (0 si el pedido no se entregó: el producto vuelve). Null si a alguna línea le falta el costo. */
export function costoProductos(p: PedidoRep): number | null {
  if (p.estado !== "entregada") return 0;
  let suma = 0;
  for (const l of p.lineas) {
    if (l.servicio || l.vigente === 0) continue;
    if (l.costoUnitario === null) return null;
    suma += l.costoUnitario * l.vigente;
  }
  return r2(suma);
}

/** Los que salen en «Rentabilidad por pedido»: solo lo entregado y lo devuelto (23 dic 2026, María José). */
export const enRentabilidad = (p: PedidoRep): boolean => p.estado === "entregada" || p.estado === "devuelta";

export interface Rentabilidad {
  pedidos: number;
  venta: number;
  productos: number;
  envios: number;
  /** De esos envíos, los de pedidos anulados o todavía en camino: no salen en la lista por pedido. */
  enviosFuera: number;
  margen: number;
  /** Entregados que no entran porque les falta el costo de un producto. */
  sinCosto: number;
}

export function rentabilidad(pedidos: readonly PedidoRep[]): Rentabilidad {
  const r: Rentabilidad = { pedidos: 0, venta: 0, productos: 0, envios: 0, enviosFuera: 0, margen: 0, sinCosto: 0 };
  for (const p of pedidos) {
    // Lo que no se entregó no vendió, pero sus envíos sí se pagan.
    if (p.estado !== "entregada") {
      r.envios = r2(r.envios + (p.costoEnvios ?? 0));
      if (!enRentabilidad(p)) r.enviosFuera = r2(r.enviosFuera + (p.costoEnvios ?? 0));
      continue;
    }
    const costo = costoProductos(p);
    if (costo === null) {
      r.sinCosto++;
      continue;
    }
    r.pedidos++;
    r.venta = r2(r.venta + p.total);
    r.productos = r2(r.productos + costo);
    r.envios = r2(r.envios + (p.costoEnvios ?? 0));
  }
  r.margen = r2(r.venta - r.productos - r.envios);
  return r;
}

/** Los motivos MOT-… de los pedidos anulados o devueltos, del más repetido al menos. */
export function motivos(pedidos: readonly PedidoRep[]): { motivo: string; pedidos: number }[] {
  const m = new Map<string, number>();
  for (const p of pedidos) {
    if (!["cancelada", "no_gestionada", "devuelta"].includes(p.estado)) continue;
    const mots = p.etiquetas.filter((e) => /^MOT-/i.test(e)).map((e) => e.toUpperCase());
    for (const x of mots.length ? mots : ["Sin motivo MOT-"]) m.set(x, (m.get(x) ?? 0) + 1);
  }
  return [...m].map(([motivo, n]) => ({ motivo, pedidos: n })).sort((a, b) => b.pedidos - a.pedidos || a.motivo.localeCompare(b.motivo));
}

export interface Facturacion {
  facturados: number;
  montoFacturado: number;
  sinFacturar: number;
  montoSinFacturar: number;
}
export function facturacion(pedidos: readonly PedidoRep[]): Facturacion {
  const f: Facturacion = { facturados: 0, montoFacturado: 0, sinFacturar: 0, montoSinFacturar: 0 };
  for (const p of pedidos) {
    if (p.estado !== "entregada") continue;
    if (p.facturado) {
      f.facturados++;
      f.montoFacturado = r2(f.montoFacturado + p.total);
    } else {
      f.sinFacturar++;
      f.montoSinFacturar = r2(f.montoSinFacturar + p.total);
    }
  }
  return f;
}

export interface CostoDeProducto {
  clave: string;
  producto: string;
  codigo: string | null;
  unidades: number;
  /** Promedio por unidad; null si ninguna de sus líneas tiene costo. */
  unitario: number | null;
  total: number;
  /** Unidades sin costo en Costos de producto. */
  sinCosto: number;
  pedidos: { id: string; numero: string; unidades: number; unitario: number | null }[];
}

/** Lo entregado por producto con su costo, del que más costó al que menos. Lo que no tiene costo va primero, para resolverlo. */
export function costosDelMes(pedidos: readonly PedidoRep[]): CostoDeProducto[] {
  const m = new Map<string, CostoDeProducto & { conCosto: number }>();
  for (const p of pedidos) {
    if (p.estado !== "entregada") continue;
    for (const l of p.lineas) {
      if (l.servicio || l.vigente === 0) continue;
      const clave = l.skuId ?? `t:${l.producto.toUpperCase()}`;
      const x = m.get(clave) ?? { clave, producto: l.nombreSistema ?? l.producto, codigo: l.codigo, unidades: 0, unitario: null, total: 0, sinCosto: 0, pedidos: [], conCosto: 0 };
      x.unidades += l.vigente;
      if (l.costoUnitario === null) x.sinCosto += l.vigente;
      else {
        x.total = r2(x.total + l.costoUnitario * l.vigente);
        x.conCosto += l.vigente;
      }
      x.pedidos.push({ id: p.id, numero: p.numero, unidades: l.vigente, unitario: l.costoUnitario });
      m.set(clave, x);
    }
  }
  return [...m.values()]
    .map(({ conCosto, ...x }) => ({ ...x, unitario: conCosto ? r2(x.total / conCosto) : null }))
    .sort((a, b) => Number(b.sinCosto > 0) - Number(a.sinCosto > 0) || b.total - a.total || a.producto.localeCompare(b.producto));
}

/** Las cifras del número de un pedido («#150366» → 150366); null si no tiene. */
export const cifras = (numero: string): number | null => {
  const m = /(\d{2,9})$/.exec(numero.trim());
  return m ? Number(m[1]) : null;
};

/** Los números que faltan entre el primero y el último del mes. Un salto de más de 500 no es un hueco: es otra numeración. */
export function numerosFaltantes(numeros: readonly string[]): number[] {
  const n = [...new Set(numeros.map(cifras).filter((x): x is number => x !== null))].sort((a, b) => a - b);
  const faltan: number[] = [];
  for (let i = 1; i < n.length; i++) {
    const salto = n[i] - n[i - 1];
    if (salto > 1 && salto <= 500) for (let k = n[i - 1] + 1; k < n[i]; k++) faltan.push(k);
  }
  return faltan;
}
