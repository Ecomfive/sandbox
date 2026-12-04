// Las bodegas de los dropshippers en Effi (4 dic 2026, pedido de Hernán): en Effi, «privatizar» un producto es dejarle unidades en una bodega con el nombre
// de la tienda del dropshipper, que vende de ahí. El sistema no las toca (solo Principal y Garantías son nuestras), pero las muestra en la ficha con sus
// ventas de 30 días y arma «Verificar con dropshipper» (la regla de Dropi: privatizado y sin ventas en 30 días). Sin base ni red, con prueba.

import { montoEffi, sinTildes } from "./articulos";
import type { FilaDetalleEffi } from "./ventas";

/** Nuestras bodegas: lo demás es de un dropshipper. */
const NUESTRAS = new Set(["principal", "garantias"]);

export const esBodegaNuestra = (nombre: string) => NUESTRAS.has(sinTildes(nombre));

export interface BodegaDropshipper {
  /** El ID de la bodega en Effi («3»). */
  bodega: string;
  nombre: string;
  stock: number;
  /** Desde cuándo el sistema la ve con stock (día); null = ya estaba la primera vez que se leyó (no se sabe desde cuándo). */
  desde: string | null;
}

export interface VentasBodegaDropshipper {
  nombre: string;
  salidas: number;
  devueltas: number;
}

const lista = (v: unknown): unknown[] => {
  if (Array.isArray(v)) return v;
  if (typeof v === "string" && v.trim().startsWith("[")) {
    try {
      const j = JSON.parse(v);
      return Array.isArray(j) ? j : [];
    } catch {
      return [];
    }
  }
  return [];
};

/** Las bodegas de dropshippers con stock de un artículo de la API (`lista_stock_bodegas`, antes `stock_bodegas`), sin `desde` todavía. */
export function bodegasDeArticulo(a: Record<string, unknown>): Omit<BodegaDropshipper, "desde">[] {
  const m = new Map<string, Omit<BodegaDropshipper, "desde">>();
  for (const b of lista(a.lista_stock_bodegas ?? a.stock_bodegas) as { bodega?: unknown; nombre_bodega?: unknown; stock?: unknown }[]) {
    const nombre = typeof b?.nombre_bodega === "string" ? b.nombre_bodega.trim() : "";
    if (!nombre || esBodegaNuestra(nombre)) continue;
    const stock = Math.round(montoEffi(b.stock) ?? 0);
    if (stock <= 0) continue;
    const bodega = typeof b.bodega === "string" || typeof b.bodega === "number" ? String(b.bodega).trim() : nombre;
    const previa = m.get(bodega);
    m.set(bodega, { bodega, nombre: previa?.nombre ?? nombre.slice(0, 120), stock: (previa?.stock ?? 0) + stock });
  }
  return [...m.values()].sort((x, y) => y.stock - x.stock || x.nombre.localeCompare(y.nombre));
}

/** Las bodegas guardadas, sin confiar en la forma. */
export function normalizarBodegas(v: unknown): BodegaDropshipper[] {
  return lista(v)
    .map((b) => b as Record<string, unknown>)
    .filter((b) => b && typeof b.nombre === "string" && b.nombre.trim())
    .map((b) => ({
      bodega: String(b.bodega ?? b.nombre).slice(0, 40),
      nombre: String(b.nombre).trim().slice(0, 120),
      stock: Math.max(0, Math.round(Number(b.stock) || 0)),
      desde: typeof b.desde === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.desde) ? b.desde : null,
    }));
}

/**
 * El `desde` de cada bodega: el que ya tenía si seguía con stock; si aparece ahora, hoy. La primera lectura (sin nada guardado todavía, `primera`) no
 * sabe desde cuándo estaban: quedan sin fecha y no cuentan como nuevas.
 */
export function conDesde(nuevas: Omit<BodegaDropshipper, "desde">[], previas: BodegaDropshipper[] | null, hoy: string): BodegaDropshipper[] {
  return nuevas.map((b) => {
    if (!previas) return { ...b, desde: null };
    const antes = previas.find((p) => p.bodega === b.bodega);
    return { ...b, desde: antes ? antes.desde : hoy };
  });
}

/**
 * Las ventas de cada artículo en las bodegas de los dropshippers desde `desde` (día de la remisión), con la misma regla de las nuestras: la devolución se
 * cuenta en el día de su remisión y una anulada no cuenta. Por artículo, la lista de bodegas (por nombre) con salidas y devueltas.
 */
