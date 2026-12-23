// El detalle de cada orden de Dropi (extensión 0.15.0, 21 dic 2026, revisión de septiembre de María José): el listado de pedidos no trae la cantidad de cada producto,
// ni lo que Dropi le paga al proveedor, ni el flete; el detalle de cada orden (/api/orders/myorders/<número>) sí. Aquí: qué órdenes faltan por leer (se le pasan al
// lector) y cómo se guarda lo que él sube (migración 1065). Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { cargarLineasGuardadas, emparejarPorId, type LineaGuardada } from "./emparejar-lineas";
import { PRIMERA_LECTURA_DESDE } from "./partes";

/** Cuántas órdenes se piden al detalle por lectura (Dropi limita a unas 90 consultas por minuto: 6.000 son más de una hora). Primero septiembre de 2026 en adelante, de las más viejas a las nuevas. */
export const MAX_DETALLES = 6000;
/** Desde cuándo van primero: el mes que se está cerrando. */
export const DETALLE_PRIORITARIO_DESDE = "2026-09-01";
/** Filas por respuesta de Supabase (su tope). */
const TAMANO_PAGINA = 1000;

/** Lo que sube el lector por cada orden. */
export interface DetalleOrden {
  id: number;
  status?: string | null;
  ganancia: number | null;
  flete: number | null;
  descuento: number | null;
  lineas: { product_id: number | null; variation_id: number | null; quantity: number | null; precio_proveedor: number | null }[];
}

const numero = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const dinero = (v: unknown): number | null => {
  const n = numero(v);
  return n === null ? null : Math.round(n * 100) / 100;
};
const entero = (v: unknown): number | null => {
  const n = numero(v);
  return n !== null && Number.isSafeInteger(n) && n >= 0 ? n : null;
};

/** Las filas que se guardan del detalle de las órdenes: una por orden en `dropi_orden_montos` y una por producto en `dropi_orden_lineas` (cantidad leída). */
export function filasDeDetalle(paisId: string, detalles: DetalleOrden[]) {
  const montos = new Map<string, { pais_id: string; orden_referencia: string; ganancia_proveedor: number | null; flete: number | null; descuento: number | null; leido_en: string }>();
  const lineas: { pais_id: string; orden_referencia: string; linea: number; dropi_producto_id: number | null; variacion_id: number | null; cantidad: number; cantidad_leida: true; precio_proveedor: number | null }[] = [];
  const ahora = new Date().toISOString();
  for (const d of detalles) {
    const id = entero(d?.id);
    if (id === null || id === 0) continue;
    const ref = String(id);
    montos.set(ref, { pais_id: paisId, orden_referencia: ref, ganancia_proveedor: dinero(d.ganancia), flete: dinero(d.flete), descuento: dinero(d.descuento), leido_en: ahora });
    (Array.isArray(d.lineas) ? d.lineas : []).forEach((l, i) => {
      const q = numero(l?.quantity);
      // La cantidad de Dropi viene como «3.00»: debe ser un entero de 1 en adelante; si no, 1 (nunca deja la línea en cero).
      const cantidad = q !== null && Number.isInteger(q) && q >= 1 && q <= 100000 ? q : 1;
      lineas.push({ pais_id: paisId, orden_referencia: ref, linea: i + 1, dropi_producto_id: entero(l?.product_id), variacion_id: entero(l?.variation_id), cantidad, cantidad_leida: true, precio_proveedor: dinero(l?.precio_proveedor) });
    });
  }
  return { montos: [...montos.values()], lineas };
}

type LineaDetalle = ReturnType<typeof filasDeDetalle>["lineas"][number];

/**
 * El detalle no trae los nombres y puede dar los productos en otro orden que el listado: cada línea toma el nombre, el SKU de Dropi y el precio de la
 * línea guardada de SU producto (por ID), no los de la que ocupaba su lugar.
 */
export function ponerNombres(lineas: LineaDetalle[], guardadas: Map<string, LineaGuardada[]>): (LineaDetalle & Pick<LineaGuardada, "nombre" | "sku_dropi" | "precio">)[] {
  const porOrden = new Map<string, LineaDetalle[]>();
  for (const l of lineas) porOrden.set(l.orden_referencia, [...(porOrden.get(l.orden_referencia) ?? []), l]);
  return [...porOrden].flatMap(([ref, suyas]) => {
    const pareja = emparejarPorId(suyas, guardadas.get(ref) ?? []);
    return suyas.map((l, i) => ({ ...l, nombre: pareja[i]?.nombre ?? null, sku_dropi: pareja[i]?.sku_dropi ?? null, precio: pareja[i]?.precio ?? null }));
  });
}

