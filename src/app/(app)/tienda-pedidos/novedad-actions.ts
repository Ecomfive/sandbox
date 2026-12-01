"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { getUsuarioActual } from "@/lib/auth";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { createServiceClient } from "@/lib/supabase/server";
import { claveNovedad, leerNotaGestion, lineaGestionada, type GuiaConNovedad } from "@/lib/tienda/novedades-servientrega";

// «Ya la gestioné» (1 dic 2026): la asesora habló con el cliente por la novedad de Servientrega del pedido. La novedad deja de salir en rojo y en la vista
// «Novedad Servientrega», y queda en la cronología con lo que hizo. No escribe en Shopify. Si Servientrega pone otra novedad, vuelve a salir.

const MODULOS_ASESORA = ["tienda-pedidos", "tienda-confirmacion"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function marcarNovedadGestionada(ordenId: string, notaCruda: unknown): Promise<{ ok: true } | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !MODULOS_ASESORA.some((m) => usuario.modulos.includes(m) && !usuario.modulosSoloLectura.includes(m))) return { error: "No tienes permiso para gestionar este pedido." };
  if (!UUID.test(String(ordenId ?? ""))) return { error: "Pedido no válido." };
  const leida = leerNotaGestion(notaCruda);
  if ("error" in leida) return leida;
  const supabase = createServiceClient();
  const { data: o } = await supabase.from("ven_ordenes").select("id, numero, unidad_id, fin_unidades(nombre, pais_id, clase)").eq("id", ordenId).maybeSingle();
  const unidad = (o ? (Array.isArray(o.fin_unidades) ? o.fin_unidades[0] : o.fin_unidades) : null) as { nombre: string; pais_id: string; clase: string } | null;
  if (!o || !unidad || unidad.clase !== "tienda") return { error: "No se encontró el pedido." };
  if (!puedeVerUnidad(await cargarTiendasPermitidas(), (o.unidad_id as string | null) ?? null)) return { error: "No se encontró el pedido." };
  if (usuario.paisesPermitidos !== null) {
    const { data: pais } = await supabase.from("paises").select("codigo").eq("id", unidad.pais_id).maybeSingle();
    if (!puedeVerPais(usuario.paisesPermitidos, (pais?.codigo as string | undefined) ?? null)) return { error: "No se encontró el pedido." };
  }
  // La guía más nueva del pedido, que es la que está en novedad.
  const { data: guias, error } = await supabase
    .from("tienda_guias")
    .select("guia, estado, estado_grupo, ultimo_motivo, fecha_estado, fecha_emision, visitas_sin_entregar")
    .eq("orden_id", ordenId)
    .order("fecha_emision", { ascending: false, nullsFirst: false })
    .order("fecha_estado", { ascending: false, nullsFirst: false })
    .limit(1);
  if (error) return { error: "No se pudo leer la guía del pedido." };
  const g = guias?.[0] as (GuiaConNovedad & { estado_grupo: string }) | undefined;
  if (!g || g.estado_grupo !== "novedad") return { error: "La guía de este pedido ya no está en novedad: Servientrega la movió." };
  const { error: eU } = await supabase
    .from("tienda_guias")
    .update({ novedad_gestionada: claveNovedad(g), novedad_gestionada_por: usuario.id, novedad_gestionada_en: new Date().toISOString() })
    .eq("guia", g.guia);
  if (eU) return { error: /novedad_/.test(eU.message) ? "Falta correr en Supabase la migración 0382 (novedades de Servientrega)." : "No se pudo guardar." };
  const quien = (usuario.nombre || usuario.email || "Alguien").trim();
  const linea = lineaGestionada(g, leida.nota);
  await supabase.from("ven_orden_notas").insert({ orden_id: ordenId, texto: linea, autor: quien });
  await registrarAuditoria({ accion: "atc_novedad_servientrega", entidad: "ven_ordenes", entidadId: ordenId, detalle: `${unidad.nombre} ${o.numero}: ${linea}`.slice(0, 500) });
  revalidatePath("/tienda-pedidos");
  return { ok: true };
}
