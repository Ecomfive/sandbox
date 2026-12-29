"use server";

// Envíos Delivery › Reprogramados y «Recibido en bodega» (29 dic 2026, pedido de María José, puntos 1 a 3; migración 1251).
// - «Recibido en bodega»: en la ficha del delivery, Despacho marca los paquetes Fallido o Por devolver a bodega que le devolvió. El estado no cambia.
// - «Sacar a ruta»: el pedido reprogramado (ya recibido, ya armado) sale con el delivery elegido sin volver a pistolearlo: se crea su fila del día en
//   Recolectado, con `salida_de` apuntando a la reprogramada. A la tercera salida se avisa a Administración.
// - «Programar»: la fecha nueva y, en un fuera de ruta, quién lo lleva (ficha F).

import { revalidatePath } from "next/cache";
import { requireAlgunModulo, type UsuarioActual } from "@/lib/auth";
import { costeDe } from "@/lib/despacho/asignacion";
import { hayReprogramados, aReprogramado, COLUMNAS_REPROGRAMADO, filasDeLosPedidos } from "@/lib/despacho/reprogramados-servidor";
import { diaCorto, esFueraDeRuta, MAX_SALIDAS, MOTIVO_FUERA_RUTA_ATC, motivoNoSale, salidasHasta, siguienteSalida } from "@/lib/despacho/reprogramados";
import { sumarDias } from "@/lib/despacho/panel-repartidor";
import { diaEnPanama } from "@/lib/dia-panama";
import { grupoDeEstado, leerReglasEstado } from "@/lib/monday/columnas";
import { createServiceClient } from "@/lib/supabase/server";
import { personasConModulos } from "@/lib/whatsapp/personas-crm";
import { devolverSalida } from "@/lib/wms/salidas-venta-servidor";
import { repartidoresAsignables } from "./asignacion-actions";

const MODULOS = ["despacho-ciudad"];
const FALTA_MIGRACION = "Falta correr en Supabase la migración 1251 (Reprogramados).";
const esDia = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const quien = (u: UsuarioActual) => u.nombre ?? u.email;
const VIAJES = ["CAMBIO", "RETIRO", "COMPLEMENTO"];
const RUTAS = ["/despacho-ciudad", "/despacho-ciudad/reprogramados", "/repartidor"];

async function escritor(): Promise<UsuarioActual | null> {
  try {
    return await requireAlgunModulo(MODULOS, true);
  } catch {
    return null;
  }
}

const idsLimpios = (ids: unknown): string[] => (Array.isArray(ids) ? [...new Set(ids.map(String).filter((s) => /^[A-Za-z0-9_-]{1,80}$/.test(s)))].slice(0, 200) : []);

/**
 * «Recibido en bodega» (o quitarlo, si se marcó por error y todavía no volvió a salir). Solo filas Fallido o Por devolver a bodega, sin archivar.
 * El inventario (WMS) deja de contar el paquete como salido cuando está recibido.
 */
