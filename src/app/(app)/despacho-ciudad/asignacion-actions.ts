"use server";

// Envíos Delivery › Asignación delivery (28 dic 2026, pedido de María José). Despacho elige el repartidor y pistolea (o escribe) sus pedidos: cada uno crea
// su fila del día en `mon_despachos`, con la tienda, el pedido (el cliente sale de ahí), lo que se cobra y la tarifa del repartidor, y le sale en su app.
// Los tickets de cambio, retiro o complemento (1234-CAM, -RET, -COM) entran con ese tipo, la tarifa de cambio y el reparto de su solicitud.
// No carga lo que ya tiene otro repartidor ese día, ni pedidos cancelados, anulados en el pistoleo o en espera de pago.

import { revalidatePath } from "next/cache";
import { requireAlgunModulo, type UsuarioActual } from "@/lib/auth";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { etiquetasDe } from "@/lib/despacho/etiquetas";
import { listasDelEspacio } from "@/lib/espacios/listas-servidor";
import { variantesPedido } from "@/lib/monday/columnas";
import { nombreComparable } from "@/lib/tienda/ordenes-finanzas";
import { COLUMNAS_PAGO, EN_ESPERA_DE_PAGO, esperaPago, type PagoDePedido } from "@/lib/tienda/pago-anticipado";
import { costeDe, decidir, FORMA_DE_SUFIJO, leerTicket, porCobrarDe, type FilaDelDia, type SufijoTicket } from "@/lib/despacho/asignacion";
import { aplicarEtapa } from "@/lib/postventa/servidor";
import { esEtapa } from "@/lib/postventa/flujo";
import { createServiceClient } from "@/lib/supabase/server";

type Supabase = ReturnType<typeof createServiceClient>;
const MODULOS = ["despacho-ciudad", "despacho"];
const esDia = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const quien = (u: UsuarioActual) => u.nombre ?? u.email;

export interface RepartidorAsignable {
  courier: string;
  nombre: string;
}

export type ResultadoAsignar =
  | { error: string }
  | { ok: true; repetido: true; numero: string }
  | { ok: true; repetido?: false; numero: string; tienda: string | null; forma: string | null; porCobrar: number; coste: number; movida: boolean };

/** Los repartidores activos con su etiqueta de Envíos Delivery (la que lee su app). */
export async function repartidoresAsignables(): Promise<RepartidorAsignable[]> {
  await requireAlgunModulo(MODULOS);
  const { data } = await createServiceClient().from("despacho_deliverys").select("nombre, couriers, activo").eq("activo", true).order("nombre");
  return ((data ?? []) as { nombre: string; couriers: string[] | null }[]).filter((d) => d.couriers?.length).map((d) => ({ courier: d.couriers![0], nombre: d.nombre }));
}

/** La etiqueta de tienda de Envíos Delivery (KENKU, OFERFY…) a partir del nombre de la unidad («KENKU PAN»). */
function etiquetaTienda(unidad: string, opciones: { nombre: string }[]): string | null {
  const u = nombreComparable(unidad).replace(/[^A-Z0-9 ]/g, "");
  return opciones.find((o) => u.startsWith(nombreComparable(o.nombre).replace(/[^A-Z0-9 ]/g, "").trim()))?.nombre ?? null;
}

interface Orden {
  id: string;
  numero: string;
  unidad_id: string;
  unidad: string;
  total: number | null;
  cod_esperado: number | null;
  estado_entrega: string | null;
  pago: PagoDePedido;
}

