"use server";

import { compraCuenta } from "@/lib/compras/cuenta";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { createServiceClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PedirPendiente {
  codigo: string;
  nombre: string;
  cantidad: number | null;
}

/**
 * Los países donde se decidió «Pedir» este producto en «Dónde se vende» (Producto) y todavía no hay compra suya allí (18 dic 2026,
 * pedido de Hernán): el aviso para quien arma la compra. Sin la migración 1042 o sin acceso, no avisa nada.
 */
export async function pedirPendienteDe(skuId: string): Promise<{ paises: PedirPendiente[] }> {
  const acceso = await exigirAcceso({ modulo: "compras" });
  if (acceso.error !== undefined || !UUID.test(skuId)) return { paises: [] };
  const supabase = createServiceClient();
  const [pedir, lineas] = await Promise.all([
    supabase.from("producto_mercado").select("cantidad, paises(codigo, nombre)").eq("sku_maestro_id", skuId).eq("decision", "pedir"),
    supabase.from("wms_compra_items").select("wms_compras(etapa, anulada_en, paises(codigo))").eq("sku_maestro_id", skuId),
  ]);
  if (pedir.error) return { paises: [] };
  const uno = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
  const comprados = new Set<string>();
  for (const l of (lineas.data ?? []) as { wms_compras: unknown }[]) {
    const c = uno(l.wms_compras as { etapa: string; anulada_en: string | null; paises: unknown } | null);
    if (!c || !compraCuenta({ etapa: c.etapa, anulada: c.anulada_en })) continue;
    const pais = uno(c.paises as { codigo: string } | { codigo: string }[] | null)?.codigo;
    if (pais) comprados.add(pais);
  }
  const paises = ((pedir.data ?? []) as { cantidad: number | null; paises: unknown }[]).flatMap((f) => {
    const p = uno(f.paises as { codigo: string; nombre: string } | { codigo: string; nombre: string }[] | null);
    if (!p || comprados.has(p.codigo) || !puedeVerPais(acceso.usuario.paisesPermitidos, p.codigo)) return [];
    return [{ codigo: p.codigo, nombre: p.nombre, cantidad: f.cantidad === null ? null : Number(f.cantidad) }];
  });
  return { paises: paises.sort((a, b) => a.nombre.localeCompare(b.nombre, "es")) };
}
