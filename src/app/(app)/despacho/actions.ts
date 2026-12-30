"use server";

// Despacho › pistoleo (22 dic 2026, punto 13 del pedido de Reportería de pedidos): cada lectura de la pistola y quitar una lectura equivocada.

import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/server";
import { accionBloqueada, MENSAJE_ACCION_BLOQUEADA } from "@/lib/auth";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { sinAccesoATiendas } from "@/lib/tienda/acceso";
import { registrarAuditoria } from "@/lib/auditoria";
import { diaEnPanama } from "@/lib/dia-panama";
import { filasMondayDe } from "@/lib/tienda/entregas-monday";
import { avisoDeSeccion, defTipo, esAsignacionServientrega, esTipoPistoleo, normalizarNumero } from "@/lib/despacho/pistoleo";
import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";
import { buscarPedido, unidadDeTiendaId } from "@/lib/despacho/pistoleo-datos";
import { COLUMNAS_PAGO, EN_ESPERA_DE_PAGO, esperaPago, type PagoDePedido } from "@/lib/tienda/pago-anticipado";
import { conciliarSalidasVenta, deshacerAsignacion, deshacerDevolucionWms, recibirDevolucionWms, soltarApartado } from "@/lib/wms/salidas-venta-servidor";
import { WMS_ACTIVO_DESDE } from "@/lib/wms/wms-activo";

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
  if (esAsignacionServientrega(tipo) && accionBloqueada(acceso.usuario, MODULO, "asignacion-servientrega")) return { error: MENSAJE_ACCION_BLOQUEADA };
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
  // Pistolear la devolución de Servientrega es recibirla: la unidad vuelve al inventario (solo con el descuento encendido).
  if (ordenId && tipo === "devolucion_servientrega" && WMS_ACTIVO_DESDE !== null) {
    const d = await recibirDevolucionWms(supabase, ordenId, acceso.usuario.nombre ?? acceso.usuario.email ?? null, new Date().toISOString());
    aviso = [aviso, d.error ?? d.aviso].filter(Boolean).join(" ") || null;
  }
  revalidatePath("/despacho");
  return { ok: true, id: data.id as string, numero, encontrado: !!ordenId, aviso };
}

/** Quita una lectura equivocada (no se borra: queda anulada, con quién la quitó). */
export async function quitarLectura(id: string): Promise<{ error?: string }> {
  if (!UUID.test(id)) return { error: "Lectura no válida." };
  const supabase = createServiceClient();
  const { data: fila } = await supabase.from("despacho_pistoleo").select("id, pais_id, tienda_id, tipo, numero, orden_id, anulado_en").eq("id", id).maybeSingle();
  if (!fila || fila.anulado_en) return { error: "La lectura ya no está." };
  const acceso = await exigirAcceso({ modulo: MODULO, escritura: true, paisId: fila.pais_id as string });
  if (acceso.error || !acceso.usuario) return { error: acceso.error ?? "No hay sesión activa." };
  if (esAsignacionServientrega(String(fila.tipo)) && accionBloqueada(acceso.usuario, MODULO, "asignacion-servientrega")) return { error: MENSAJE_ACCION_BLOQUEADA };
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
  // Una asignación a Servientrega equivocada no deja la unidad apartada ni fuera del inventario.
  let errorInventario: string | null = null;
  if (fila.tipo === "asignacion_servientrega" && fila.orden_id) errorInventario = await deshacerAsignacion(supabase, fila.orden_id as string);
  // Y una devolución leída por error vuelve a restar lo que había subido.
  if (fila.tipo === "devolucion_servientrega" && fila.orden_id) errorInventario = await deshacerDevolucionWms(supabase, fila.orden_id as string);
  revalidatePath("/despacho");
  return errorInventario ? { error: `La lectura se quitó, pero ${errorInventario}` } : {};
}

