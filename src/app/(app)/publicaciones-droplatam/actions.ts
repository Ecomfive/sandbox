"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModuloEscritura } from "@/lib/auth";
import { puedeVerPaisId, SIN_ACCESO_PAIS } from "@/lib/seguridad/pais-acceso";
import { createServiceClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FALTA = "Falta correr la migración 1004 (Droplatam) en la base.";

/** Vincula un producto de Droplatam con su producto de Producto, lo cambia o le quita el vínculo (`skuId` null). Siempre lo decide una persona, como en Dropi, Drop, Effi y Dunamixfy. */
export async function vincularPublicacionDroplatam(
  id: string,
  skuId: string | null,
): Promise<{ ok: true; producto: { id: string; codigo: string; nombre: string } | null } | { error: string }> {
  const usuario = await requireModuloEscritura("publicaciones-droplatam");
  if (typeof id !== "string" || !UUID.test(id) || (skuId !== null && (typeof skuId !== "string" || !UUID.test(skuId)))) return { error: "Datos no válidos." };
  const supabase = createServiceClient();
  const { data: antes, error: errorAntes } = await supabase.from("droplatam_publicaciones").select("nombre, dropi_id, sku_maestro_id, pais_id").eq("id", id).maybeSingle();
  if (errorAntes) return { error: /droplatam_publicaciones|schema cache|does not exist/i.test(errorAntes.message) ? FALTA : "No se pudo leer el producto." };
  if (!antes) return { error: "Ese producto ya no existe. Recarga la página." };
  // Solo un producto de un país de la persona (auditoría de seguridad, 18 nov 2026).
  if (!(await puedeVerPaisId(supabase, usuario.paisesPermitidos, antes.pais_id as string))) return { error: SIN_ACCESO_PAIS };
  let sku: { id: string; codigo: string; nombre: string } | null = null;
  if (skuId) {
    const { data } = await supabase.from("skus_maestros").select("id, codigo, nombre").eq("id", skuId).maybeSingle();
    if (!data) return { error: "Ese producto ya no existe en Producto." };
    sku = { id: data.id as string, codigo: data.codigo as string, nombre: data.nombre as string };
  }
  if ((antes.sku_maestro_id ?? null) === (sku?.id ?? null)) return { ok: true, producto: sku };
  const { error } = await supabase.from("droplatam_publicaciones").update({ sku_maestro_id: sku?.id ?? null, actualizado_en: new Date().toISOString() }).eq("id", id);
  if (error) return { error: "No se pudo guardar el vínculo." };
  const nombre = `${antes.nombre as string} (#${antes.dropi_id as string})`;
  await registrarAuditoria({
    accion: sku ? "vincular_publicacion_droplatam" : "desvincular_publicacion_droplatam",
    entidad: "droplatam_publicaciones",
    entidadId: id,
    detalle: sku ? `${nombre} → ${sku.codigo} ${sku.nombre}` : `${nombre}: se quitó el vínculo con su producto`,
  });
  revalidatePath("/publicaciones-droplatam");
  revalidatePath("/inventario");
  return { ok: true, producto: sku };
}