export function ventasDropshippers(remisiones: readonly FilaDetalleEffi[], devoluciones: readonly FilaDetalleEffi[], desde: string): Map<string, VentasBodegaDropshipper[]> {
  const id = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
  const bodegaDe = (f: FilaDetalleEffi) => (String(f.vigente ?? "") === "1" && typeof f.nombre_bodega === "string" && f.nombre_bodega.trim() && !esBodegaNuestra(f.nombre_bodega) ? f.nombre_bodega.trim() : null);
  const porArticulo = new Map<string, Map<string, VentasBodegaDropshipper>>();
  const sumar = (articulo: string, nombre: string, campo: "salidas" | "devueltas", n: number) => {
    const m = porArticulo.get(articulo) ?? new Map<string, VentasBodegaDropshipper>();
    const k = sinTildes(nombre);
    const v = m.get(k) ?? { nombre, salidas: 0, devueltas: 0 };
    v[campo] += n;
    m.set(k, v);
    porArticulo.set(articulo, m);
  };
  const enVentana = new Set<string>();
  for (const r of remisiones) {
    const nombre = bodegaDe(r);
    const dia = typeof r.fecha_trans === "string" ? r.fecha_trans.slice(0, 10) : "";
    const articulo = id(r.articulo);
    const n = Math.round(Number(r.cantidad));
    if (!nombre || !articulo || !/^\d{4}-\d{2}-\d{2}$/.test(dia) || dia < desde || !Number.isFinite(n) || n <= 0) continue;
    if (id(r.id_remision_v)) enVentana.add(id(r.id_remision_v));
    sumar(articulo, nombre, "salidas", n);
  }
  for (const d of devoluciones) {
    const nombre = bodegaDe(d);
    const articulo = id(d.articulo);
    const n = Math.round(Number(d.cantidad));
    if (!nombre || !articulo || !enVentana.has(id(d.id_remision_v)) || !Number.isFinite(n) || n <= 0) continue;
    sumar(articulo, nombre, "devueltas", n);
  }
  return new Map([...porArticulo].map(([a, m]) => [a, [...m.values()].sort((x, y) => y.salidas - x.salidas || x.nombre.localeCompare(y.nombre))]));
}

/** Las ventas guardadas, sin confiar en la forma. */
export function normalizarVentasBodegas(v: unknown): VentasBodegaDropshipper[] {
  return lista(v)
    .map((b) => b as Record<string, unknown>)
    .filter((b) => b && typeof b.nombre === "string" && b.nombre.trim())
    .map((b) => ({ nombre: String(b.nombre).trim().slice(0, 120), salidas: Math.max(0, Math.round(Number(b.salidas) || 0)), devueltas: Math.max(0, Math.round(Number(b.devueltas) || 0)) }));
}

export interface BodegaConVentas extends BodegaDropshipper {
  /** Ventas netas en 30 días desde esa bodega; null si todavía no hay lectura de ventas. */
  netas30: number | null;
  /** Con stock, no es nueva y sin ventas netas en 30 días: hay que preguntarle al dropshipper. */
  verificar: boolean;
}

/**
 * Cada bodega con sus ventas de 30 días y si hay que verificarla («Verificar con dropshipper», la regla de Dropi): con stock, con al menos `dias_nuevo`
 * días desde que el sistema la vio (o sin fecha: ya estaba) y sin ventas netas en 30 días. Sin lectura de ventas no se juzga.
 */
export function bodegasConVentas(bodegas: BodegaDropshipper[], ventas: VentasBodegaDropshipper[] | null, hoy: string, reglas: { dias_nuevo: number }): BodegaConVentas[] {
  return bodegas.map((b) => {
    const v = ventas?.find((x) => sinTildes(x.nombre) === sinTildes(b.nombre));
    const netas30 = ventas ? (v ? v.salidas - v.devueltas : 0) : null;
    const dias = b.desde ? (Date.parse(`${hoy}T12:00:00Z`) - Date.parse(`${b.desde}T12:00:00Z`)) / 86_400_000 : Infinity;
    return { ...b, netas30, verificar: netas30 !== null && b.stock > 0 && dias >= reglas.dias_nuevo && netas30 <= 0 };
  });
}
