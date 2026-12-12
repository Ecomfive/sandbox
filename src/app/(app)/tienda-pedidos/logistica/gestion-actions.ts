"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { leerNotaLogistica } from "@/lib/tienda/logistica-gestion";

// Logística › «Gestionado» (12 dic 2026): saca un pedido de las listas de pendientes (o lo vuelve a poner). No escribe en Shopify.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Permiso = { error: string; usuario?: undefined; id?: undefined } | { error?: undefined; usuario: NonNullable<Awaited<ReturnType<typeof exigirAcceso>>["usuario"]>; id: string };

async function permitido(ordenId: unknown): Promise<Permiso> {
  if (!UUID.test(String(ordenId ?? ""))) return { error: "Pedido no válido." };
  const id = String(ordenId);
  const acceso = await exigirAcceso({ modulo: "tienda-logistica", escritura: true, registros: { tabla: "ven_ordenes", ids: [id] } });
  if (!acceso.usuario) return { error: acceso.error ?? "No tienes permiso para gestionar este pedido." };
  return { usuario: acceso.usuario, id };
}

/** Marca el pedido como gestionado. `huella` es cómo está hoy (etapa y estado de la guía): si cambia, vuelve a la lista. */
export async function marcarGestionadoLogistica(ordenId: string, notaCruda: unknown, huella: unknown): Promise<{ ok: true } | { error: string }> {
  const p = await permitido(ordenId);
  if (p.error !== undefined) return { error: p.error };
  const leida = leerNotaLogistica(notaCruda);
  if ("error" in leida) return leida;
  const h = typeof huella === "string" && huella.length <= 120 ? huella : null;
  const supabase = createServiceClient();
  const { data: o } = await supabase.from("ven_ordenes").select("numero, fin_unidades(nombre)").eq("id", p.id).maybeSingle();
  if (!o) return { error: "No se encontró el pedido." };
  const nombre = (p.usuario.nombre || p.usuario.email || "Alguien").trim();
  const { error } = await supabase.from("tienda_logistica_gestion").upsert(
    { orden_id: p.id, gestionada_en: new Date().toISOString(), gestionada_por: p.usuario.id, gestionada_por_nombre: nombre, nota: leida.nota, huella: h },
    { onConflict: "orden_id" },
  );
  if (error) return { error: /tienda_logistica_gestion|schema cache|does not exist/i.test(error.message) ? "Falta correr en Supabase la migración 0392 (Logística › Gestionado)." : "No se pudo guardar." };
  const unidad = (Array.isArray(o.fin_unidades) ? o.fin_unidades[0] : o.fin_unidades) as { nombre: string } | null;
  await registrarAuditoria({ accion: "logistica_gestionado", entidad: "ven_ordenes", entidadId: p.id, detalle: `${unidad?.nombre ?? ""} ${o.numero}${leida.nota ? `: ${leida.nota}` : ""}`.trim().slice(0, 500) });
  revalidatePath("/tienda-pedidos/logistica");
  return { ok: true };
}

/** Vuelve a poner el pedido en las listas de pendientes. */
export async function reabrirLogistica(ordenId: string): Promise<{ ok: true } | { error: string }> {
  const p = await permitido(ordenId);
  if (p.error !== undefined) return { error: p.error };
  const supabase = createServiceClient();
  const { error } = await supabase.from("tienda_logistica_gestion").delete().eq("orden_id", p.id);
  if (error) return { error: "No se pudo reabrir." };
  await registrarAuditoria({ accion: "logistica_reabierto", entidad: "ven_ordenes", entidadId: p.id, detalle: "Volvió a las listas de pendientes de Logística" });
  revalidatePath("/tienda-pedidos/logistica");
  return { ok: true };
}