function* enLotes<T>(items: T[], tamano: number): Generator<T[]> {
  for (let i = 0; i < items.length; i += tamano) yield items.slice(i, i + tamano);
}

/** Guarda el detalle de las órdenes que subió el lector (sin la migración 1065, solo avisa y no guarda nada). */
export async function ingerirDetalles(supabase: SupabaseClient, codigoPais: string, detalles: DetalleOrden[], log: (texto: string) => void = () => {}) {
  const { data: pais } = await supabase.from("paises").select("id").eq("codigo", codigoPais.toUpperCase()).maybeSingle();
  if (!pais) throw new Error(`No existe el país ${codigoPais}.`);
  const { montos, lineas } = filasDeDetalle(pais.id as string, detalles);
  // Las órdenes de varios productos llevan además el nombre de cada uno (por su ID); van en lotes aparte porque las de uno solo no lo tocan.
  // Se arman antes de guardar nada: si fallara la lectura, la orden no queda marcada como leída y se vuelve a pedir.
  const cuantas = new Map<string, number>();
  for (const l of lineas) cuantas.set(l.orden_referencia, (cuantas.get(l.orden_referencia) ?? 0) + 1);
  const deVarios = lineas.filter((l) => cuantas.get(l.orden_referencia)! > 1);
  const conNombre = deVarios.length ? ponerNombres(deVarios, await cargarLineasGuardadas(supabase, pais.id as string, deVarios.map((l) => l.orden_referencia))) : [];
  const lotes = [...enLotes(lineas.filter((l) => cuantas.get(l.orden_referencia) === 1), 1000), ...enLotes(conNombre, 1000)];
  for (const lote of enLotes(montos, 500)) {
    const { error } = await supabase.from("dropi_orden_montos").upsert(lote, { onConflict: "pais_id,orden_referencia" });
    if (error) {
      log(`No se guardó el detalle de las órdenes (${error.message}). ¿Falta correr la migración 1065?`);
      return { montos: 0, lineas: 0 };
    }
  }
  for (const lote of lotes) {
    const { error } = await supabase.from("dropi_orden_lineas").upsert(lote, { onConflict: "pais_id,orden_referencia,linea" });
    if (error) throw new Error(`Error guardando las cantidades de las órdenes: ${error.message}`);
  }
  return { montos: montos.length, lineas: lineas.length };
}

/** Los números de las órdenes de un país que todavía no se han leído al detalle: primero de septiembre de 2026 en adelante, luego lo anterior; con tope. */
export async function cargarOrdenesSinDetalle(supabase: SupabaseClient, codigoPais: string, hoy = new Date().toISOString().slice(0, 10)): Promise<number[]> {
  const codigo = codigoPais.toLowerCase();
  // Solo Panamá por ahora (la hoja de costos y la revisión de septiembre son de Panamá).
  if (codigo !== "pa") return [];
  const { data: pais } = await supabase.from("paises").select("id").eq("codigo", codigo.toUpperCase()).maybeSingle();
  if (!pais) return [];
  const desdePrimera = PRIMERA_LECTURA_DESDE.pa ?? DETALLE_PRIORITARIO_DESDE;
  const tramos: [string, string][] = [[DETALLE_PRIORITARIO_DESDE, hoy]];
  if (desdePrimera < DETALLE_PRIORITARIO_DESDE) tramos.push([desdePrimera, "2026-08-31"]);
  const ids: number[] = [];
  for (const [desde, hasta] of tramos) {
    if (ids.length >= MAX_DETALLES) break;
    // Supabase corta cada respuesta a 1.000 filas: se pide por páginas hasta juntar las que faltan o hasta que no haya más.
    for (let pagina = 0; ids.length < MAX_DETALLES; pagina++) {
      const { data, error } = await supabase
        .rpc("dropi_ordenes_sin_detalle", { p_pais: pais.id, p_desde: desde, p_hasta: hasta, p_max: MAX_DETALLES })
        .range(pagina * TAMANO_PAGINA, (pagina + 1) * TAMANO_PAGINA - 1);
      if (error) return ids;
      const filas = (data ?? []) as { referencia: string }[];
      for (const f of filas) {
        const n = Number(f.referencia);
        if (Number.isSafeInteger(n) && n > 0 && ids.length < MAX_DETALLES) ids.push(n);
      }
      if (filas.length < TAMANO_PAGINA) break;
    }
  }
  return ids;
}
