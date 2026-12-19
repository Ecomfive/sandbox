"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { compraLlevaProducto } from "@/lib/compras/desde-filtro";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { createServiceClient } from "@/lib/supabase/server";

const TABLA = "wms_filtro_productos";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Filtro de productos › «Pasar a Compras»: tras crear la compra desde la fila de Filtro, la marca «Aprobado» y la enlaza con
 * esa compra. Solo si la compra lleva el producto (o una variante): si se quitó antes de guardar, Filtro no se toca.
 */
export async function enlazarFiltroConCompra(filtroId: string, compraId: string): Promise<{ aviso?: string; error?: string }> {
  if (typeof filtroId !== "string" || typeof compraId !== "string" || !UUID.test(filtroId) || !UUID.test(compraId)) return { error: "Datos no válidos." };
  const acceso = await exigirAcceso({ modulo: "compras", escritura: true, filaDePais: { tabla: TABLA, id: filtroId } });
  if (acceso.error !== undefined) return { error: acceso.error };
  const supabase = createServiceClient();

  const [{ data: filtro }, { data: compra }, { data: items }] = await Promise.all([
    supabase.from(TABLA).select("nombre, sku_maestro_id").eq("id", filtroId).maybeSingle(),
    supabase.from("wms_compras").select("codigo, nombre").eq("id", compraId).maybeSingle(),
    supabase.from("wms_compra_items").select("sku_maestro_id").eq("compra_id", compraId),
  ]);
  if (!filtro || !compra) return { error: "No se encontró el producto de Filtro o la compra." };
  const sku = filtro.sku_maestro_id as string | null;
  if (!sku) return { aviso: "El producto de Filtro no tiene producto elegido: Filtro no se cambió." };
  const { data: hijos } = await supabase.from("skus_maestros").select("id").eq("padre_id", sku);
  const skusCompra = (items ?? []).map((i) => (i.sku_maestro_id as string | null) ?? null);
  if (!compraLlevaProducto(sku, (hijos ?? []).map((h) => h.id as string), skusCompra)) {
    return { aviso: `La compra no lleva «${filtro.nombre}»: en Filtro de productos sigue igual.` };
  }

  const ahora = new Date().toISOString();
  let { error } = await supabase.from(TABLA).update({ estado_registro: "aprobado", compra_id: compraId, actualizado_en: ahora }).eq("id", filtroId);
  // Sin la migración 1043 todavía: se marca «Aprobado» igual, sin el enlace.
  if (error && /compra_id/.test(error.message)) ({ error } = await supabase.from(TABLA).update({ estado_registro: "aprobado", actualizado_en: ahora }).eq("id", filtroId));
  if (error) return { error: "La compra se creó, pero Filtro de productos no se pudo marcar «Aprobado»." };

  const codigo = (compra.codigo as string | null) ?? (compra.nombre as string | null) ?? "";
  await registrarAuditoria({ accion: "pasar_filtro_a_compras", entidad: TABLA, entidadId: filtroId, detalle: `${filtro.nombre} → ${codigo}` });
  revalidatePath("/filtro-productos");
  return { aviso: `«${filtro.nombre}» quedó «Aprobado» en Filtro de productos.` };
}