/** El pedido de ese número entre las tiendas que la persona ve (y la tienda elegida, si eligió una). Más de uno = hay que elegir la tienda. */
async function buscarOrden(supabase: Supabase, numero: string, tienda: string | null, opciones: { nombre: string }[]): Promise<Orden | { error: string } | null> {
  const variantes = variantesPedido(numero);
  if (!variantes.length) return null;
  const { data, error } = await supabase.from("ven_ordenes").select(`id, numero, unidad_id, total, cod_esperado, estado_entrega, fecha, fin_unidades(nombre, paises(codigo)), ${COLUMNAS_PAGO}`).in("numero", variantes).order("fecha", { ascending: false }).limit(20);
  if (error) return { error: "No se pudo buscar el pedido. Vuelve a pistolearlo." };
  const permitidas = await cargarTiendasPermitidas();
  const ordenes = ((data ?? []) as Record<string, unknown>[])
    .map((o) => {
      const u = (Array.isArray(o.fin_unidades) ? o.fin_unidades[0] : o.fin_unidades) as { nombre?: string; paises?: { codigo?: string } | { codigo?: string }[] | null } | null;
      const pais = Array.isArray(u?.paises) ? u?.paises[0] : u?.paises;
      return {
        pais: pais?.codigo ?? null,
        id: String(o.id),
        numero: String(o.numero),
        unidad_id: String(o.unidad_id),
        unidad: u?.nombre ?? "",
        total: o.total === null ? null : Number(o.total),
        cod_esperado: o.cod_esperado === null || o.cod_esperado === undefined ? null : Number(o.cod_esperado),
        estado_entrega: (o.estado_entrega as string | null) ?? null,
        pago: o as unknown as PagoDePedido,
      };
    })
    // Envíos Delivery es de Panamá: un número de Nuvo Costa Rica no se confunde con uno de Nuvo Panamá.
    .filter((o) => o.pais === "PA" && puedeVerUnidad(permitidas, o.unidad_id) && (!tienda || etiquetaTienda(o.unidad, opciones) === tienda));
  // El más reciente de cada tienda (un número viejo que se repite en la misma tienda no cuenta dos veces).
  const porTienda = new Map<string, Orden>();
  for (const o of ordenes) if (!porTienda.has(o.unidad_id)) porTienda.set(o.unidad_id, o);
  const unicas = [...porTienda.values()];
  if (unicas.length > 1) return { error: `El pedido ${numero} está en ${unicas.map((o) => etiquetaTienda(o.unidad, opciones) ?? o.unidad).join(" y ")}: elige la tienda arriba y vuelve a pistolearlo.` };
  return unicas[0] ?? null;
}

/**
 * Le carga un pedido al repartidor en ese día. `texto` es lo que leyó la pistola (o se escribió a mano). `tienda` (opcional) desempata números repetidos.
 * `aMano`: si el pedido no está en Pedidos de tienda, igual se crea con la tienda elegida (lo que escribe Despacho con «Agregar pedido»).
 */
