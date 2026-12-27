// Reportería › Resumen y cierre, Costos del mes y Cargas y control (22 dic 2026): las sumas. Sin base ni React, con prueba.

import type { PedidoRep } from "./tipos";

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface PorCourier {
  courier: string;
  salidas: number;
  entregadas: number;
  devueltas: number;
  enRuta: number;
  /** Null si ninguna de sus salidas tiene costo todavía. */
  costo: number | null;
  /** Guías de Servientrega que no están en ninguna prefactura cargada. */
  sinPrefactura: number;
  /** Entregadas ÷ terminadas; null si ninguna terminó. */
  efectividad: number | null;
}

export function porCourier(pedidos: readonly PedidoRep[]): PorCourier[] {
  const m = new Map<string, PorCourier>();
  for (const p of pedidos)
    for (const s of p.salidas) {
      const courier = s.courier?.trim() || "Sin courier";
      const x = m.get(courier) ?? { courier, salidas: 0, entregadas: 0, devueltas: 0, enRuta: 0, costo: null, sinPrefactura: 0, efectividad: null };
      x.salidas++;
      if (s.grupo === "entregado") x.entregadas++;
      else if (s.grupo === "devuelto") x.devueltas++;
      else x.enRuta++;
      if (s.costo !== null) x.costo = r2((x.costo ?? 0) + s.costo);
      else if (s.via === "servientrega") x.sinPrefactura++;
      m.set(courier, x);
    }
  return [...m.values()]
    .map((x) => ({ ...x, efectividad: x.entregadas + x.devueltas ? x.entregadas / (x.entregadas + x.devueltas) : null }))
    .sort((a, b) => b.salidas - a.salidas || a.courier.localeCompare(b.courier));
}

/**
 * Lo reembolsado en Shopify, que el total guardado ya no trae (`ordenDeShopify`: total = total de Shopify − reembolsos). Sale de lo que falta entre el
 * subtotal con su envío y el total, solo si Shopify dice que el pedido tiene un reembolso.
 */
export function reembolsadoEnShopify(o: { estadoPago: string | null; subtotal: number; envio: number; total: number }): number {
  return /REFUNDED/i.test(o.estadoPago ?? "") ? Math.max(0, r2(o.subtotal + o.envio - o.total)) : 0;
}

/**
 * Lo que se le devolvió al cliente por fuera de Shopify (Yappy, transferencia) y todavía hay que restar de un pedido entregado. Lo reembolsado en Shopify
 * ya viene descontado del total, así que del caso solo cuenta lo que pase de ahí; nunca más que lo que queda de la venta.
 */
export function reembolsosDe(p: PedidoRep): number {
  if (p.estado !== "entregada") return 0;
  const devuelto =p.casos.filter((c) => c.tipos.includes("reembolso") && !/CANCELAD|ANULAD|RECHAZAD/i.test(c.estado ?? "")).reduce((a, c) => a + (c.reembolso ?? 0), 0);
  return Math.min(p.total, Math.max(0, r2(devuelto - p.reembolsadoShopify)));
}

/** Lo que deja un pedido: lo vendido menos el producto, los envíos y los reembolsos. Null si falta el costo de algún producto. */
export function margenDe(p: PedidoRep): number | null {
  const costo = costoProductos(p);
  if (costo === null) return null;
  return r2((p.estado === "entregada" ? p.total : 0) - costo - (p.costoEnvios ?? 0) - reembolsosDe(p));
}

/** El costo de lo entregado (0 si el pedido no se entregó: el producto vuelve). Null si a alguna línea le falta el costo. */
export function costoProductos(p: Pick<PedidoRep, "estado" | "lineas">): number | null {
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
  reembolsos: number;
  margen: number;
  /** Entregados que no entran porque les falta el costo de un producto. */
  sinCosto: number;
}

export function rentabilidad(pedidos: readonly PedidoRep[]): Rentabilidad {
  const r: Rentabilidad = { pedidos: 0, venta: 0, productos: 0, envios: 0, enviosFuera: 0, reembolsos: 0, margen: 0, sinCosto: 0 };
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
    r.reembolsos = r2(r.reembolsos + reembolsosDe(p));
  }
  r.margen = r2(r.venta - r.productos - r.envios - r.reembolsos);
  return r;
}