export async function marcarRecibidoBodega(itemIds: string[], recibido = true): Promise<{ ok: true; cuantos: number } | { error: string }> {
  const usuario = await escritor();
  if (!usuario) return { error: "No tienes permiso para recibir paquetes en Envíos Delivery." };
  const ids = idsLimpios(itemIds);
  if (!ids.length) return { error: "Marca los paquetes que recibiste." };
  const supabase = createServiceClient();
  if (!(await hayReprogramados(supabase))) return { error: FALTA_MIGRACION };
  const { data, error } = await supabase.from("mon_despachos").select("item_id, estado, recibido_bodega_en, archivado_en, clase, orden_id, otras_ordenes, fecha_despacho").in("item_id", ids);
  if (error) return { error: "No se pudo revisar los paquetes. Vuelve a probar." };
  const filas = ((data ?? []) as Record<string, unknown>[]).filter((f) => f.clase === "ciudad" && !f.archivado_en && ["FALLIDO", "POSPUESTO"].includes(String(f.estado)) && !!f.recibido_bodega_en !== recibido);
  if (!filas.length) return { error: recibido ? "Esos paquetes ya estaban recibidos, o no están en Fallido ni en Por devolver a bodega." : "Esos paquetes no estaban recibidos." };
  let quedan = filas.map((f) => String(f.item_id));
  if (!recibido) {
    // Lo que ya volvió a salir desde Reprogramados no se desmarca: el paquete ya está en otra ruta.
    const { data: salidas } = await supabase.from("mon_despachos").select("salida_de").in("salida_de", quedan).is("archivado_en", null);
    const salieron = new Set(((salidas ?? []) as { salida_de: string }[]).map((s) => s.salida_de));
    quedan = quedan.filter((id) => !salieron.has(id));
    if (!quedan.length) return { error: "Ya volvió a salir desde Reprogramados: no se puede quitar «Recibido en bodega»." };
  }
  // Las filas gemelas (con Monday conectado, el mismo pedido puede estar el mismo día en Monday y en el sistema; la pantalla muestra una sola): se
  // marcan o desmarcan igual, para que el WMS no vea el paquete todavía fuera. Mismo pedido y mismo día, sin archivar y sin `salida_de` (un viaje nuevo no).
  const elegidas = filas.filter((f) => quedan.includes(String(f.item_id)));
  const ordenesDe = (f: Record<string, unknown>) => [f.orden_id as string | null, ...((f.otras_ordenes as string[] | null) ?? [])].filter(Boolean) as string[];
  const todasOrdenes = [...new Set(elegidas.flatMap(ordenesDe))];
  const dias = [...new Set(elegidas.map((f) => String(f.fecha_despacho ?? "")).filter(Boolean))];
  let gemelas: string[] = [];
  if (todasOrdenes.length && dias.length) {
    const lista = todasOrdenes.slice(0, 150).join(",");
    let q = supabase
      .from("mon_despachos")
      .select("item_id, orden_id, otras_ordenes, fecha_despacho")
      .eq("clase", "ciudad")
      .is("archivado_en", null)
      .is("salida_de", null)
      .in("estado", ["FALLIDO", "POSPUESTO"])
      .in("fecha_despacho", dias)
      .or(`orden_id.in.(${lista}),otras_ordenes.ov.{${lista}}`);
    q = recibido ? q.is("recibido_bodega_en", null) : q.not("recibido_bodega_en", "is", null);
    const { data: posibles } = await q.limit(500);
    gemelas = ((posibles ?? []) as Record<string, unknown>[])
      .filter((g) => !quedan.includes(String(g.item_id)) && elegidas.some((f) => f.fecha_despacho === g.fecha_despacho && ordenesDe(f).some((o) => ordenesDe(g).includes(o))))
      .map((g) => String(g.item_id));
  }
  const ahora = new Date().toISOString();
  const { error: e2 } = await supabase
    .from("mon_despachos")
    .update(recibido ? { recibido_bodega_en: ahora, recibido_bodega_por: usuario.id, recibido_bodega_por_nombre: quien(usuario) } : { recibido_bodega_en: null, recibido_bodega_por: null, recibido_bodega_por_nombre: null })
    .in("item_id", [...quedan, ...gemelas]);
  if (e2) return { error: "No se pudo guardar. Vuelve a probar." };
  const texto = recibido ? "Recibido en bodega" : "Se quitó «Recibido en bodega»";
  await supabase.from("despacho_actividad").insert([
    ...quedan.map((id) => ({ item_id: id, texto, autor_id: usuario.id, autor_nombre: quien(usuario) })),
    ...gemelas.map((id) => ({ item_id: id, texto: `${texto} (con su fila gemela del mismo día)`, autor_id: usuario.id, autor_nombre: quien(usuario) })),
  ]);
  // El inventario (WMS): lo recibido vuelve al físico, una vez por pedido de la fila (ya con la marca puesta, el WMS no lo cuenta como salido).
  // Al quitar la marca no se llama: la conciliación del WMS lo vuelve a contar como salido y lo descuenta sola.
  let errorInventario: string | null = null;
  if (recibido) {
    const ordenes = new Set<string>();
    for (const f of filas) if (quedan.includes(String(f.item_id))) for (const o of [f.orden_id as string | null, ...((f.otras_ordenes as string[] | null) ?? [])]) if (o) ordenes.add(o);
    for (const o of ordenes) errorInventario = (await devolverSalida(supabase, o).catch(() => "no se pudo devolver al inventario: revisar a mano.")) ?? errorInventario;
  }
  for (const p of RUTAS) revalidatePath(p);
  if (errorInventario) return { error: `Quedó «Recibido en bodega», pero ${errorInventario}` };
  return { ok: true, cuantos: quedan.length };
}