/** «Servientrega recogió»: las guías marcadas se dan por entregadas al transportista y ahí baja el físico (si el WMS está encendido). */
export async function servientregaRecogio(ids: string[]): Promise<{ error: string } | { ok: true; marcadas: number }> {
  const lista = Array.isArray(ids) ? [...new Set(ids.filter((i) => typeof i === "string" && UUID.test(i)))].slice(0, 1000) : [];
  if (!lista.length) return { error: "No hay guías marcadas." };
  const supabase = createServiceClient();
  const { data: filas, error } = await supabase.from("despacho_pistoleo").select("id, pais_id, tienda_id, tipo, numero, orden_id").in("id", lista);
  if (error) return { error: "No se pudieron leer las guías." };
  const guias = (filas ?? []).filter((f) => esAsignacionServientrega(String(f.tipo)));
  if (!guias.length) return { error: "Esas guías ya no están: recarga la página." };
  const paises = [...new Set(guias.map((f) => f.pais_id as string))];
  if (paises.length > 1) return { error: "Marca las guías de un país a la vez." };
  const acceso = await exigirAcceso({ modulo: MODULO, escritura: true, paisId: paises[0] });
  if (acceso.error || !acceso.usuario) return { error: acceso.error ?? "No hay sesión activa." };
  if (accionBloqueada(acceso.usuario, MODULO, "servientrega-recogio")) return { error: MENSAJE_ACCION_BLOQUEADA };
  const sinTienda = await sinAccesoATiendas(supabase, [...new Set(guias.map((f) => f.tienda_id as string))]);
  if (sinTienda) return { error: sinTienda };
  // Un pagado por adelantado sin acreditar no se le entrega a Servientrega (30 dic 2026). La lista ya no lo muestra; esto cubre una página abierta de antes.
  const ordenes = [...new Set(guias.map((f) => f.orden_id as string | null).filter((x): x is string => !!x))];
  for (let i = 0; i < ordenes.length; i += 200) {
    const { data: pagos, error: ePagos } = await supabase.from("ven_ordenes").select(`id, ${COLUMNAS_PAGO}`).in("id", ordenes.slice(i, i + 200));
    if (ePagos) return { error: "No se pudo comprobar si algún pedido espera su pago. Vuelve a intentarlo." };
    const espera = ((pagos ?? []) as unknown as (PagoDePedido & { id: string })[]).find((x) => esperaPago(x));
    if (espera) return { error: `No mandes el pedido ${guias.find((f) => f.orden_id === espera.id)?.numero ?? ""}. ${EN_ESPERA_DE_PAGO} Recarga la página y marca las demás guías.` };
  }

  const { data: marcadas, error: eMarcar } = await supabase
    .from("despacho_pistoleo")
    .update({ recogido_en: new Date().toISOString(), recogido_por_nombre: acceso.usuario.nombre ?? acceso.usuario.email ?? null })
    .in("id", guias.map((f) => f.id as string))
    .is("recogido_en", null)
    .is("anulado_en", null)
    .select("id");
  if (eMarcar) return { error: /recogido/.test(eMarcar.message) ? "Falta correr la migración 1250 (Servientrega recogió)." : "No se pudo guardar." };
  await registrarAuditoria({
    accion: "servientrega_recogio",
    entidad: "despacho_pistoleo",
    entidadId: String(guias[0].id),
    detalle: `Servientrega recogió ${marcadas?.length ?? 0} guías`,
  });
  if (WMS_ACTIVO_DESDE !== null) await conciliarSalidasVenta(supabase);
  revalidatePath("/despacho");
  return { ok: true, marcadas: marcadas?.length ?? 0 };
}

/** «Desarmado»: Despacho guardó el producto de un pedido que el cliente ya no quiere. Queda anotado como «No salió» y se suelta lo apartado. */
export async function confirmarDesarmado(ordenId: string): Promise<{ error: string } | { ok: true }> {
  if (!UUID.test(ordenId)) return { error: "Pedido inválido." };
  const supabase = createServiceClient();
  const { data: orden } = await supabase.from("ven_ordenes").select("numero, unidad_id, fase").eq("id", ordenId).maybeSingle();
  if (!orden || orden.fase !== "devuelta") return { error: "Ese pedido ya no está por desarmar: recarga la página." };
  const { data: unidad } = await supabase.from("fin_unidades").select("nombre, pais_id").eq("id", orden.unidad_id as string).maybeSingle();
  if (!unidad) return { error: "No se encontró la tienda del pedido." };
  const { data: tiendas } = await supabase.from("tiendas").select("id, nombre").eq("pais_id", unidad.pais_id as string);
  const tienda = (tiendas ?? []).find((t) => mismaTiendaUnidad(t.nombre as string, unidad.nombre as string));
  if (!tienda) return { error: "No se encontró la tienda del pedido." };
  const acceso = await exigirAcceso({ modulo: MODULO, escritura: true, paisId: unidad.pais_id as string });
  if (acceso.error || !acceso.usuario) return { error: acceso.error ?? "No hay sesión activa." };
  const sinTienda = await sinAccesoATiendas(supabase, [tienda.id as string]);
  if (sinTienda) return { error: sinTienda };

  const suelto = await soltarApartado(supabase, ordenId);
  if (suelto.error) return { error: suelto.error };
  const numero = normalizarNumero(String(orden.numero)) ?? String(orden.numero);
  // La constancia de quién y cuándo. Si ya estaba marcado hoy, no se repite.
  await supabase.from("despacho_pistoleo").insert({ pais_id: unidad.pais_id, tienda_id: tienda.id, tipo: "no_salio", numero, orden_id: ordenId, dia: diaEnPanama(), leido_por: acceso.usuario.id, leido_por_nombre: acceso.usuario.nombre ?? acceso.usuario.email ?? null });
  await registrarAuditoria({ accion: "paquete_desarmado", entidad: "ven_ordenes", entidadId: ordenId, detalle: `Pedido ${numero}` });
  revalidatePath("/despacho");
  return { ok: true };
}