/** Los motivos MOT-… de los pedidos anulados o devueltos, del más repetido al menos. */
export function motivos(pedidos: readonly PedidoRep[]): { motivo: string; anulados: number; devueltos: number }[] {
  const m = new Map<string, { anulados: number; devueltos: number }>();
  for (const p of pedidos) {
    if (!["cancelada", "no_gestionada", "devuelta"].includes(p.estado)) continue;
    const mots = p.etiquetas.filter((e) => /^MOT-/i.test(e)).map((e) => e.toUpperCase());
    for (const x of mots.length ? mots : ["Sin motivo MOT-"]) {
      const n = m.get(x) ?? { anulados: 0, devueltos: 0 };
      if (p.estado === "devuelta") n.devueltos++;
      else n.anulados++;
      m.set(x, n);
    }
  }
  return [...m].map(([motivo, n]) => ({ motivo, ...n })).sort((a, b) => b.anulados + b.devueltos - a.anulados - a.devueltos || a.motivo.localeCompare(b.motivo));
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
  /** El SKU de la línea en Shopify. */
  sku: string | null;
  estado: "con_costo" | "sin_costo" | "sin_vincular" | "cargo";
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
      if (l.vigente === 0) continue;
      const clave = l.servicio ? `s:${l.producto.toUpperCase()}` : (l.skuId ?? `t:${l.producto.toUpperCase()}`);
      const x = m.get(clave) ?? { clave, producto: l.nombreSistema ?? l.producto, codigo: l.codigo, sku: l.sku, estado: l.servicio ? "cargo" : l.skuId ? "con_costo" : "sin_vincular", unidades: 0, unitario: null, total: 0, sinCosto: 0, pedidos: [], conCosto: 0 };
      x.unidades += l.vigente;
      if (l.servicio) {
        // Un cargo del pedido (envío prioritario, garantía): no lleva costo de producto.
      } else if (l.costoUnitario === null) x.sinCosto += l.vigente;
      else {
        x.total = r2(x.total + l.costoUnitario * l.vigente);
        x.conCosto += l.vigente;
      }
      x.pedidos.push({ id: p.id, numero: p.numero, unidades: l.vigente, unitario: l.costoUnitario });
      m.set(clave, x);
    }
  }
  return [...m.values()]
    .map(({ conCosto, ...x }) => ({ ...x, estado: x.estado === "con_costo" && x.sinCosto ? ("sin_costo" as const) : x.estado, unitario: conCosto ? r2(x.total / conCosto) : null }))
    .sort((a, b) => Number(b.sinCosto > 0) - Number(a.sinCosto > 0) || Number(a.estado === "cargo") - Number(b.estado === "cargo") || b.total - a.total || a.producto.localeCompare(b.producto));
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

/** Quién lo llevó: la última salida con ese resultado. */
export const llevadoPor = (p: PedidoRep, grupo: "entregado" | "devuelto"): "ciudad" | "servientrega" | null => p.salidas.filter((s) => s.grupo === grupo).at(-1)?.via ?? null;

export interface FilaTienda {
  tienda: string;
  pedidos: number;
  entregados: number;
  devueltos: number;
  anulados: number;
  noGestionados: number;
  abiertos: number;
  ventas: number;
  acreditado: number;
  entregadosPor: { ciudad: number; servientrega: number; sinRegistro: number };
  devueltosPor: { ciudad: number; servientrega: number; sinRegistro: number };
  facturados: number;
  /** Costos y margen; null si la persona no los puede ver. */
  dinero: { productos: number; envios: number; reembolsos: number; margen: number; sinCosto: number } | null;
}

/** Una tienda en una fila, para comparar las tres. */
export function filaDeTienda(tienda: string, pedidos: readonly PedidoRep[], conCostos: boolean): FilaTienda {
  const f: FilaTienda = {
    tienda, pedidos: pedidos.length, entregados: 0, devueltos: 0, anulados: 0, noGestionados: 0, abiertos: 0, ventas: 0, acreditado: 0, facturados: 0,
    entregadosPor: { ciudad: 0, servientrega: 0, sinRegistro: 0 }, devueltosPor: { ciudad: 0, servientrega: 0, sinRegistro: 0 }, dinero: null,
  };
  for (const p of pedidos) {
    if (p.cobro.estado === "acreditado") f.acreditado = r2(f.acreditado + p.total);
    if (p.estado === "entregada") {
      f.entregados++;
      f.ventas = r2(f.ventas + p.total);
      if (p.facturado) f.facturados++;
      f.entregadosPor[llevadoPor(p, "entregado") ?? "sinRegistro"]++;
    } else if (p.estado === "devuelta") {
      f.devueltos++;
      f.devueltosPor[llevadoPor(p, "devuelto") ?? "sinRegistro"]++;
    } else if (p.estado === "cancelada") f.anulados++;
    else if (p.estado === "no_gestionada") f.noGestionados++;
    else f.abiertos++;
  }
  if (conCostos) {
    const r = rentabilidad(pedidos);
    f.dinero = { productos: r.productos, envios: r.envios, reembolsos: r.reembolsos, margen: r.margen, sinCosto: r.sinCosto };
  }
  return f;
}