/**
 * «Revisado» (29 dic 2026, punto 5, ficha A): Despacho confirmó con el paquete en la mano una entrega en parte. La fila deja de estar «por revisar».
 */
export async function marcarEntregaRevisada(itemId: string): Promise<{ ok: true } | { error: string }> {
  const usuario = await escritor();
  if (!usuario) return { error: "No tienes permiso para revisar entregas en Envíos Delivery." };
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("mon_despachos")
    .update({ entrega_parcial: "revisada", editado_en: new Date().toISOString(), editado_por: usuario.id })
    .eq("item_id", String(itemId))
    .eq("entrega_parcial", "por_revisar")
    .select("item_id");
  if (error) return { error: /entrega_parcial/.test(error.message) ? "Falta correr en Supabase la migración 1252 (entregas en parte)." : "No se pudo guardar. Vuelve a probar." };
  if (!data?.length) return { error: "Esa entrega ya estaba revisada." };
  await supabase.from("despacho_actividad").insert({ item_id: String(itemId), texto: "Entrega en parte revisada por Despacho", autor_id: usuario.id, autor_nombre: quien(usuario) });
  revalidatePath("/despacho-ciudad");
  return { ok: true };
}

/** La fecha nueva y, si se elige, quién lo lleva y el horario (ficha F, o cambiar la fecha de un reprogramado). */
export async function programarReprogramado(d: { itemId: string; fecha: string | null; courier: string | null; horario?: string | null }): Promise<{ ok: true } | { error: string }> {
  const usuario = await escritor();
  if (!usuario) return { error: "No tienes permiso para programar pedidos en Envíos Delivery." };
  const hoy = diaEnPanama(Date.now());
  if (d.fecha !== null && (!esDia(d.fecha) || d.fecha < hoy || d.fecha > sumarDias(hoy, 60))) return { error: "Elige una fecha de hoy en adelante." };
  const supabase = createServiceClient();
  if (!(await hayReprogramados(supabase))) return { error: FALTA_MIGRACION };
  const repartidor = d.courier ? (await repartidoresAsignables()).find((r) => r.courier === d.courier) : null;
  if (d.courier && !repartidor) return { error: "Elige el delivery." };
  const { data: fila } = await supabase.from("mon_despachos").select("item_id, estado, archivado_en, orden_id, motivo_devolver, reprogramado_courier, reprogramado_para").eq("item_id", String(d.itemId)).maybeSingle();
  if (!fila || fila.archivado_en || fila.estado !== "POSPUESTO") return { error: "Ese pedido ya no está en Por devolver a bodega." };
  const horario = d.horario === undefined ? undefined : String(d.horario ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || null;
  const { error } = await supabase
    .from("mon_despachos")
    .update({ reprogramado_para: d.fecha, reprogramado_courier: repartidor?.courier ?? null, ...(horario !== undefined ? { reprogramado_horario: horario } : {}), editado_en: new Date().toISOString(), editado_por: usuario.id })
    .eq("item_id", String(d.itemId));
  if (error) return { error: "No se pudo guardar. Vuelve a probar." };
  const texto = [`Reprogramados: ${d.fecha ? `para el ${diaCorto(d.fecha)}` : "sin fecha"}`, repartidor ? `lo lleva ${repartidor.nombre}` : null, horario ? `horario ${horario}` : null].filter(Boolean).join(" · ");
  await supabase.from("despacho_actividad").insert({ item_id: String(d.itemId), texto, autor_id: usuario.id, autor_nombre: quien(usuario) });
  // Ficha F: el pedido fuera de ruta sale con otro delivery; en Pedidos de tienda queda la novedad (una vez por cambio de delivery o de fecha).
  const cambio = repartidor && d.fecha && (fila.reprogramado_courier !== repartidor.courier || fila.reprogramado_para !== d.fecha);
  if (cambio && esFueraDeRuta((fila.motivo_devolver as string | null) ?? null) && fila.orden_id)
    await supabase.from("ven_orden_notas").insert({ orden_id: fila.orden_id, texto: `Novedad: fuera de ruta, sale con otro delivery (${repartidor.nombre}) el ${diaCorto(d.fecha!)}.`, autor: quien(usuario) });
  revalidatePath("/despacho-ciudad/reprogramados");
  return { ok: true };
}

/**
 * Ficha F, «Que atención al cliente lo contacte» (29 dic 2026, pedido de María José): el pedido fuera de ruta no sale con otro delivery; pasa a
 * Devoluciones para que atención al cliente hable con el cliente. Queda la novedad en el pedido con dónde es, según el delivery.
 */
export async function fueraDeRutaAAtencion(itemId: string): Promise<{ ok: true } | { error: string }> {
  const usuario = await escritor();
  if (!usuario) return { error: "No tienes permiso para cambiar pedidos en Envíos Delivery." };
  const supabase = createServiceClient();
  if (!(await hayReprogramados(supabase))) return { error: FALTA_MIGRACION };
  const { data: fila } = await supabase.from("mon_despachos").select("item_id, estado, archivado_en, orden_id, motivo_devolver, comentario").eq("item_id", String(itemId)).maybeSingle();
  if (!fila || fila.archivado_en || fila.estado !== "POSPUESTO") return { error: "Ese pedido ya no está en Por devolver a bodega." };
  const { error } = await supabase
    .from("mon_despachos")
    .update({ motivo_devolver: MOTIVO_FUERA_RUTA_ATC, reprogramado_para: null, reprogramado_courier: null, reprogramado_horario: null, editado_en: new Date().toISOString(), editado_por: usuario.id })
    .eq("item_id", String(itemId));
  if (error) return { error: "No se pudo guardar. Vuelve a probar." };
  const donde = String(fila.comentario ?? "").split(" · ").find((p) => p && !p.startsWith("Fuera de mi ruta") && !/^pasa al \d/.test(p)) ?? null;
  await supabase.from("despacho_actividad").insert({ item_id: String(itemId), texto: "Fuera de ruta: Despacho lo pasó a Devoluciones para que atención al cliente contacte al cliente", autor_id: usuario.id, autor_nombre: quien(usuario) });
  if (fila.orden_id)
    await supabase.from("ven_orden_notas").insert({ orden_id: fila.orden_id, texto: `Novedad: fuera de ruta${donde ? ` (${donde.slice(0, 120)})` : ""}. Despacho pide que atención al cliente contacte al cliente.`, autor: quien(usuario) });
  for (const p of RUTAS) revalidatePath(p);
  return { ok: true };
}

export type ResultadoSacar = { error: string } | { ok: true; sacados: string[]; noSalieron: string[]; terceraPorConfirmar?: string[] };

/**
 * «Sacar a ruta»: cada pedido marcado sale el `dia` con el delivery elegido, sin volver a pistolearlo. No sale lo que ya salió, lo que ya está en la ruta
 * de ese día, lo que falta recibir en bodega o lo que es para otro día (se dice cuál y por qué). La tercera salida pide confirmarla y avisa a Administración.
 */
export async function sacarARuta(d: { itemIds: string[]; courier: string; dia: string; confirmarTercera?: boolean }): Promise<ResultadoSacar> {
  const usuario = await escritor();
  if (!usuario) return { error: "No tienes permiso para sacar pedidos a ruta." };
  const hoy = diaEnPanama(Date.now());
  if (!esDia(d?.dia) || d.dia < hoy || d.dia > sumarDias(hoy, 60)) return { error: "Elige el día de la salida (de hoy en adelante)." };
  const ids = idsLimpios(d.itemIds);
  if (!ids.length) return { error: "Marca los pedidos que van a salir." };
  const supabase = createServiceClient();
  if (!(await hayReprogramados(supabase))) return { error: FALTA_MIGRACION };
  const repartidor = (await repartidoresAsignables()).find((r) => r.courier === d.courier);
  if (!repartidor) return { error: "Elige con quién se va." };
  const { data, error } = await supabase.from("mon_despachos").select(`${COLUMNAS_REPROGRAMADO}, unidad_id, edo_pago, clase, archivado_en`).in("item_id", ids);
  if (error) return { error: "No se pudo leer los pedidos. Vuelve a probar." };
  const crudas = ((data ?? []) as unknown as Record<string, unknown>[]).filter((r) => r.clase === "ciudad" && !r.archivado_en && r.estado === "POSPUESTO");
  if (!crudas.length) return { error: "Esos pedidos ya no están en Reprogramados." };
  const filas = crudas.map((r) => ({ cruda: r, fila: aReprogramado(r) }));
  const otras = await filasDeLosPedidos(supabase, filas.map((f) => f.fila), sumarDias(hoy, -120));

  const noSalieron: string[] = [];
  const listos: { cruda: Record<string, unknown>; fila: ReturnType<typeof aReprogramado>; salidas: number }[] = [];
  for (const { cruda, fila } of filas) {
    const yaEnElDia = otras.find((o) => o.itemId !== fila.itemId && o.fecha === d.dia && !VIAJES.includes(String(o.formaPago ?? "").toUpperCase()) && [fila.ordenId, ...fila.otras].some((x) => x && (o.ordenId === x || o.otras.includes(x))));
    const motivo = motivoNoSale(fila, d.dia, siguienteSalida(fila, otras), yaEnElDia?.courier ?? null);
    if (motivo) noSalieron.push(motivo);
    else listos.push({ cruda, fila, salidas: salidasHasta(fila, otras) });
  }
  const terceras = listos.filter((l) => l.salidas >= MAX_SALIDAS);
  if (terceras.length && !d.confirmarTercera) return { ok: true, sacados: [], noSalieron, terceraPorConfirmar: terceras.map((t) => t.fila.numero ?? t.fila.itemId) };

  const { data: tarifasFila } = await supabase.from("despacho_deliverys").select("tarifa_entrega, tarifa_cambio").contains("couriers", [repartidor.courier]).limit(1).maybeSingle();
  const tarifas = { entrega: Number(tarifasFila?.tarifa_entrega ?? 3.65), cambio: Number(tarifasFila?.tarifa_cambio ?? 2) };
  const { data: cfgEstados } = await supabase.from("mon_config").select("estados").eq("id", 1).maybeSingle();
  const recolectado = { estado: "RECOLECTADO", estado_grupo: grupoDeEstado("RECOLECTADO", leerReglasEstado(cfgEstados?.estados)) };
  const ahora = new Date().toISOString();
  const sacados: string[] = [];
  for (const { cruda, fila, salidas } of listos) {
    const viaje = VIAJES.includes(String(fila.formaPago ?? "").toUpperCase());
    const porCobrar = Number(cruda.por_cobrar ?? 0) || 0;
    const nuevo = `S${crypto.randomUUID().replace(/-/g, "")}`;
    const comentario = [
      `Reprogramado del ${diaCorto(fila.fecha)}${fila.motivo ? ` (${fila.motivo})` : ""}`,
      fila.horario ? `Horario: ${fila.horario}` : null,
      fila.motivo === "Fuera de mi ruta" ? (fila.comentario ?? "").split(" · ").find((p) => p.startsWith("Es en ")) ?? null : null,
    ]
      .filter(Boolean)
      .join(" · ")
      .slice(0, 1000);
    const { error: e1 } = await supabase.from("mon_despachos").insert({
      item_id: nuevo,
      tablero_id: "sistema",
      clase: "ciudad",
      origen: "sistema",
      nombre: cruda.nombre ?? fila.numero,
      numero_pedido: cruda.numero_pedido ?? fila.numero,
      orden_id: fila.ordenId,
      otras_ordenes: fila.otras.length ? fila.otras : null,
      unidad_id: cruda.unidad_id ?? null,
      tienda_texto: cruda.tienda_texto ?? null,
      courier: repartidor.courier,
      forma_pago: viaje ? cruda.forma_pago : null,
      por_cobrar: porCobrar,
      edo_pago: porCobrar > 0 ? "PENDIENTE" : cruda.edo_pago === "PAGADO" ? "PAGADO" : null,
      coste_envio: costeDe(tarifas, viaje ? "CAM" : null),
      comentario,
      ...recolectado,
      fecha_despacho: d.dia,
      periodo: `${d.dia.slice(0, 7)}-01`,
      salida_de: fila.itemId,
      editado_en: ahora,
      editado_por: usuario.id,
      actualizado_monday: ahora,
      leido_en: ahora,
    });
    if (e1) {
      noSalieron.push(`${fila.numero ?? "Un pedido"}: no se pudo sacar a ruta. Vuelve a probar.`);
      continue;
    }
    sacados.push(fila.numero ?? fila.itemId);
    const tercera = salidas >= MAX_SALIDAS;
    const texto = `Sacado a ruta desde Reprogramados con ${repartidor.nombre} para el ${diaCorto(d.dia)} (salida ${salidas + 1})${tercera ? " · pasa del máximo de 2 salidas" : ""}`;
    await supabase.from("despacho_actividad").insert([
      { item_id: fila.itemId, texto, autor_id: usuario.id, autor_nombre: quien(usuario) },
      { item_id: nuevo, texto: `Sale de Reprogramados (era del ${diaCorto(fila.fecha)} con ${fila.courier ?? "otro delivery"}) · salida ${salidas + 1}`, autor_id: usuario.id, autor_nombre: quien(usuario) },
    ]);
    // Un cambio, retiro o complemento: su solicitud pasa a apuntar al reparto nuevo (al entregarse, la cierra ese).
    if (viaje) await supabase.from("mon_postventa").update({ despacho_item_id: nuevo }).eq("despacho_item_id", fila.itemId);
    if (tercera) await avisarTercera(supabase, fila.numero ?? fila.itemId, fila.tienda, salidas + 1, usuario);
  }
  for (const p of RUTAS) revalidatePath(p);
  return { ok: true, sacados, noSalieron };
}

/** A la tercera salida, un aviso a Administración (quien puede modificar Usuarios y roles). Si no se puede, sigue. */
async function avisarTercera(supabase: ReturnType<typeof createServiceClient>, numero: string, tienda: string | null, salida: number, autor: UsuarioActual) {
  const admins = (await personasConModulos(supabase, ["usuarios"]).catch(() => [])).filter((p) => !p.soloLectura && p.id !== autor.id);
  if (!admins.length) return;
  await supabase
    .from("notificaciones_usuario")
    .insert(
      admins.map((a) => ({
        usuario_id: a.id,
        tipo: "tarea",
        titulo: `Pedido ${numero}${tienda ? ` (${tienda})` : ""}: ${salida}.ª salida`,
        texto: `Salió otra vez a ruta desde Reprogramados: ya pasa del máximo de ${MAX_SALIDAS} salidas.`,
        href: "/despacho-ciudad/reprogramados",
        autor_id: autor.id,
        autor_nombre: quien(autor),
      })),
    )
    .then(
      () => null,
      () => null,
    );
}
