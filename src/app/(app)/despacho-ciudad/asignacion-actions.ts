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
import { costeDe, decidir, FORMA_DE_SUFIJO, leerTicket, mismoCliente, numeroSin, numeroUnido, porCobrarDe, type FilaDelDia, type SufijoTicket } from "@/lib/despacho/asignacion";
import { aplicarEtapa } from "@/lib/postventa/servidor";
import { esEtapa } from "@/lib/postventa/flujo";
import { grupoDeEstado, leerReglasEstado } from "@/lib/monday/columnas";
import { createServiceClient } from "@/lib/supabase/server";
import { devolverSalida } from "@/lib/wms/salidas-venta-servidor";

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
  | { ok: true; repetido?: false; numero: string; tienda: string | null; forma: string | null; porCobrar: number; coste: number; movida: boolean; itemId: string; unidoCon: string | null };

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
    const { data: ya, error } = await supabase.from("mon_despachos").select("item_id, courier, fecha_despacho, estado, forma_pago").eq("clase", "ciudad").or(`orden_id.eq.${orden.id},otras_ordenes.cs.{${orden.id}}`).is("archivado_en", null).limit(50);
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
  // Todo lo cargado entra en Recolectado solo (29 dic 2026, María José: «nadie lo marca a mano»); el inventario lo toma como salido.
  const { data: cfgEstados } = await supabase.from("mon_config").select("estados").eq("id", 1).maybeSingle();
  const recolectado = { estado: "RECOLECTADO", estado_grupo: grupoDeEstado("RECOLECTADO", leerReglasEstado(cfgEstados?.estados)) };
  const sello = { editado_en: ahora, editado_por: usuario.id, actualizado_monday: ahora, leido_en: ahora };
  let itemId: string;
  let movida = false;
  let unidoCon: string | null = null;
  const numeroPropio = orden ? orden.numero.replace(/^#/, "") : ticket.numero;

  // El mismo cliente ya va en otro envío de este delivery este día (29 dic 2026): se une a ese envío (una fila, un estado, un pago al delivery).
  const union = decision.tipo === "nueva" && orden && !ticket.sufijo ? await envioDelMismoCliente(supabase, orden.id, repartidor.courier, d.dia) : null;
  if (union) {
    itemId = union.itemId;
    unidoCon = union.numero;
    const totalCobrar = Math.round((union.porCobrar + porCobrar) * 100) / 100;
    const { error } = await supabase
      .from("mon_despachos")
      .update({ numero_pedido: numeroUnido(union.numero, numeroPropio), nombre: numeroUnido(union.numero, numeroPropio), otras_ordenes: [...union.otras, orden!.id], por_cobrar: totalCobrar, edo_pago: totalCobrar > 0 ? "PENDIENTE" : union.edoPago, ...sello })
      .eq("item_id", itemId);
    if (error) return { error: "No se pudo cargar el pedido." };
  } else if (decision.tipo === "mover") {
    itemId = decision.itemId;
    movida = true;
    const { error } = await supabase
      .from("mon_despachos")
      .update({ courier: repartidor.courier, fecha_despacho: d.dia, periodo: `${d.dia.slice(0, 7)}-01`, coste_envio: coste, ...sello })
      .eq("item_id", itemId);
    // Lo que todavía no tenía estado (un reparto de solicitud recién aprobado, una fila hecha a mano) queda Recolectado.
    if (!error) await supabase.from("mon_despachos").update(recolectado).eq("item_id", itemId).is("estado", null);
    if (error) return { error: "No se pudo cargar el pedido." };
  } else {
    itemId = `S${crypto.randomUUID().replace(/-/g, "")}`;
    const numero = numeroPropio;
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
      ...recolectado,
      fecha_despacho: d.dia,
      periodo: `${d.dia.slice(0, 7)}-01`,
      ...sello,
    });
    if (error) return { error: "No se pudo cargar el pedido." };
  }
  await supabase.from("despacho_actividad").insert({
    item_id: itemId,
    texto: `${unidoCon ? `${numeroPropio} unido al envío ${unidoCon} (mismo cliente) · ` : ""}${movida ? "Pasado" : "Cargado"} a ${repartidor.nombre} para el ${d.dia.slice(8, 10)}/${d.dia.slice(5, 7)} (${d.aMano ? "a mano" : "pistola"})`,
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
  return { ok: true, numero: ticket.codigo ?? ticket.numero, tienda: etiquetaDeTienda, forma, porCobrar, coste, movida, itemId, unidoCon };
}

/** El envío de ese delivery ese día que lleva otro pedido del mismo cliente (por teléfono o dirección). Solo pedidos normales (no cambios ni retiros). */
async function envioDelMismoCliente(supabase: Supabase, ordenId: string, courier: string, dia: string): Promise<{ itemId: string; numero: string; otras: string[]; porCobrar: number; edoPago: string | null } | null> {
  const { data: cliente } = await supabase.from("ven_ordenes_clientes").select("telefono, direccion").eq("orden_id", ordenId).maybeSingle();
  if (!cliente?.telefono && !cliente?.direccion) return null;
  const { data: envios } = await supabase
    .from("mon_despachos")
    .select("item_id, numero_pedido, orden_id, otras_ordenes, por_cobrar, edo_pago, forma_pago")
    .eq("clase", "ciudad")
    .eq("courier", courier)
    .eq("fecha_despacho", dia)
    .is("archivado_en", null)
    .not("orden_id", "is", null)
    .limit(300);
  const normales = ((envios ?? []) as Record<string, unknown>[]).filter((e) => !["CAMBIO", "RETIRO", "COMPLEMENTO"].includes(String(e.forma_pago ?? "").toUpperCase()));
  if (!normales.length) return null;
  const { data: clientes } = await supabase.from("ven_ordenes_clientes").select("orden_id, telefono, direccion").in("orden_id", normales.map((e) => String(e.orden_id)));
  const igual = new Set(((clientes ?? []) as { orden_id: string; telefono: string | null; direccion: string | null }[]).filter((c) => mismoCliente(cliente, c)).map((c) => c.orden_id));
  const e = normales.find((x) => igual.has(String(x.orden_id)));
  if (!e) return null;
  return { itemId: String(e.item_id), numero: String(e.numero_pedido ?? ""), otras: ((e.otras_ordenes as string[] | null) ?? []).filter(Boolean), porCobrar: Number(e.por_cobrar ?? 0) || 0, edoPago: (e.edo_pago as string | null) ?? null };
}

/** Datos para «Separar» y «Unir» en la carga (29 dic 2026). */
async function filaDeCarga(supabase: Supabase, itemId: string) {
  const { data } = await supabase.from("mon_despachos").select("*").eq("item_id", itemId).eq("clase", "ciudad").is("archivado_en", null).maybeSingle();
  return (data as Record<string, unknown> | null) ?? null;
}

/**
 * «Separar»: saca un pedido de un envío unido y lo deja en su propia fila (dos entregas distintas). Lo que cobra ese pedido se pasa a su fila.
 */
export async function separarDelEnvio(itemId: string, ordenId: string): Promise<{ ok: true } | { error: string }> {
  let usuario: UsuarioActual;
  try {
    usuario = await requireAlgunModulo(MODULOS, true);
  } catch {
    return { error: "No tienes permiso para cambiar la carga." };
  }
  const supabase = createServiceClient();
  const fila = await filaDeCarga(supabase, String(itemId));
  const otras = ((fila?.otras_ordenes as string[] | null) ?? []).filter(Boolean);
  if (!fila || !otras.includes(String(ordenId))) return { error: "Ese pedido no va unido en este envío." };
  const { data: o } = await supabase.from("ven_ordenes").select(`id, numero, unidad_id, total, cod_esperado, fin_unidades(nombre), ${COLUMNAS_PAGO}`).eq("id", ordenId).maybeSingle();
  if (!o) return { error: "No se encontró el pedido." };
  const pago = o as unknown as PagoDePedido;
  const pagado = /^paid$/i.test(String(pago.estado_pago ?? "")) || (!!pago.pago_anticipado_en && !!pago.acreditado_en);
  const cobra = porCobrarDe({ total: o.total === null ? null : Number(o.total), codEsperado: o.cod_esperado === null ? null : Number(o.cod_esperado), pagado });
  const numero = String(o.numero).replace(/^#/, "");
  const etiquetas = etiquetasDe(await listasDelEspacio());
  const u = (Array.isArray(o.fin_unidades) ? o.fin_unidades[0] : o.fin_unidades) as { nombre?: string } | null;
  const ahora = new Date().toISOString();
  const sello = { editado_en: ahora, editado_por: usuario.id, actualizado_monday: ahora, leido_en: ahora };
  const queda = Math.max(0, Math.round((Number(fila.por_cobrar ?? 0) - cobra) * 100) / 100);
  const { error } = await supabase
    .from("mon_despachos")
    .update({ numero_pedido: numeroSin(fila.numero_pedido as string | null, numero), nombre: numeroSin(fila.numero_pedido as string | null, numero), otras_ordenes: otras.filter((x) => x !== ordenId), por_cobrar: queda, ...sello })
    .eq("item_id", String(itemId));
  if (error) return { error: "No se pudo separar." };
  const nuevo = `S${crypto.randomUUID().replace(/-/g, "")}`;
  await supabase.from("mon_despachos").insert({
    item_id: nuevo,
    tablero_id: "sistema",
    clase: "ciudad",
    origen: "sistema",
    nombre: numero,
    numero_pedido: numero,
    tienda_texto: etiquetaTienda(u?.nombre ?? "", etiquetas.tienda.opciones) ?? fila.tienda_texto ?? null,
    orden_id: ordenId,
    unidad_id: o.unidad_id,
    courier: fila.courier,
    estado: fila.estado ?? null,
    estado_grupo: fila.estado_grupo ?? "sin_estado",
    edo_pago: cobra > 0 ? "PENDIENTE" : pagado ? "PAGADO" : null,
    por_cobrar: cobra,
    coste_envio: fila.coste_envio ?? null,
    fecha_despacho: fila.fecha_despacho,
    periodo: fila.periodo ?? null,
    ...sello,
  });
  const texto = `${numero} separado del envío ${String(fila.numero_pedido ?? "")}`;
  await supabase.from("despacho_actividad").insert([
    { item_id: String(itemId), texto, autor_id: usuario.id, autor_nombre: quien(usuario) },
    { item_id: nuevo, texto, autor_id: usuario.id, autor_nombre: quien(usuario) },
  ]);
  revalidatePath("/despacho-ciudad");
  return { ok: true };
}

/** «Unirlos en un envío»: el mismo cliente con otro nombre o teléfono. La segunda fila se suma a la primera y se archiva (queda en Archivados). */
export async function unirEnvios(itemIdPrincipal: string, itemIdOtro: string): Promise<{ ok: true } | { error: string }> {
  let usuario: UsuarioActual;
  try {
    usuario = await requireAlgunModulo(MODULOS, true);
  } catch {
    return { error: "No tienes permiso para cambiar la carga." };
  }
  if (itemIdPrincipal === itemIdOtro) return { error: "Elige dos envíos distintos." };
  const supabase = createServiceClient();
  const [a, b] = await Promise.all([filaDeCarga(supabase, String(itemIdPrincipal)), filaDeCarga(supabase, String(itemIdOtro))]);
  if (!a || !b) return { error: "No se encontraron los dos envíos." };
  if (a.courier !== b.courier || a.fecha_despacho !== b.fecha_despacho) return { error: "Solo se unen envíos del mismo delivery y el mismo día." };
  const viaje = (f: Record<string, unknown>) => ["CAMBIO", "RETIRO", "COMPLEMENTO"].includes(String(f.forma_pago ?? "").toUpperCase());
  if (viaje(a) || viaje(b)) return { error: "Los cambios, retiros y complementos van en su propia fila." };
  if (!b.orden_id) return { error: "El segundo envío no tiene su pedido enlazado." };
  const ahora = new Date().toISOString();
  const sello = { editado_en: ahora, editado_por: usuario.id, actualizado_monday: ahora, leido_en: ahora };
  const numeros = String(b.numero_pedido ?? "")
    .split("/")
    .map((x) => x.trim())
    .filter(Boolean)
    .reduce((acc, n) => numeroUnido(acc, n), String(a.numero_pedido ?? ""));
  const otras = [...new Set([...((a.otras_ordenes as string[] | null) ?? []), String(b.orden_id), ...((b.otras_ordenes as string[] | null) ?? [])])].filter((x) => x && x !== a.orden_id);
  const cobra = Math.round((Number(a.por_cobrar ?? 0) + Number(b.por_cobrar ?? 0)) * 100) / 100;
  const { error } = await supabase
    .from("mon_despachos")
    .update({ numero_pedido: numeros, nombre: numeros, otras_ordenes: otras, por_cobrar: cobra, edo_pago: cobra > 0 ? "PENDIENTE" : (a.edo_pago ?? null), ...sello })
    .eq("item_id", String(itemIdPrincipal));
  if (error) return { error: "No se pudo unir." };
  await supabase.from("mon_despachos").update({ ...sello, archivado_en: ahora, archivado_por: usuario.id, orden_id: null }).eq("item_id", String(itemIdOtro));
  await supabase.from("despacho_actividad").insert([
    { item_id: String(itemIdPrincipal), texto: `Unido con ${String(b.numero_pedido ?? "")} en un envío`, autor_id: usuario.id, autor_nombre: quien(usuario) },
    { item_id: String(itemIdOtro), texto: `Unido al envío ${numeros} (esta fila queda archivada)`, autor_id: usuario.id, autor_nombre: quien(usuario) },
  ]);
  revalidatePath("/despacho-ciudad");
  return { ok: true };
}

/** «Quitar» de la carga: el delivery al final no se lleva ese paquete. La fila se archiva (no se borra) y el inventario la toma como no salida. */
export async function quitarDeLaCarga(itemId: string): Promise<{ ok: true } | { error: string }> {
  let usuario: UsuarioActual;
  try {
    usuario = await requireAlgunModulo(MODULOS, true);
  } catch {
    return { error: "No tienes permiso para cambiar la carga." };
  }
  const supabase = createServiceClient();
  const fila = await filaDeCarga(supabase, String(itemId));
  if (!fila) return { error: "Ese envío ya no está en la carga." };
  if (fila.origen !== "sistema") return { error: "Ese envío viene de Monday: quítalo allá." };
  if (fila.estado && fila.estado !== "RECOLECTADO") return { error: `Ya está ${String(fila.estado).toLowerCase()}: no se quita de la carga.` };
  const ahora = new Date().toISOString();
  const { error } = await supabase.from("mon_despachos").update({ editado_en: ahora, editado_por: usuario.id, archivado_en: ahora, archivado_por: usuario.id, orden_id: null }).eq("item_id", String(itemId));
  if (error) return { error: "No se pudo quitar." };
  await supabase.from("despacho_actividad").insert({ item_id: String(itemId), texto: "Quitado de la carga (no se lo llevó)", autor_id: usuario.id, autor_nombre: quien(usuario) });
  // Si ya se había restado, la unidad de cada pedido del envío vuelve al físico y queda apartada. Los pedidos se leen de `fila`: al archivar se borró `orden_id`.
  let errorInventario: string | null = null;
  for (const id of [fila.orden_id as string | null, ...((fila.otras_ordenes as string[] | null) ?? [])]) if (id) errorInventario = (await devolverSalida(supabase, id, String(itemId))) ?? errorInventario;
  revalidatePath("/despacho-ciudad");
  return errorInventario ? { error: `Se quitó de la carga, pero ${errorInventario}` } : { ok: true };
}

export interface EnvioDeCarga {
  itemId: string;
  numero: string;
  tienda: string | null;
  forma: string | null;
  estado: string | null;
  porCobrar: number;
  sistema: boolean;
  /** Los pedidos unidos a este envío además del principal (para «Separar»). */
  unidos: { ordenId: string; numero: string }[];
}

/** Lo que lleva un delivery ese día (la lista de la carga). */
export async function cargaDelDia(courier: string, dia: string): Promise<EnvioDeCarga[]> {
  await requireAlgunModulo(MODULOS);
  if (!esDia(dia) || !courier) return [];
  const supabase = createServiceClient();
  const { data } = await supabase
    .from("mon_despachos")
    .select("item_id, numero_pedido, tienda_texto, forma_pago, estado, por_cobrar, origen, otras_ordenes, unidad_id, posicion, editado_en")
    .eq("clase", "ciudad")
    .eq("courier", courier)
    .eq("fecha_despacho", dia)
    .is("archivado_en", null)
    .order("editado_en", { ascending: false })
    .limit(300);
  const permitidas = await cargarTiendasPermitidas();
  const filas = ((data ?? []) as Record<string, unknown>[]).filter((f) => !f.unidad_id || puedeVerUnidad(permitidas, String(f.unidad_id)));
  const otrasIds = [...new Set(filas.flatMap((f) => ((f.otras_ordenes as string[] | null) ?? []).filter(Boolean)))];
  const numeros = new Map<string, string>();
  if (otrasIds.length) {
    const { data: os } = await supabase.from("ven_ordenes").select("id, numero").in("id", otrasIds);
    for (const o of os ?? []) numeros.set(String(o.id), String(o.numero).replace(/^#/, ""));
  }
  return filas.map((f) => ({
    itemId: String(f.item_id),
    numero: String(f.numero_pedido ?? ""),
    tienda: (f.tienda_texto as string | null) ?? null,
    forma: (f.forma_pago as string | null) ?? null,
    estado: (f.estado as string | null) ?? null,
    porCobrar: Number(f.por_cobrar ?? 0) || 0,
    sistema: f.origen === "sistema",
    unidos: ((f.otras_ordenes as string[] | null) ?? []).filter(Boolean).map((id) => ({ ordenId: id, numero: numeros.get(id) ?? "otro pedido" })),
  }));
}
