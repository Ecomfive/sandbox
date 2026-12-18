"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { compraCuenta } from "@/lib/compras/cuenta";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { createServiceClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CompradoComo {
  id: string;
  codigo: string;
  nombre: string;
  numero: number | null;
}

interface Sku extends CompradoComo {
  padre_id: string | null;
}

/** De esos productos, los que están en alguna compra que cuenta (con variantes, también por las de ellas). */
async function comprados(supabase: ReturnType<typeof createServiceClient>, ids: string[]): Promise<Set<string>> {
  const salida = new Set<string>();
  if (!ids.length) return salida;
  const { data: variantes } = await supabase.from("skus_maestros").select("id, padre_id").in("padre_id", ids);
  const padreDe = new Map((variantes ?? []).map((v) => [v.id as string, v.padre_id as string]));
  const { data } = await supabase.from("wms_compra_items").select("sku_maestro_id, wms_compras(etapa, anulada_en)").in("sku_maestro_id", [...ids, ...padreDe.keys()]);
  for (const l of data ?? []) {
    const compra = (Array.isArray(l.wms_compras) ? l.wms_compras[0] : l.wms_compras) as { etapa: string; anulada_en: string | null } | null;
    if (compra && !compraCuenta({ etapa: compra.etapa, anulada: compra.anulada_en })) continue;
    salida.add(padreDe.get(l.sku_maestro_id as string) ?? (l.sku_maestro_id as string));
  }
  return salida;
}

/** Productos que ya están en Compras y coinciden con lo escrito (nombre, SKU o N.º). */
export async function buscarCompradoComo(skuId: string, consulta: string): Promise<{ candidatos?: CompradoComo[]; error?: string }> {
  const acceso = await exigirAcceso({ modulo: "producto", escritura: true });
  if (acceso.error !== undefined) return { error: acceso.error };
  if (!UUID.test(skuId)) return { error: "Producto no válido." };
  const t = String(consulta ?? "").trim().slice(0, 80);
  if (t.length < 2) return { candidatos: [] };

  const supabase = createServiceClient();
  // El texto de la persona va como valor de un filtro (nunca armado dentro de un `.or()`), y sus comodines de LIKE se escapan.
  const patron = `%${t.replace(/[\\%_]/g, "\\$&")}%`;
  const numero = /^#?\d{1,7}$/.test(t) ? Number(t.replace("#", "")) : null;
  const base = () => supabase.from("skus_maestros").select("id, codigo, nombre, numero, padre_id").is("padre_id", null).neq("id", skuId).order("nombre").limit(40);
  const consultas = [base().ilike("nombre", patron), base().ilike("codigo", patron)];
  if (numero !== null) consultas.push(base().eq("numero", numero));
  const respuestas = await Promise.all(consultas);
  if (respuestas.some((r) => r.error)) return { error: "No se pudo buscar." };

  const vistos = new Map(respuestas.flatMap((r) => (r.data ?? []) as Sku[]).map((f) => [f.id, f]));
  const conCompra = await comprados(supabase, [...vistos.keys()]);
  return {
    candidatos: [...vistos.values()]
      .filter((f) => conCompra.has(f.id))
      .slice(0, 8)
      .map((f) => ({ id: f.id, codigo: f.codigo, nombre: f.nombre, numero: f.numero })),
  };
}

/** Anota con qué producto se compra este (o quita la marca con null). No une ni cambia ninguna de las dos fichas. */
export async function marcarCompradoComo(skuId: string, comoId: string | null): Promise<{ error?: string }> {
  const acceso = await exigirAcceso({ modulo: "producto", escritura: true });
  if (acceso.error !== undefined) return { error: acceso.error };
  if (!UUID.test(skuId) || (comoId !== null && (!UUID.test(comoId) || comoId === skuId))) return { error: "Datos no válidos." };

  const supabase = createServiceClient();
  const { data: filas } = await supabase.from("skus_maestros").select("id, codigo, nombre").in("id", comoId ? [skuId, comoId] : [skuId]);
  const este = filas?.find((f) => f.id === skuId);
  const como = filas?.find((f) => f.id === comoId);
  if (!este || (comoId && !como)) return { error: "El producto ya no existe." };
  if (comoId && !(await comprados(supabase, [comoId])).has(comoId)) return { error: "Ese producto no está en Compras." };

  const { error } = comoId
    ? await supabase.from("producto_comprado_como").upsert({ sku_maestro_id: skuId, como_sku_id: comoId, marcado_por: acceso.usuario.id, marcado_en: new Date().toISOString() })
    : await supabase.from("producto_comprado_como").delete().eq("sku_maestro_id", skuId);
  if (error) return { error: "No se pudo guardar (¿falta la migración 1041?)." };
  await registrarAuditoria({
    accion: "producto_comprado_como",
    entidad: "skus_maestros",
    entidadId: skuId,
    detalle: como ? `${este.nombre}: ya se compra como ${como.codigo} (${como.nombre})` : `${este.nombre}: se quitó «ya se compra como»`,
  });
  revalidatePath("/producto");
  return {};
}