/** La suma de las tiendas. */
export function totalTiendas(filas: readonly FilaTienda[]): FilaTienda {
  const suma = (de: (f: FilaTienda) => number) => r2(filas.reduce((a, f) => a + de(f), 0));
  const por = (k: "entregadosPor" | "devueltosPor") => ({ ciudad: suma((f) => f[k].ciudad), servientrega: suma((f) => f[k].servientrega), sinRegistro: suma((f) => f[k].sinRegistro) });
  return {
    tienda: "Total", pedidos: suma((f) => f.pedidos), entregados: suma((f) => f.entregados), devueltos: suma((f) => f.devueltos), anulados: suma((f) => f.anulados),
    noGestionados: suma((f) => f.noGestionados), abiertos: suma((f) => f.abiertos), ventas: suma((f) => f.ventas), acreditado: suma((f) => f.acreditado), facturados: suma((f) => f.facturados),
    entregadosPor: por("entregadosPor"), devueltosPor: por("devueltosPor"),
    dinero: filas.every((f) => f.dinero)
      ? { productos: suma((f) => f.dinero!.productos), envios: suma((f) => f.dinero!.envios), reembolsos: suma((f) => f.dinero!.reembolsos), margen: suma((f) => f.dinero!.margen), sinCosto: suma((f) => f.dinero!.sinCosto) }
      : null,
  };
}

export interface RentaProducto {
  clave: string;
  producto: string;
  /** Pedidos terminados (entregados, devueltos y anulados) que lo llevaban. */
  pedidos: number;
  entregados: number;
  venta: number;
  costo: number | null;
  envios: number;
  margen: number | null;
}

const TERMINADOS = ["entregada", "devuelta", "cancelada", "no_gestionada"];
const mercancia = (p: PedidoRep) => p.lineas.filter((l) => !l.servicio && l.vigente > 0);
/** Todas con precio y alguna con valor: un regalo (precio 0) no se lleva parte de la venta. */
const precioCompleto = (lineas: PedidoRep["lineas"]) => lineas.every((l) => l.precio !== null) && lineas.some((l) => l.precio! > 0);

/** Pedidos terminados con varios productos y sin precio por línea: su reparto entre productos es aproximado. */
export const repartidosPorUnidades = (pedidos: readonly PedidoRep[]) =>
  pedidos.filter((p) => {
    const lineas = mercancia(p);
    return TERMINADOS.includes(p.estado) && new Set(lineas.map((l) => l.skuId ?? l.producto.toUpperCase())).size > 1 && !precioCompleto(lineas);
  }).length;

/**
 * Lo que deja cada producto. La venta, el envío y el reembolso de un pedido con varios productos se reparten por el precio de sus líneas o, si no se
 * conoce, por unidades (`repartidosPorUnidades` dice cuántos).
 */
export function rentaPorProducto(pedidos: readonly PedidoRep[]): RentaProducto[] {
  const m = new Map<string, RentaProducto & { reembolso: number }>();
  for (const p of pedidos) {
    const lineas = mercancia(p);
    if (!lineas.length || !TERMINADOS.includes(p.estado)) continue;
    const conPrecio = precioCompleto(lineas);
    const peso = (l: (typeof lineas)[number]) => l.vigente * (conPrecio ? l.precio! : 1);
    const total = lineas.reduce((a, l) => a + peso(l), 0);
    const vistos = new Set<string>();
    for (const l of lineas) {
      const clave = l.skuId ?? `t:${l.producto.toUpperCase()}`;
      const x = m.get(clave) ?? { clave, producto: l.nombreSistema ?? l.producto, pedidos: 0, entregados: 0, venta: 0, costo: 0, envios: 0, margen: null, reembolso: 0 };
      const parte = peso(l) / total;
      const entregada = p.estado === "entregada";
      if (!vistos.has(clave)) {
        vistos.add(clave);
        x.pedidos++;
        if (entregada) x.entregados++;
      }
      x.envios += (p.costoEnvios ?? 0) * parte;
      if (entregada) {
        x.venta += p.total * parte;
        x.reembolso += reembolsosDe(p) * parte;
        x.costo = x.costo === null || l.costoUnitario === null ? null : x.costo + l.costoUnitario * l.vigente;
      }
      m.set(clave, x);
    }
  }
  return [...m.values()]
    .map(({ reembolso, ...x }) => ({ ...x, venta: r2(x.venta), envios: r2(x.envios), costo: x.costo === null ? null : r2(x.costo), margen: x.costo === null ? null : r2(x.venta - x.costo - x.envios - reembolso) }))
    .sort((a, b) => (a.margen ?? Infinity) - (b.margen ?? Infinity) || b.pedidos - a.pedidos);
}
