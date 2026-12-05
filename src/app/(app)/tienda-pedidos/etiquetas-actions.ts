"use server";

import { registrarAuditoria } from "@/lib/auditoria";
import { requireAlgunModulo, type UsuarioActual } from "@/lib/auth";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { puedeVerPaisId } from "@/lib/seguridad/pais-acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { cambiarEtiquetasEnShopify } from "@/lib/tienda/escribir-shopify";
import { MODULOS_FINANZAS, cambioDeDineroBloqueado, etiquetasFijas } from "@/lib/tienda/gestion-atc";
import { limpiarEtiqueta, planCambio, textoCambio } from "@/lib/tienda/etiquetas-shopify";
import { escrituraDeOrden } from "@/lib/tienda/orden-detalle";
import { etiquetasDe, mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";
import { appDeTienda } from "@/lib/tienda/shopify-app";

// Gestión de tienda › ficha del pedido y listas (19 nov 2026, etapa 1 de escribir en Shopify): agregar y quitar etiquetas del pedido, y «Confirmar pedido»
// (= la etiqueta «CONFIRMADO»). Primero se cambia en Shopify; solo si Shopify lo aceptó cambia en el sistema y queda en el historial del pedido.
// Pueden quienes editan Pedidos o Confirmación de tienda, y cada persona solo en sus tiendas (la de Nuvo en Nuvo: `tiendas_permitidas`).

const MODULOS = ["tienda-pedidos", "tienda-confirmacion"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ResultadoEtiquetas = { ok: true; etiquetas: string[]; aviso?: string } | { error: string };

/** El pedido y su tienda, solo si la persona puede verlos (sus tiendas y sus países). */
async function pedidoVisible(usuario: UsuarioActual, ordenId: string) {
  if (!UUID.test(String(ordenId ?? ""))) return { error: "Pedido no válido." } as const;
  const supabase = createServiceClient();
  const { data: o } = await supabase.from("ven_ordenes").select("id, numero, etiquetas, estado_pago, unidad_id, fin_unidades(nombre, pais_id, clase)").eq("id", ordenId).maybeSingle();
  const unidad = (o ? (Array.isArray(o.fin_unidades) ? o.fin_unidades[0] : o.fin_unidades) : null) as { nombre: string; pais_id: string; clase: string } | null;
  if (!o || !unidad || unidad.clase !== "tienda") return { error: "No se encontró el pedido." } as const;
  // Cada persona solo en sus tiendas (17 nov 2026): un pedido de otra tienda es como si no existiera.
  if (!puedeVerUnidad(await cargarTiendasPermitidas(), (o.unidad_id as string | null) ?? null)) return { error: "No se encontró el pedido." } as const;
  // Y solo en sus países (revisión semanal de seguridad, 23 nov 2026): un pedido de otro país tampoco existe.
  if (!(await puedeVerPaisId(supabase, usuario.paisesPermitidos, unidad.pais_id))) return { error: "No se encontró el pedido." } as const;

  const { data: tiendas, error: eT } = await supabase.from("tiendas").select("id, nombre, estado, escribe_shopify").eq("pais_id", unidad.pais_id);
  if (eT) return { error: /escribe_shopify/.test(eT.message) ? "Falta correr en Supabase la migración 0337 (escribir etiquetas en Shopify)." : "No se pudo leer la tienda." } as const;
  const tienda = (tiendas ?? []).find((t) => mismaTiendaUnidad(t.nombre as string, unidad.nombre));
  return { supabase, o, unidad, tienda } as const;
}

const edita = (u: UsuarioActual, modulos: string[]) => modulos.some((m) => u.modulos.includes(m) && !u.modulosSoloLectura.includes(m));

export type EtiquetasParaEditar = { etiquetas: string[]; sugeridas: string[]; fijas: string[]; activa: boolean; motivo: string | null } | { error: string };

/** Las etiquetas de un pedido para editarlas desde la lista de Pedidos o de Confirmación (3 dic 2026), con lo que se sugiere agregar. */
export async function etiquetasParaEditar(ordenId: string): Promise<EtiquetasParaEditar> {
  let usuario;
  try {
    usuario = await requireAlgunModulo(MODULOS);
  } catch {
    return { error: "No tienes acceso a los pedidos." };
  }
  const p = await pedidoVisible(usuario, ordenId);
  if ("error" in p) return { error: p.error ?? "No se encontró el pedido." };
  const actuales = (p.o.etiquetas as string | null) ?? null;
  const tienda = p.tienda ? { id: p.tienda.id as string, nombre: p.tienda.nombre as string, estado: p.tienda.estado as string } : null;
  const esc = await escrituraDeOrden(p.supabase, tienda, (p.o.unidad_id as string | null) ?? null, p.unidad.pais_id, (p.o.numero as string | null) ?? null, actuales);
  const escribe = edita(usuario, MODULOS);
  const fijas = etiquetasFijas(edita(usuario, MODULOS_FINANZAS), (p.o.estado_pago as string | null) ?? null);
  return { etiquetas: etiquetasDe(actuales), sugeridas: escribe ? esc.sugeridas : [], fijas, activa: esc.activa && escribe, motivo: escribe ? esc.motivo : "Tu rol solo puede leer los pedidos." };
}

export async function cambiarEtiquetasPedido(ordenId: string, agregarCrudo: unknown[], quitarCrudo: unknown[]): Promise<ResultadoEtiquetas> {
  let usuario;
  try {
    usuario = await requireAlgunModulo(MODULOS, true);
  } catch {
    return { error: "No tienes permiso para cambiar etiquetas de pedidos." };
  }
  if (!Array.isArray(agregarCrudo) || !Array.isArray(quitarCrudo) || agregarCrudo.length + quitarCrudo.length > 10) return { error: "Cambio no válido." };
  const agregar = agregarCrudo.map(limpiarEtiqueta);
  if (agregar.some((e) => e === null)) return { error: "La etiqueta está vacía o es muy larga (máximo 40 letras)." };
  const quitar = quitarCrudo.map((e) => String(e ?? "").trim()).filter(Boolean);

  const p = await pedidoVisible(usuario, ordenId);
  if ("error" in p) return { error: p.error ?? "No se encontró el pedido." };
  const { supabase, o, tienda } = p;
  if (!tienda || tienda.estado !== "conectada") return { error: "La tienda de este pedido no está conectada a Shopify." };
  if (!tienda.escribe_shopify) return { error: `${tienda.nombre} todavía no tiene encendido «Escribir en Shopify» (lo enciende un administrador en Tiendas Shopify).` };
  const app = appDeTienda(tienda.nombre as string);
  if (!app) return { error: `Faltan las claves de ${tienda.nombre} en Vercel.` };

  const plan = planCambio(etiquetasDe(o.etiquetas as string | null), agregar as string[], quitar);
  if (!plan.agregar.length && !plan.quitar.length) return { ok: true, etiquetas: plan.final };
  const bloqueo = cambioDeDineroBloqueado(plan.agregar, plan.quitar, edita(usuario, MODULOS_FINANZAS), (o.estado_pago as string | null) ?? null);
  if (bloqueo) return { error: bloqueo };

  let r: { etiquetas: string[]; error: string | null };
  try {
    r = await cambiarEtiquetasEnShopify(app, String(o.numero ?? ""), plan.agregar, plan.quitar);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Shopify no aceptó el cambio." };
  }

  // Lo que quedó en Shopify es lo que vale (también lo que otra persona o una app pusieron mientras tanto). El aviso de Shopify lo vuelve a guardar igual.
  const final = r.etiquetas.map((e) => e.trim()).filter(Boolean);
  const quien = (usuario.nombre || usuario.email || "Alguien").trim();
  // El historial dice lo que de verdad cambió (comparando con lo que había antes).
  const antes = etiquetasDe(o.etiquetas as string | null);
  const agregadas = final.filter((e) => !antes.some((h) => h.toLowerCase() === e.toLowerCase()));
  const quitadas = antes.filter((h) => !final.some((e) => e.toLowerCase() === h.toLowerCase()));
  const detalle = textoCambio(agregadas, quitadas);
  const evento = { orden_id: o.id, tipo: "etiqueta", detalle, usuario: quien };
  const guardarEvento = async () => {
    // Quién fue y qué etiquetas (20 nov 2026, migración 0345): de aquí sale el rendimiento de cada asesor (Pedidos de tienda › Asesores).
    const { error: eE } = await supabase.from("ven_orden_eventos").insert({ ...evento, usuario_id: usuario.id, agregadas, quitadas });
    // Sin la migración 0345, sin esas columnas; sin la 0337, el tipo «etiqueta» no existe y queda como nota del historial.
    if (eE) {
      const { error: e2 } = await supabase.from("ven_orden_eventos").insert(evento);
      if (e2) await supabase.from("ven_orden_eventos").insert({ ...evento, tipo: "nota" });
    }
  };
  // Todo a la vez y sin re-armar las pantallas (5 dic 2026, las asesoras: «para borrar las etiquetas del bot dura mucho cargando»): la que llamó refresca sola.
  await Promise.all([
    supabase.from("ven_ordenes").update({ etiquetas: final.join(", ") }).eq("id", o.id),
    guardarEvento(),
    registrarAuditoria({ accion: "etiquetas_shopify", entidad: "ven_ordenes", entidadId: o.id as string, detalle: `${tienda.nombre} ${o.numero ?? ""}: ${detalle}`.slice(0, 500) }),
  ]);
  return { ok: true, etiquetas: final, ...(r.error ? { aviso: `Una parte no entró: ${r.error}` } : {}) };
}
