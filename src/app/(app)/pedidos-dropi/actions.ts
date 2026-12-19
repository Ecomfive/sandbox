"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModuloEscritura } from "@/lib/auth";
import { RECLAMOS, esReclamo } from "@/lib/dropi/seguimiento-guias";
import { puedeVerPaisId } from "@/lib/seguridad/pais-acceso";
import { createServiceClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Anota de una orden de Dropi el día en que su devolución llegó a despacho y una observación (migración 1049). Cada campo vacío se borra.
 * Devuelve `{ error }` como valor (en producción Next.js oculta el mensaje de una excepción).
 */
export async function guardarSeguimientoOrden(datos: { paisId: string; referencia: string; llegoDespacho: string; observacion: string }): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura("pedidos-dropi");
  const paisId = String(datos.paisId ?? "");
  const referencia = String(datos.referencia ?? "").trim();
  const llego = String(datos.llegoDespacho ?? "").trim();
  const observacion = String(datos.observacion ?? "").trim();
  const supabase = createServiceClient();
  if (!UUID.test(paisId) || !(await puedeVerPaisId(supabase, usuario.paisesPermitidos, paisId))) return { error: "País no válido." };
  if (!/^\d{1,15}$/.test(referencia)) return { error: "Orden no válida." };
  if (llego && (!FECHA.test(llego) || Number.isNaN(new Date(llego).getTime()))) return { error: "La fecha no es válida." };
  if (observacion.length > 1000) return { error: "La observación pasa de 1.000 letras." };

  const { data: orden } = await supabase.from("ordenes").select("id").eq("pais_id", paisId).eq("referencia_externa", referencia).limit(1).maybeSingle();
  if (!orden) return { error: "Esa orden no existe en este país." };

  const { error } = await supabase.from("dropi_orden_seguimiento").upsert(
    { pais_id: paisId, orden_referencia: referencia, llego_despacho: llego || null, observacion: observacion || null, actualizado_por: usuario.id, actualizado_en: new Date().toISOString() },
    { onConflict: "pais_id,orden_referencia" },
  );
  if (error) return { error: /dropi_orden_seguimiento/.test(error.message) ? "Falta correr en Supabase la migración 1049." : "No se pudo guardar." };
  await registrarAuditoria({
    accion: "pedido_dropi_seguimiento",
    entidad: "dropi_orden_seguimiento",
    entidadId: referencia,
    detalle: `Orden ${referencia}: ${llego ? `llegó a despacho el ${llego}` : "sin fecha de llegada"}${observacion ? " · con observación" : ""}`,
  });
  revalidatePath("/pedidos-dropi");
  return {};
}

/**
 * Anota de un siniestro cómo va su reclamo (por reclamar, enviado, pagado por Dropi, devuelto) y en qué cierre de mes se cuenta
 * (migración 1051). Solo para órdenes que hoy están SINIESTRO o INCAUTADO. Un campo vacío se borra.
 */
export async function guardarReclamoSiniestro(datos: { paisId: string; referencia: string; reclamo: string; cierreMes: string }): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura("pedidos-dropi");
  const paisId = String(datos.paisId ?? "");
  const referencia = String(datos.referencia ?? "").trim();
  const reclamo = String(datos.reclamo ?? "").trim();
  const cierreMes = String(datos.cierreMes ?? "").trim();
  const supabase = createServiceClient();
  if (!UUID.test(paisId) || !(await puedeVerPaisId(supabase, usuario.paisesPermitidos, paisId))) return { error: "País no válido." };
  if (!/^\d{1,15}$/.test(referencia)) return { error: "Orden no válida." };
  if (reclamo && !esReclamo(reclamo)) return { error: "Ese estado de reclamo no existe." };
  if (cierreMes && (!/^\d{4}-\d{2}-01$/.test(cierreMes) || Number.isNaN(new Date(cierreMes).getTime()))) return { error: "El mes de cierre no es válido." };

  const { data: orden } = await supabase.from("ordenes").select("estado").eq("pais_id", paisId).eq("referencia_externa", referencia).limit(1).maybeSingle();
  if (!orden) return { error: "Esa orden no existe en este país." };
  if (!["SINIESTRO", "INCAUTADO"].includes(String(orden.estado).trim().toUpperCase())) return { error: "Solo los siniestros llevan reclamo." };

  const { error } = await supabase.from("dropi_orden_seguimiento").upsert(
    { pais_id: paisId, orden_referencia: referencia, reclamo: reclamo || null, cierre_mes: cierreMes || null, actualizado_por: usuario.id, actualizado_en: new Date().toISOString() },
    { onConflict: "pais_id,orden_referencia" },
  );
  if (error) return { error: /reclamo|cierre_mes/.test(error.message) ? "Falta correr en Supabase la migración 1051." : "No se pudo guardar." };
  await registrarAuditoria({
    accion: "pedido_dropi_reclamo",
    entidad: "dropi_orden_seguimiento",
    entidadId: referencia,
    detalle: `Siniestro ${referencia}: ${reclamo ? (RECLAMOS.find((x) => x.valor === reclamo)?.etiqueta ?? reclamo) : "sin estado de reclamo"}${cierreMes ? ` · cierre ${cierreMes.slice(0, 7)}` : ""}`,
  });
  revalidatePath("/pedidos-dropi/seguimiento");
  return {};
}