export async function asignarPedido(d: { courier: string; dia: string; texto: string; tienda?: string | null; aMano?: boolean }): Promise<ResultadoAsignar> {
  let usuario: UsuarioActual;
  try {
    usuario = await requireAlgunModulo(MODULOS, true);
  } catch {
    return { error: "No tienes permiso para cargar pedidos a los repartidores." };
  }
  if (!esDia(d?.dia)) return { error: "Elige el día." };
  const ticket = leerTicket(String(d.texto ?? ""));
  if (!ticket) return { error: "La pistola no leyó un número de pedido." };
  const supabase = createServiceClient();
  const repartidores = await repartidoresAsignables();
  const repartidor = repartidores.find((r) => r.courier === d.courier);
  if (!repartidor) return { error: "Elige el repartidor." };
  const etiquetas = etiquetasDe(await listasDelEspacio());
  const tienda = d.tienda && etiquetas.tienda.opciones.some((o) => o.nombre === d.tienda) ? d.tienda : null;
  if (d.aMano && !tienda) return { error: "Elige la tienda." };

  const orden = await buscarOrden(supabase, ticket.numero, tienda, etiquetas.tienda.opciones);
  if (orden && "error" in orden) return orden;
  if (!orden && !d.aMano) return { error: `El pedido ${ticket.numero} no está en Pedidos de tienda${tienda ? ` de ${tienda}` : ""}: revisa el número o la tienda.` };

  // La solicitud de cambio, retiro o complemento del ticket (su reparto se creó al aprobarla, sin repartidor o con otro día).
  let solicitud: Record<string, unknown> | null = null;
  if (ticket.sufijo && ticket.codigo) {
    const codigos = ticket.sufijo === "RET" ? [ticket.codigo, `${ticket.numero}-REE`] : [ticket.codigo];
    let q = supabase.from("mon_postventa").select("*").in("codigo", codigos).is("archivado_en", null);
    if (orden) q = q.eq("orden_id", orden.id);
    const { data: sols } = await q.limit(5);
    const lista = ((sols ?? []) as Record<string, unknown>[]).filter((s) => s.codigo === ticket.codigo || ((s.tipos as string[] | null) ?? []).includes("retiro"));
    if (lista.length > 1) return { error: `El ticket ${ticket.codigo} está en varias tiendas: elige la tienda arriba y vuelve a pistolearlo.` };
    solicitud = lista[0] ?? null;
    if (solicitud && ["por_validar", "falta_informacion"].includes(String(solicitud.etapa))) return { error: `La solicitud ${ticket.codigo} todavía no está aprobada por Despacho: no sale.` };
  } else if (orden) {
    if (orden.estado_entrega === "cancelada") return { error: `El pedido ${ticket.numero} está cancelado: no se carga.` };
    if (esperaPago(orden.pago)) return { error: `No cargues el pedido ${ticket.numero}. ${EN_ESPERA_DE_PAGO}` };
    const { data: anulado } = await supabase.from("despacho_pistoleo").select("id").eq("orden_id", orden.id).eq("tipo", "no_salio").eq("dia", d.dia).is("anulado_en", null).limit(1);
    if (anulado?.length) return { error: `El ticket del pedido ${ticket.numero} está anulado hoy («No salió»): no se carga.` };
  }

  // Lo que ya está en Envíos Delivery de ese pedido (o de esa solicitud).
  let filas: FilaDelDia[] = [];
  if (orden) {
    const { data: ya, error } = await supabase.from("mon_despachos").select("item_id, courier, fecha_despacho, estado, forma_pago").eq("clase", "ciudad").eq("orden_id", orden.id).is("archivado_en", null).limit(50);
    if (error) return { error: "No se pudo revisar si el pedido ya está cargado. Vuelve a pistolearlo." };
    // Un ticket de cambio solo choca con los repartos de cambio, retiro o complemento del pedido (y al revés): el pedido original ya salió otro día.
    const esViaje = (f: Record<string, unknown>) => ["CAMBIO", "RETIRO", "COMPLEMENTO"].includes(String(f.forma_pago ?? "").toUpperCase());
    filas = ((ya ?? []) as Record<string, unknown>[])
      .filter((f) => (ticket.sufijo ? esViaje(f) : !esViaje(f)))
      .map((f) => ({ itemId: String(f.item_id), courier: (f.courier as string | null) ?? null, dia: (f.fecha_despacho as string | null) ?? null, estado: (f.estado as string | null) ?? null }));
  }
  const reusar = (solicitud?.despacho_item_id as string | null) ?? null;
  if (reusar && !filas.some((f) => f.itemId === reusar)) {
    const { data: r } = await supabase.from("mon_despachos").select("item_id, courier, fecha_despacho, estado, archivado_en").eq("item_id", reusar).maybeSingle();
    if (r && !r.archivado_en) filas.push({ itemId: String(r.item_id), courier: (r.courier as string | null) ?? null, dia: (r.fecha_despacho as string | null) ?? null, estado: (r.estado as string | null) ?? null });
  }
  const decision = decidir(filas, repartidor.courier, d.dia, reusar);
  if (decision.tipo === "repetida") return { ok: true, repetido: true, numero: ticket.codigo ?? ticket.numero };
  if (decision.tipo === "otro") {
    const otro = repartidores.find((r) => r.courier === decision.courier)?.nombre ?? decision.courier;
    return { error: `El pedido ${ticket.codigo ?? ticket.numero} ya lo tiene ${otro} este día: no se carga. Si cambia de repartidor, cámbialo en Envíos Delivery.` };
  }

  const { data: tarifasFila } = await supabase.from("despacho_deliverys").select("tarifa_entrega, tarifa_cambio").contains("couriers", [repartidor.courier]).limit(1).maybeSingle();
  const coste = costeDe({ entrega: Number(tarifasFila?.tarifa_entrega ?? 3.65), cambio: Number(tarifasFila?.tarifa_cambio ?? 2) }, ticket.sufijo);
  const etiquetaDeTienda = orden ? (etiquetaTienda(orden.unidad, etiquetas.tienda.opciones) ?? tienda) : tienda;
  const forma = ticket.sufijo ? FORMA_DE_SUFIJO[ticket.sufijo as SufijoTicket] : null;
  const pagado = orden ? /^paid$/i.test(String(orden.pago.estado_pago ?? "")) || (!!orden.pago.pago_anticipado_en && !!orden.pago.acreditado_en) : false;
  const porCobrar = ticket.sufijo
    ? solicitud && !((solicitud.tipos as string[] | null) ?? []).includes("reembolso")
      ? Number(solicitud.total_solicitud ?? 0) || 0
      : 0
    : orden
      ? porCobrarDe({ total: orden.total, codEsperado: orden.cod_esperado, pagado })
      : 0;
  const ahora = new Date().toISOString();
  const sello = { editado_en: ahora, editado_por: usuario.id, actualizado_monday: ahora, leido_en: ahora };
  let itemId: string;
  let movida = false;

  if (decision.tipo === "mover") {
    itemId = decision.itemId;
    movida = true;
    const { error } = await supabase
      .from("mon_despachos")
      .update({ courier: repartidor.courier, fecha_despacho: d.dia, periodo: `${d.dia.slice(0, 7)}-01`, coste_envio: coste, ...sello })
      .eq("item_id", itemId);
    if (error) return { error: "No se pudo cargar el pedido." };
  } else {
    itemId = `S${crypto.randomUUID().replace(/-/g, "")}`;
    const numero = orden ? orden.numero.replace(/^#/, "") : ticket.numero;
    const comentario = ticket.sufijo ? `${forma}: ${ticket.codigo}${solicitud ? ` · ${[solicitud.retirar ? `Retirar: ${solicitud.retirar}` : null, solicitud.enviar ? `Entregar: ${solicitud.enviar}` : null].filter(Boolean).join(" · ")}` : ""}`.slice(0, 1000) : null;
    const { error } = await supabase.from("mon_despachos").insert({
      item_id: itemId,
      tablero_id: "sistema",
      clase: "ciudad",
      origen: "sistema",
      nombre: numero,
      numero_pedido: numero,
      tienda_texto: etiquetaDeTienda,
      orden_id: orden?.id ?? null,
      unidad_id: orden?.unidad_id ?? null,
      courier: repartidor.courier,
      forma_pago: forma,
      edo_pago: porCobrar > 0 ? "PENDIENTE" : pagado ? "PAGADO" : null,
      por_cobrar: porCobrar,
      coste_envio: coste,
      comentario,
      estado_grupo: "sin_estado",
      fecha_despacho: d.dia,
      periodo: `${d.dia.slice(0, 7)}-01`,
      ...sello,
    });
    if (error) return { error: "No se pudo cargar el pedido." };
  }
  await supabase.from("despacho_actividad").insert({
    item_id: itemId,
    texto: `${movida ? "Pasado" : "Cargado"} a ${repartidor.nombre} para el ${d.dia.slice(8, 10)}/${d.dia.slice(5, 7)} (${d.aMano ? "a mano" : "pistola"})`,
    autor_id: usuario.id,
    autor_nombre: quien(usuario),
  });
  // El reparto de la solicitud: queda unido y, si estaba por preparar, ya salió (pasa a Asignado).
  if (solicitud) {
    const autor = { id: usuario.id, nombre: quien(usuario) };
    if (!solicitud.despacho_item_id) await supabase.from("mon_postventa").update({ despacho_item_id: itemId }).eq("item_id", String(solicitud.item_id));
    if (esEtapa(solicitud.etapa) && solicitud.etapa === "por_preparar") await aplicarEtapa(supabase, solicitud, "asignado", autor, { salida_en: ahora, despacho_item_id: solicitud.despacho_item_id ?? itemId }).catch(() => null);
  }
  revalidatePath("/despacho-ciudad");
  revalidatePath("/despacho");
  return { ok: true, numero: ticket.codigo ?? ticket.numero, tienda: etiquetaDeTienda, forma, porCobrar, coste, movida };
}
