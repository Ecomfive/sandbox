"use server";

// Despacho › pistoleo (22 dic 2026, punto 13 del pedido de Reportería de pedidos): cada lectura de la pistola y quitar una lectura equivocada.

import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { sinAccesoATiendas } from "@/lib/tienda/acceso";
import { registrarAuditoria } from "@/lib/auditoria";
import { diaEnPanama } from "@/lib/dia-panama";
import { filasMondayDe } from "@/lib/tienda/entregas-monday";
import { avisoDeSeccion, defTipo, esTipoPistoleo, normalizarNumero } from "@/lib/despacho/pistoleo";
import { buscarPedido, unidadDeTiendaId } from "@/lib/despacho/pistoleo-datos";
import { COLUMNAS_PAGO, EN_ESPERA_DE_PAGO, esperaPago, type PagoDePedido } from "@/lib/tienda/pago-anticipado";

const MODULO = "despacho";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ResultadoLectura =
  | { error: string }
  | { ok: true; id: string; numero: string; encontrado: boolean; aviso: string | null; repetido?: false }
  | { ok: true; repetido: true; numero: string };

/** Una lectura de la pistola: el tipo y la tienda los eligió la persona para la tanda; la pistola manda solo el N.º de pedido. */
export async function pistolear(tipo: string, tiendaId: string, texto: string): Promise<ResultadoLectura> {
  if (!esTipoPistoleo(tipo)) return { error: "Elige qué se está pistoleando." };
  if (!UUID.test(tiendaId)) return { error: "Elige la tienda de la tanda." };
  const numero = normalizarNumero(texto);
  if (!numero) return { error: "La pistola no leyó un número de pedido." };

  const supabase = createServiceClient();
  const { data: tienda } = await supabase.from("tiendas").select("id, nombre, pais_id").eq("id", tiendaId).maybeSingle();
  if (!tienda) return { error: "No se encontró la tienda." };
  const acceso = await exigirAcceso({ modulo: MODULO, escritura: true, paisId: tienda.pais_id as string });
  if (acceso.error || !acceso.usuario) return { error: acceso.error ?? "No hay sesión activa." };
  const sinTienda = await sinAccesoATiendas(supabase, [tiendaId]);
  if (sinTienda) return { error: sinTienda };

  const ordenId = await buscarPedido(supabase, await unidadDeTiendaId(supabase, tienda.nombre as string), numero);
  // Un pago por adelantado sin acreditar no sale (27 dic 2026): la lectura no se guarda, para que no entre en la guía del día.
  if (ordenId && defTipo(tipo).grupo === "asignacion") {
    const { data: pago, error: ePago } = await supabase.from("ven_ordenes").select(COLUMNAS_PAGO).eq("id", ordenId).maybeSingle();
    if (ePago) return { error: "No se pudo revisar el pago del pedido. Vuelve a pistolearlo." };
    if (esperaPago(pago as unknown as PagoDePedido)) return { error: `No mandes el pedido ${numero}. ${EN_ESPERA_DE_PAGO}` };
  }
  const { data, error } = await supabase
    .from("despacho_pistoleo")
    .insert({
      pais_id: tienda.pais_id,
      tienda_id: tiendaId,
      tipo,
      numero,
      orden_id: ordenId,
      dia: diaEnPanama(),
      leido_por: acceso.usuario.id,
      leido_por_nombre: acceso.usuario.nombre ?? acceso.usuario.email ?? null,
    })
    .select("id")
    .single();
  if (error) {
    if (error.code === "23505") return { ok: true, repetido: true, numero };
    if (/despacho_pistoleo/.test(error.message)) return { error: "Falta correr la migración 1075 (pistoleo de despacho)." };
    return { error: "No se pudo guardar la lectura." };
  }
  let aviso: string | null = null;
  if (ordenId && (tipo === "devolucion_servientrega" || tipo === "devolucion_delivery")) {
    const [guias, reparto] = await Promise.all([supabase.from("tienda_guias").select("guia").eq("orden_id", ordenId).limit(1), filasMondayDe(supabase, [ordenId], "item_id, estado_grupo")]);
    // Si no se pudo leer cómo salió, no se avisa: la lectura ya quedó guardada.
    if (!guias.error && !reparto.error)
      aviso = avisoDeSeccion(tipo, { servientrega: (guias.data ?? []).length > 0, ciudad: (reparto.data ?? []).some((f) => !["sin_estado", "cancelado"].includes(String(f.estado_grupo))) });
  }
  revalidatePath("/despacho");
  return { ok: true, id: data.id as string, numero, encontrado: !!ordenId, aviso };
}

/** Quita una lectura equivocada (no se borra: queda anulada, con quién la quitó). */
export async function quitarLectura(id: string): Promise<{ error?: string }> {
  if (!UUID.test(id)) return { error: "Lectura no válida." };
  const supabase = createServiceClient();
  const { data: fila } = await supabase.from("despacho_pistoleo").select("id, pais_id, tienda_id, tipo, numero, anulado_en").eq("id", id).maybeSingle();
  if (!fila || fila.anulado_en) return { error: "La lectura ya no está." };
  const acceso = await exigirAcceso({ modulo: MODULO, escritura: true, paisId: fila.pais_id as string });
  if (acceso.error || !acceso.usuario) return { error: acceso.error ?? "No hay sesión activa." };
  const sinTienda = await sinAccesoATiendas(supabase, [fila.tienda_id as string]);
  if (sinTienda) return { error: sinTienda };

  const { error } = await supabase
    .from("despacho_pistoleo")
    .update({ anulado_en: new Date().toISOString(), anulado_por_nombre: acceso.usuario.nombre ?? acceso.usuario.email ?? null })
    .eq("id", id)
    .is("anulado_en", null);
  if (error) return { error: "No se pudo quitar la lectura." };
  await registrarAuditoria({
    accion: "quitar_lectura_pistoleo",
    entidad: "despacho_pistoleo",
    entidadId: id,
    detalle: `${defTipo(fila.tipo as never).etiqueta} · pedido ${fila.numero}`,
  });
  revalidatePath("/despacho");
  return {};
}
