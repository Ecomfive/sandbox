// La factura de una compra, enlazada a su línea del libro (10 dic 2026, migración 1016). La línea es la que crea la
// conciliación bancaria al desglosar un pago de Compras › Pagos asignados: clave `conc-pago:<pago>:<marca>`.
// Aquí va lo puro (con prueba) y la copia del archivo, que usan la conciliación y «Pagos asignados».

import type { SupabaseClient } from "@supabase/supabase-js";
import { clavePagoCompra } from "@/lib/conciliacion/pago-compra";
import { BUCKET_COMPROBANTES, tipoComprobante } from "@/lib/finanzas/comprobantes-servidor";

/** Carpeta de las facturas de compras en el bucket privado «wms-compras». */
export const CARPETA_FACTURAS = "facturas-compras/";
const BUCKET_COMPRAS = "wms-compras";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** La ruta de una factura tiene que ser de la carpeta de ESA compra: `facturas-compras/<compra>/<archivo>`, sin subir de carpeta. */
export function rutaEsFacturaDeCompra(ruta: unknown, compraId: string): ruta is string {
  if (typeof ruta !== "string" || !UUID.test(compraId)) return false;
  const prefijo = `${CARPETA_FACTURAS}${compraId}/`;
  if (!ruta.startsWith(prefijo)) return false;
  const resto = ruta.slice(prefijo.length);
  return resto.length > 0 && resto.length <= 200 && !resto.includes("/") && !resto.includes("\\") && !resto.includes("..");
}

/** Dónde queda la copia de la factura en el libro: una por movimiento (cambiar la factura la reemplaza). */
export const rutaFacturaEnLibro = (movimientoId: string, extension: string) => `movimientos/${movimientoId}/factura-compra.${extension}`;

export interface MarcaConFactura {
  /** `compras_pagos_finanzas.id`. */
  marcaId: string;
  /** `compras_pagos_comprobantes.id`. */
  pagoId: string | null;
  facturaRuta: string | null;
}

/** De las marcas de pago, la clave del movimiento del libro de cada una que tiene factura y pago. */
export function clavesConFactura(marcas: MarcaConFactura[]): { clave: string; ruta: string }[] {
  return marcas.filter((m): m is MarcaConFactura & { pagoId: string; facturaRuta: string } => !!m.pagoId && !!m.facturaRuta).map((m) => ({ clave: clavePagoCompra(m.pagoId, m.marcaId), ruta: m.facturaRuta }));
}

/**
 * Copia la factura de cada compra a su línea del libro, si esa línea ya existe (el pago ya se concilió con el banco).
 * Se filtra por los pagos recién desglosados o por una compra. Nunca lanza: devuelve cuántas enlazó. Repetirlo reemplaza
 * la copia (misma ruta), no la duplica.
 */
export async function enlazarFacturasAlLibro(supabase: SupabaseClient, filtro: { pagoIds?: string[]; compraId?: string }, quien: string | null): Promise<number> {
  try {
    let consulta = supabase.from("compras_pagos_finanzas").select("id, comprobante_id, wms_compras(factura_ruta, factura_nombre)");
    if (filtro.compraId) consulta = consulta.eq("compra_id", filtro.compraId);
    else if (filtro.pagoIds?.length) consulta = consulta.in("comprobante_id", filtro.pagoIds);
    else return 0;
    const { data, error } = await consulta.limit(2000);
    if (error) return 0;
    const nombreDe = new Map<string, string | null>();
    const marcas: MarcaConFactura[] = ((data ?? []) as Record<string, unknown>[]).map((m) => {
      const c = (Array.isArray(m.wms_compras) ? m.wms_compras[0] : m.wms_compras) as { factura_ruta: string | null; factura_nombre: string | null } | null;
      if (c?.factura_ruta) nombreDe.set(c.factura_ruta, c.factura_nombre ?? null);
      return { marcaId: m.id as string, pagoId: (m.comprobante_id as string | null) ?? null, facturaRuta: c?.factura_ruta ?? null };
    });
    const pares = clavesConFactura(marcas);
    if (!pares.length) return 0;
    const { data: movs } = await supabase.from("fin_movimientos").select("id, origen_clave").in("origen_clave", pares.map((p) => p.clave));
    const movDe = new Map(((movs ?? []) as { id: string; origen_clave: string }[]).map((m) => [m.origen_clave, m.id]));
    let enlazadas = 0;
    const bajados = new Map<string, Uint8Array | null>();
    for (const p of pares) {
      const movId = movDe.get(p.clave);
      if (!movId) continue;
      if (!bajados.has(p.ruta)) {
        const { data: archivo } = await supabase.storage.from(BUCKET_COMPRAS).download(p.ruta);
        bajados.set(p.ruta, archivo ? new Uint8Array(await archivo.arrayBuffer()) : null);
      }
      const bytes = bajados.get(p.ruta);
      if (!bytes) continue;
      const tipo = tipoComprobante(bytes);
      if (!tipo) continue;
      const destino = rutaFacturaEnLibro(movId, tipo.extension);
      const subida = await supabase.storage.from(BUCKET_COMPROBANTES).upload(destino, bytes, { contentType: tipo.tipo, upsert: true });
      if (subida.error) continue;
      const { error: errAdjunto } = await supabase
        .from("fin_movimiento_adjuntos")
        .upsert({ movimiento_id: movId, ruta: destino, nombre: `Factura de la compra.${tipo.extension}`.slice(0, 200), tipo: tipo.tipo, tamano: bytes.length, creado_por: quien }, { onConflict: "ruta", ignoreDuplicates: true });
      if (!errAdjunto) enlazadas++;
    }
    return enlazadas;
  } catch {
    return 0;
  }
}
