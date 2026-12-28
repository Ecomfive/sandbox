"use server";

import { registrarAuditoria } from "@/lib/auditoria";
import { requireAlgunModulo, type UsuarioActual } from "@/lib/auth";
import { EN_ESPERA_DE_PAGO, esperaPago, modulosQueAcreditan } from "@/lib/tienda/pago-anticipado";
import { cambiarEtiquetasEnShopify, liberarEsperaEnShopify, pedidoEnShopify } from "@/lib/tienda/escribir-shopify";
import { ESPERA_LEVANTADA, bloqueoDeCancelarConEtiquetas, cambioDeDineroBloqueado, debeLevantarEsperaAlEtiquetar, etiquetasFijas, lineaSinEsperaLevantada, zonaAtc } from "@/lib/tienda/gestion-atc";
import { limpiarEtiqueta, planCambio, textoCambio } from "@/lib/tienda/etiquetas-shopify";
import { escrituraDeOrden } from "@/lib/tienda/orden-detalle";
import { etiquetasDe } from "@/lib/tienda/ordenes-finanzas";
import { pedidoVisible } from "@/lib/tienda/pedido-visible";
import { appDeTienda } from "@/lib/tienda/shopify-app";

// Gestión de tienda › ficha del pedido y listas (19 nov 2026, etapa 1 de escribir en Shopify): agregar y quitar etiquetas del pedido, y «Confirmar pedido»
// (= la etiqueta «CONFIRMADO»). Primero se cambia en Shopify; solo si Shopify lo aceptó cambia en el sistema y queda en el historial del pedido.
// Pueden quienes editan Pedidos o Confirmación de tienda, y cada persona solo en sus tiendas (la de Nuvo en Nuvo: `tiendas_permitidas`).

const MODULOS = ["tienda-pedidos", "tienda-confirmacion"];

export type ResultadoEtiquetas = { ok: true; etiquetas: string[]; aviso?: string } | { error: string };

const edita = (u: UsuarioActual, modulos: string[]) => modulos.some((m) => u.modulos.includes(m) && !u.modulosSoloLectura.includes(m));

export type EtiquetasParaEditar = { etiquetas: string[]; sugeridas: string[]; fijas: string[]; activa: boolean; motivo: string | null; estadoEntrega: string | null } | { error: string };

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
  const fijas = etiquetasFijas(edita(usuario, modulosQueAcreditan(!!p.o.pago_anticipado_en)), (p.o.estado_pago as string | null) ?? null, !!p.o.pago_anticipado_en);
  return { etiquetas: etiquetasDe(actuales), sugeridas: escribe ? esc.sugeridas : [], fijas, activa: esc.activa && escribe, motivo: escribe ? esc.motivo : "Tu rol solo puede leer los pedidos.", estadoEntrega: (p.o.estado_entrega as string | null) ?? null };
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
  const app = await appDeTienda(tienda.nombre as string);
  if (!app) return { error: `Faltan las claves de ${tienda.nombre} en Vercel.` };

  // El cambio se calcula contra las etiquetas que tiene Shopify ahora (22 dic 2026): con la copia del sistema atrasada, quitar una etiqueta que aquí ya no
  // estaba no hacía nada en Shopify y aun así decía «quitada».
  let pedido: { id: string; tags: string[] };
  try {
    pedido = await pedidoEnShopify(app, String(o.numero ?? ""));
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudo leer el pedido en Shopify." };
  }
  const antes = pedido.tags.map((t) => t.trim()).filter(Boolean);
  const plan = planCambio(antes, agregar as string[], quitar);
  if (!plan.agregar.length && !plan.quitar.length) {
    // Shopify ya estaba así: solo se pone al día la copia del sistema.
    await supabase.from("ven_ordenes").update({ etiquetas: antes.join(", ") }).eq("id", o.id);
    return { ok: true, etiquetas: antes };
  }
  const bloqueo = cambioDeDineroBloqueado(plan.agregar, plan.quitar, edita(usuario, modulosQueAcreditan(!!o.pago_anticipado_en)), (o.estado_pago as string | null) ?? null, !!o.pago_anticipado_en);
  if (bloqueo) return { error: bloqueo };
  // Cancelar un pedido no es un cambio de etiquetas: «Cancelar pedido» lo cancela de verdad (17 dic 2026, Kenku #2813).
  const sinCancelar = bloqueoDeCancelarConEtiquetas(plan.agregar, o.estado_entrega as string | null);
  if (sinCancelar) return { error: sinCancelar };

  let r: { etiquetas: string[]; error: string | null };
  try {
    r = await cambiarEtiquetasEnShopify(app, String(o.numero ?? ""), plan.agregar, plan.quitar, pedido);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Shopify no aceptó el cambio." };
  }

  // Lo que quedó en Shopify es lo que vale (también lo que otra persona o una app pusieron mientras tanto). El aviso de Shopify lo vuelve a guardar igual.
  const final = r.etiquetas.map((e) => e.trim()).filter(Boolean);
  const quien = (usuario.nombre || usuario.email || "Alguien").trim();
  // El historial dice lo que de verdad cambió (comparando con lo que había antes).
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
  // Si con este cambio el pedido pasa a «Confirmado» (zona, sin «por confirmar datos»), también se levanta la espera de Shopify, como hace «Marcar confirmado» (16 dic 2026).
  // Va a la vez que lo demás para no hacer esperar a la asesora; si Shopify no la suelta, queda dicho en la nota y en el aviso.
  // Uno pagado por adelantado sin acreditar sigue en espera (27 dic 2026).
  const listo = debeLevantarEsperaAlEtiquetar(antes, final, o.estado_entrega as string | null);
  const retenido = esperaPago({ ...o, etiquetas: final });
  const levantar = listo && !retenido;
  const espera: Promise<string | null> = levantar
    ? liberarEsperaEnShopify(app, String(o.numero ?? "")).then(() => null, (e: unknown) => (e instanceof Error ? e.message : "Shopify no levantó la espera."))
    : Promise.resolve(null);
  // Todo a la vez y sin re-armar las pantallas (5 dic 2026, las asesoras: «para borrar las etiquetas del bot dura mucho cargando»): la que llamó refresca sola.
  await Promise.all([
    supabase.from("ven_ordenes").update({ etiquetas: final.join(", ") }).eq("id", o.id),
    guardarEvento(),
    registrarAuditoria({ accion: "etiquetas_shopify", entidad: "ven_ordenes", entidadId: o.id as string, detalle: `${tienda.nombre} ${o.numero ?? ""}: ${detalle}`.slice(0, 500) }),
  ]);
  let avisoEspera: string | undefined = listo && retenido ? EN_ESPERA_DE_PAGO : undefined;
  if (levantar) {
    const fallo = await espera;
    const zona = zonaAtc(final);
    const base = `${ESPERA_LEVANTADA}: las etiquetas quedaron en CONFIRMADO${zona ? ` con zona ${zona}` : ""} (desde el editor de etiquetas) y despacho ya puede prepararlo`;
    await supabase.from("ven_orden_notas").insert({ orden_id: o.id, texto: fallo ? lineaSinEsperaLevantada(base, fallo) : base, autor: quien });
    if (fallo) avisoEspera = `${fallo} Levántala en Shopify o pulsa «Levantar espera».`;
  }
  const avisos = [r.error ? `Una parte no entró: ${r.error}` : null, avisoEspera].filter(Boolean).join(" ");
  return { ok: true, etiquetas: final, ...(avisos ? { aviso: avisos } : {}) };
}
