"use server";

// Reportería de pedidos (22 dic 2026). Quién hace qué: seguimiento y control edita la ficha, deja observaciones y cierra el mes; quien concilia solo
// acredita y observa el depósito; quien tiene «autorizar cambios» autoriza los de un pedido cerrado (nunca quien los pidió); ATC y Despacho contestan lo que se les pregunta desde su
// propia sección. Todo cambio a mano lleva motivo y queda en `ven_orden_ediciones` con el antes y el después.

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { pasoPedidoAtc } from "@/app/(app)/tienda-pedidos/gestion-actions";
import { comprobantesPedido } from "@/app/(app)/tienda-pedidos/comprobantes-actions";
import { registrarAuditoria } from "@/lib/auditoria";
import { getUsuarioActual, type UsuarioActual } from "@/lib/auth";
import { diaEnPanama } from "@/lib/dia-panama";
import { guardarCobros, validarCobro } from "@/lib/conciliacion/guardar";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { esResponsable } from "@/lib/reporteria/cobros";
import { MODULO_ACREDITAR, MODULO_REPORTERIA, permisosRep } from "@/lib/reporteria/contexto";
import { cambiosAMano, cargarMes, observacionesDe, SIN_MIGRACION, type CambioRep } from "@/lib/reporteria/datos";
import { comoTexto, editableDeFicha, motivoValido, nombreDeCampo } from "@/lib/reporteria/editables";
import { DESDE, esMesImportado, marcaDeCierre, mesesDeReporteria, mesesHasta, tiendasDeReporteria } from "@/lib/reporteria/periodo";
import { validarFilaPrefactura } from "@/lib/reporteria/prefactura";
import type { ObservacionRep } from "@/lib/reporteria/tipos";
import { createServiceClient } from "@/lib/supabase/server";
import { cerradoPorFinanzas } from "@/lib/tienda/gestion-atc";
import { etiquetasDe } from "@/lib/tienda/ordenes-finanzas";
import { metodoDePago } from "@/lib/ventas/matriz";
import { valorEditado } from "@/lib/ventas/reporteria";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const SIN_PERMISO = "No tienes permiso para esto en la Reportería.";
const NO_ESTA = "No se encontró el pedido.";
const nombreDe = (u: UsuarioActual) => (u.nombre || u.email || "Alguien").trim();
const limpio = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const escribe = (u: UsuarioActual, modulos: string[]) => modulos.some((m) => u.modulos.includes(m) && !u.modulosSoloLectura.includes(m));

interface Orden {
  id: string;
  numero: string;
  unidad: string;
  fila: Record<string, unknown>;
}

/** El pedido, si es de una tienda de la Reportería que la persona puede ver. `columnas` son nombres del código, nunca del navegador. */
async function pedidoDe(supabase: SupabaseClient, usuario: UsuarioActual, ordenId: unknown, columnas = ""): Promise<Orden | null> {
  if (typeof ordenId !== "string" || !UUID.test(ordenId)) return null;
  const cols: string = `id, numero, fecha, unidad_id, cierre_mes, fin_unidades!inner(id, nombre, paises(codigo))${columnas ? `, ${columnas}` : ""}`;
  const { data } = await supabase.from("ven_ordenes").select(cols).eq("id", ordenId).maybeSingle();
  const o = data as unknown as Record<string, unknown> | null;
  const u = (Array.isArray(o?.fin_unidades) ? o?.fin_unidades[0] : o?.fin_unidades) as { id: string; nombre: string; paises: { codigo: string } | { codigo: string }[] | null } | undefined;
  if (!o || !u || !tiendasDeReporteria([u]).length || String(o.fecha) < DESDE) return null;
  const pais = Array.isArray(u.paises) ? u.paises[0] : u.paises;
  if (pais?.codigo !== "PA" || !puedeVerPais(usuario.paisesPermitidos, "PA")) return null;
  if (!puedeVerUnidad(await cargarTiendasPermitidas(), u.id)) return null;
  return { id: String(o.id), numero: String(o.numero), unidad: u.id, fila: o };
}

async function anotarCambio(supabase: SupabaseClient, usuario: { id: string | null; nombre: string | null }, ordenId: string, campo: string, antes: unknown, despues: unknown, motivo: string | null, autorizo: string | null = null) {
  await supabase.from("ven_orden_ediciones").insert({
    orden_id: ordenId,
    campo,
    antes: comoTexto(antes)?.slice(0, 300) ?? null,
    despues: comoTexto(despues)?.slice(0, 300) ?? null,
    motivo,
    autorizado_por: autorizo,
    usuario_id: usuario.id,
    usuario_nombre: usuario.nombre,
  });
}

export interface DetalleRep {
  observaciones: ObservacionRep[];
  cambios: CambioRep[];
  /** La entrada del banco con la que se concilió, de «Cobros de tiendas». */
  conciliado: { lineaId: string; fecha: string; banco: string; metodo: string | null; a: string } | null;
}

/** Sin la migración 1230 no hay nada que mostrar. */
async function conciliadoCon(supabase: SupabaseClient, ordenId: string): Promise<DetalleRep["conciliado"]> {
  const { data } = await supabase.from("cob_pedidos").select("linea_id, conc_lineas!linea_id(fecha, referencia, descripcion, fin_cuentas(nombre), cob_lineas(metodo))").eq("orden_id", ordenId).maybeSingle();
  const uno = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));
  const l = uno(data?.conc_lineas as unknown as { fecha: string; referencia: string | null; descripcion: string | null; fin_cuentas: { nombre: string } | { nombre: string }[] | null; cob_lineas: { metodo: string | null } | { metodo: string | null }[] | null } | null);
  if (!data || !l) return null;
  return { lineaId: data.linea_id as string, fecha: String(l.fecha).slice(0, 10), banco: uno(l.fin_cuentas)?.nombre ?? "Banco", metodo: uno(l.cob_lineas)?.metodo ?? null, a: l.referencia ?? l.descripcion ?? "" };
}

/** Lo que la ficha pide al abrirse: las observaciones y los cambios a mano del pedido. */
export async function detallePedidoRep(ordenId: string): Promise<DetalleRep | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || ![MODULO_REPORTERIA, MODULO_ACREDITAR].some((m) => usuario.modulos.includes(m))) return { error: SIN_PERMISO };
  const supabase = createServiceClient();
  const o = await pedidoDe(supabase, usuario, ordenId);
  if (!o) return { error: NO_ESTA };
  const [observaciones, cambios, conciliado] = await Promise.all([observacionesDe(supabase, o.id), cambiosAMano(supabase, { ordenId: o.id }, 50), conciliadoCon(supabase, o.id)]);
  return { observaciones, cambios, conciliado };
}

/** Escribe el campo y lo que depende de él. */
async function aplicarCampo(supabase: SupabaseClient, o: Orden, columna: string, valor: string | number | boolean | null): Promise<string | null> {
  const cambio: Record<string, unknown> = { [columna]: valor, actualizado_en: new Date().toISOString() };
  // El envío del pedido es la suma de los dos (lo que usa Ventas por tienda) y la forma de pago dice cómo se cobró.
  if (columna === "monto_envio" || columna === "monto_envio_se") {
    const otro = o.fila[columna === "monto_envio" ? "monto_envio_se" : "monto_envio"];
    cambio.costo_envio = Math.round(((Number(valor) || 0) + (Number(otro) || 0)) * 100) / 100;
  }
  if (columna === "forma_pago_texto") cambio.metodo_pago = metodoDePago(valor as string | null);
  const { error } = await supabase.from("ven_ordenes").update(cambio).eq("id", o.id);
  return error ? "No se pudo guardar." : null;
}

/** «Editar» de la ficha: un campo con su motivo. En un pedido cerrado no cambia nada todavía: queda por autorizar. */
export async function editarPedidoRep(ordenId: string, columna: string, valor: unknown, motivoCrudo: unknown): Promise<{ error: string } | { ok: true; pendiente: boolean }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !permisosRep(usuario).editar) return { error: SIN_PERMISO };
  const campo = editableDeFicha(columna);
  if (!campo) return { error: "Ese dato no se edita a mano." };
  const v = valorEditado(campo, valor);
  if (!v.ok) return { error: v.error };
  const motivo = motivoValido(motivoCrudo);
  if (!motivo) return { error: "Escribe el motivo del cambio." };
  const supabase = createServiceClient();
  const o = await pedidoDe(supabase, usuario, ordenId, `${campo.columna}, monto_envio, monto_envio_se`);
  if (!o) return { error: NO_ESTA };
  const antes = o.fila[campo.columna];
  if (comoTexto(antes) === comoTexto(v.valor)) return { error: "El dato ya está así." };
  if (o.fila.cierre_mes) {
    const { error } = await supabase
      .from("rep_autorizaciones")
      .insert({ orden_id: o.id, campo: campo.columna, antes: comoTexto(antes), valor: v.valor, motivo, pedido_por: usuario.id, pedido_por_nombre: nombreDe(usuario) });
    if (error) return { error: error.code === "23505" ? "Ese dato ya tiene un cambio esperando autorización." : "No se pudo pedir la autorización." };
    revalidatePath("/tienda-reporteria", "layout");
    return { ok: true, pendiente: true };
  }
  const falla = await aplicarCampo(supabase, o, campo.columna, v.valor);
  if (falla) return { error: falla };
  await anotarCambio(supabase, { id: usuario.id, nombre: nombreDe(usuario) }, o.id, campo.columna, antes, v.valor, motivo);
  revalidatePath("/tienda-reporteria", "layout");
  return { ok: true, pendiente: false };
}

/** Acepta o rechaza el cambio de un pedido cerrado. */
export async function resolverAutorizacionRep(id: string, autorizar: boolean): Promise<{ error?: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !permisosRep(usuario).autorizar) return { error: "Lo autoriza el equipo de administración: pide el permiso «Reportería: autorizar cambios»." };
  if (!UUID.test(String(id))) return { error: "Solicitud no válida." };
  const supabase = createServiceClient();
  const { data: a } = await supabase.from("rep_autorizaciones").select("id, orden_id, campo, valor, motivo, pedido_por, pedido_por_nombre, estado").eq("id", id).maybeSingle();
  if (!a || a.estado !== "pendiente") return { error: "La solicitud ya se resolvió." };
  if (a.pedido_por === usuario.id) return { error: "La autoriza otra persona, no quien la pidió." };
  const campo = editableDeFicha(a.campo);
  const o = campo ? await pedidoDe(supabase, usuario, a.orden_id, `${campo.columna}, monto_envio, monto_envio_se`) : null;
  if (!campo || !o) return { error: NO_ESTA };
  // Primero se cierra la solicitud: dos clics no aplican el cambio dos veces.
  const { data: tomada } = await supabase
    .from("rep_autorizaciones")
    .update({ estado: autorizar === true ? "autorizada" : "rechazada", resuelto_por_nombre: nombreDe(usuario), resuelto_en: new Date().toISOString() })
    .eq("id", id)
    .eq("estado", "pendiente")
    .select("id");
  if (!tomada?.length) return { error: "La solicitud ya se resolvió." };
  if (autorizar === true) {
    const antes = o.fila[campo.columna];
    const falla = await aplicarCampo(supabase, o, campo.columna, a.valor as string | number | boolean | null);
    if (falla) {
      await supabase.from("rep_autorizaciones").update({ estado: "pendiente", resuelto_por_nombre: null, resuelto_en: null }).eq("id", id);
      return { error: falla };
    }
    await anotarCambio(supabase, { id: a.pedido_por as string | null, nombre: a.pedido_por_nombre as string | null }, o.id, campo.columna, antes, a.valor, a.motivo as string, nombreDe(usuario));
  }
  await registrarAuditoria({
    accion: autorizar === true ? "reporteria_autorizar_cambio" : "reporteria_rechazar_cambio",
    entidad: "rep_pedidos",
    entidadId: o.id,
    detalle: `${o.numero} · ${nombreDeCampo(campo.columna)}`,
  });
  revalidatePath("/tienda-reporteria", "layout");
  return {};
}

/** Quien concilia acredita el pago: en Shopify queda «acreditado» y Pagado, y aquí la fecha, el banco y la referencia. */
export async function acreditarPedidoRep(ordenId: string, datos: { fecha?: unknown; banco?: unknown; referencia?: unknown; motivo?: unknown }): Promise<{ error: string } | { ok: true; aviso?: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !permisosRep(usuario).acreditar) return { error: "Acredita quien lleva la conciliación." };
  const fecha = typeof datos?.fecha === "string" && DIA.test(datos.fecha) && datos.fecha <= diaEnPanama() ? datos.fecha : null;
  const banco = limpio(datos?.banco, 80);
  const referencia = limpio(datos?.referencia, 80);
  if (!fecha) return { error: "Pon la fecha del depósito (hoy o antes)." };
  if (!banco) return { error: "Escribe el banco." };
  if (!referencia) return { error: "Escribe la referencia del depósito." };
  const supabase = createServiceClient();
  const o = await pedidoDe(supabase, usuario, ordenId, "estado_entrega, estado_pago, etiquetas, acreditado_en, acreditado_banco, acreditado_referencia, pago_anticipado_en");
  if (!o) return { error: NO_ESTA };
  if (o.fila.cierre_mes) return { error: "El pedido ya está en el cierre del mes." };
  if (o.fila.estado_entrega !== "entregada" && !o.fila.pago_anticipado_en) return { error: "Se acredita un pedido entregado o pagado por anticipado." };
  const antes = o.fila.acreditado_en ? [o.fila.acreditado_en, o.fila.acreditado_banco, o.fila.acreditado_referencia].filter(Boolean).join(" · ") : null;
  const motivo = antes ? motivoValido(datos?.motivo) : null;
  if (antes && !motivo) return { error: "Ya estaba acreditado: escribe el motivo del cambio." };
  const despues = [fecha, banco, referencia].join(" · ");
  let aviso: string | undefined;
  // Un pedido que ya está acreditado en Shopify solo completa sus datos aquí.
  if (!cerradoPorFinanzas(etiquetasDe((o.fila.etiquetas as string | null) ?? null), (o.fila.estado_pago as string | null) ?? null)) {
    const r = await pasoPedidoAtc(o.id, "acreditar", { nota: `${banco} · ref. ${referencia} · ${fecha}` });
    if ("error" in r) return { error: r.error };
    aviso = r.aviso;
  }
  const { error } = await supabase.from("ven_ordenes").update({ acreditado_en: fecha, acreditado_banco: banco, acreditado_referencia: referencia, acreditado_por: nombreDe(usuario) }).eq("id", o.id);
  if (error) return { error: "Quedó acreditado en Shopify, pero no se guardaron la fecha, el banco y la referencia. Vuelve a guardarlos." };
  await anotarCambio(supabase, { id: usuario.id, nombre: nombreDe(usuario) }, o.id, "acreditado", antes, despues, motivo);
  revalidatePath("/tienda-reporteria", "layout");
  return { ok: true, ...(aviso ? { aviso } : {}) };
}

/** Una observación del pedido o de su depósito, con quién la tiene que resolver. */
export async function crearObservacionRep(ordenId: string, sobre: unknown, responsable: unknown, texto: unknown): Promise<{ error?: string }> {
  const usuario = await getUsuarioActual();
  const p = usuario ? permisosRep(usuario) : null;
  if (!usuario || !p || !(p.editar || p.acreditar)) return { error: SIN_PERMISO };
  if (!p.editar && sobre !== "deposito") return { error: SIN_PERMISO };
  if (!esResponsable(responsable)) return { error: "Elige el responsable." };
  const t = limpio(texto, 1000);
  if (t.length < 3) return { error: "Escribe la observación." };
  const supabase = createServiceClient();
  const o = await pedidoDe(supabase, usuario, ordenId);
  if (!o) return { error: NO_ESTA };
  const { error } = await supabase
    .from("rep_observaciones")
    .insert({ orden_id: o.id, sobre: sobre === "deposito" ? "deposito" : "pedido", responsable, texto: t, creado_por: usuario.id, creado_por_nombre: nombreDe(usuario) });
  if (error) return { error: /rep_observaciones/.test(error.message) ? SIN_MIGRACION : "No se pudo guardar la observación." };
  revalidatePath("/tienda-reporteria", "layout");
  return {};
}

export async function resolverObservacionRep(id: string): Promise<{ error?: string }> {
  const usuario = await getUsuarioActual();
  const p = usuario ? permisosRep(usuario) : null;
  if (!usuario || !p || !(p.editar || p.acreditar)) return { error: SIN_PERMISO };
  if (!UUID.test(String(id))) return { error: "Observación no válida." };
  const supabase = createServiceClient();
  const { data: x } = await supabase.from("rep_observaciones").select("id, orden_id, sobre").eq("id", id).maybeSingle();
  if (!x || !(await pedidoDe(supabase, usuario, x.orden_id))) return { error: "No se encontró la observación." };
  if (!p.editar && x.sobre !== "deposito") return { error: SIN_PERMISO };
  const { error } = await supabase.from("rep_observaciones").update({ resuelta_en: new Date().toISOString(), resuelta_por_nombre: nombreDe(usuario) }).eq("id", id).is("resuelta_en", null);
  if (error) return { error: "No se pudo resolver." };
  revalidatePath("/tienda-reporteria", "layout");
  return {};
}

/** Los módulos desde los que cada área contesta lo que le pregunta la Reportería. */
const CONTESTAN: Record<string, string[]> = {
  atc: ["tienda-pedidos", "tienda-confirmacion"],
  despacho: ["despacho", "despacho-ciudad"],
  seguimiento: [MODULO_REPORTERIA],
  conciliacion: [MODULO_ACREDITAR],
};

export async function responderObservacionRep(id: string, respuesta: unknown): Promise<{ error?: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario) return { error: "No hay sesión activa." };
  const t = limpio(respuesta, 1000);
  if (t.length < 2) return { error: "Escribe la respuesta." };
  if (!UUID.test(String(id))) return { error: "Observación no válida." };
  const supabase = createServiceClient();
  const { data: x } = await supabase.from("rep_observaciones").select("id, orden_id, responsable, resuelta_en").eq("id", id).maybeSingle();
  if (!x || !escribe(usuario, CONTESTAN[x.responsable as string] ?? []) || !(await pedidoDe(supabase, usuario, x.orden_id))) return { error: "No se encontró la observación." };
  if (x.resuelta_en) return { error: "Ya se resolvió." };
  const { error } = await supabase.from("rep_observaciones").update({ respuesta: t, respondida_por_nombre: nombreDe(usuario), respondida_en: new Date().toISOString() }).eq("id", id);
  if (error) return { error: "No se pudo guardar la respuesta." };
  for (const r of ["/tienda-reporteria", "/tienda-pedidos", "/despacho"]) revalidatePath(r, "layout");
  return {};
}

/** «Pagado anticipado»: lo marca el asesor en Pedidos de tienda, con el comprobante ya subido. */
export async function marcarPagoAnticipado(ordenId: string, poner: boolean): Promise<{ error?: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !escribe(usuario, CONTESTAN.atc)) return { error: "Lo marca el asesor que edita Pedidos de tienda." };
  const supabase = createServiceClient();
  const o = await pedidoDe(supabase, usuario, ordenId, "pago_anticipado_en, acreditado_en, estado_entrega");
  if (!o) return { error: "Solo en pedidos de Nuvo, Oferfy y Kenku desde el 1 de diciembre de 2026." };
  if (o.fila.cierre_mes || o.fila.acreditado_en) return { error: "El pago ya está acreditado." };
  if (poner === true) {
    if (o.fila.estado_entrega === "cancelada") return { error: "El pedido está anulado." };
    const c = await comprobantesPedido(o.id);
    if ("error" in c) return { error: c.error };
    if (!c.archivos.length) return { error: "Sube primero el comprobante." };
  }
  if (!!o.fila.pago_anticipado_en === (poner === true)) return {};
  const { error } = await supabase
    .from("ven_ordenes")
    .update(poner === true ? { pago_anticipado_en: new Date().toISOString(), pago_anticipado_por: nombreDe(usuario) } : { pago_anticipado_en: null, pago_anticipado_por: null })
    .eq("id", o.id);
  if (error) return { error: "No se pudo guardar." };
  await anotarCambio(supabase, { id: usuario.id, nombre: nombreDe(usuario) }, o.id, "pago_anticipado", poner !== true, poner === true, null);
  revalidatePath("/tienda-reporteria", "layout");
  return {};
}

/** Si el pedido está marcado como pagado por anticipado, y por quién (para la ficha de Pedidos de tienda). `null` = no aplica a ese pedido. */
export async function pagoAnticipadoDe(ordenId: string): Promise<{ por: string | null; puede: boolean } | null> {
  const usuario = await getUsuarioActual();
  if (!usuario || !CONTESTAN.atc.some((m) => usuario.modulos.includes(m))) return null;
  const o = await pedidoDe(createServiceClient(), usuario, ordenId, "pago_anticipado_en, pago_anticipado_por, acreditado_en");
  if (!o) return null;
  return { por: o.fila.pago_anticipado_en ? String(o.fila.pago_anticipado_por ?? "—") : null, puede: escribe(usuario, CONTESTAN.atc) && !o.fila.acreditado_en && !o.fila.cierre_mes };
}

async function tiendaPropia(supabase: SupabaseClient, usuario: UsuarioActual, unidadId: unknown): Promise<{ id: string; nombre: string } | null> {
  if (typeof unidadId !== "string" || !UUID.test(unidadId) || !puedeVerPais(usuario.paisesPermitidos, "PA")) return null;
  if (!puedeVerUnidad(await cargarTiendasPermitidas(), unidadId)) return null;
  const { data } = await supabase.from("fin_unidades").select("id, nombre").eq("id", unidadId).eq("clase", "tienda").maybeSingle();
  return data ? (tiendasDeReporteria([{ id: data.id as string, nombre: data.nombre as string }])[0] ?? null) : null;
}

/** «Cerrar mes»: pone CIERRE MES-AAAA a los pedidos con el ciclo cerrado, también a los que quedaron de meses anteriores. Los demás esperan al próximo. */
export async function cerrarMesRep(unidadId: string, mes: string): Promise<{ error: string } | { ok: true; cerrados: number }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !permisosRep(usuario).editar) return { error: SIN_PERMISO };
  const hoy = diaEnPanama();
  if (!mesesDeReporteria(hoy).includes(String(mes)) || esMesImportado(mes)) return { error: "Ese mes no se cierra aquí." };
  const supabase = createServiceClient();
  const tienda = await tiendaPropia(supabase, usuario, unidadId);
  if (!tienda) return { error: "No se encontró la tienda." };
  const marca = marcaDeCierre(mes);
  const listos: { id: string; numero: string }[] = [];
  for (const m of mesesHasta(mes)) {
    const r = await cargarMes(supabase, tienda, m, hoy);
    if (r.faltaMigracion) return { error: SIN_MIGRACION };
    if (r.incompleto) return { error: "No se pudo leer todo lo de los pedidos. No se cerró ninguno: vuelve a intentarlo." };
    // Con una observación abierta el pedido todavía se está revisando.
    listos.push(...r.pedidos.filter((p) => p.ciclo.grupo === "cerrado" && !p.cierreMes && !p.observacionesAbiertas).map((p) => ({ id: p.id, numero: p.numero })));
  }
  const quien = nombreDe(usuario);
  let cerrados = 0;
  for (let i = 0; i < listos.length; i += 100) {
    const ids = listos.slice(i, i + 100).map((x) => x.id);
    const { data, error } = await supabase
      .from("ven_ordenes")
      .update({ cierre_mes: marca, cierre_en: new Date().toISOString(), cierre_por: quien, congelada: true, congelada_motivo: marca })
      .in("id", ids)
      .is("cierre_mes", null)
      .select("id");
    if (error) return { error: `Se cerraron ${cerrados} pedidos y el resto no se pudo guardar. Vuelve a pulsar «Cerrar mes».` };
    cerrados += data?.length ?? 0;
    if (data?.length)
      await supabase.from("ven_orden_ediciones").insert(data.map((x) => ({ orden_id: x.id, campo: "cierre_mes", antes: null, despues: marca, motivo: null, usuario_id: usuario.id, usuario_nombre: quien })));
  }
  await registrarAuditoria({ accion: "reporteria_cerrar_mes", entidad: "rep_pedidos", detalle: `${marca} · ${tienda.nombre}: ${cerrados} pedidos` });
  revalidatePath("/tienda-reporteria", "layout");
  return { ok: true, cerrados };
}

/** Un lote de la prefactura de Servientrega leída en el navegador. La misma fila no entra dos veces. */
export async function guardarPrefacturaRep(cargaId: string | null, archivo: unknown, filas: unknown[]): Promise<{ error: string } | { cargaId: string; nuevas: number }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !permisosRep(usuario).editar) return { error: SIN_PERMISO };
  // El archivo trae las tres tiendas: lo sube quien las ve todas.
  if ((await cargarTiendasPermitidas()) !== null) return { error: "Lo sube quien ve todas las tiendas." };
  if (!Array.isArray(filas) || !filas.length || filas.length > 1000 || (cargaId !== null && !UUID.test(cargaId))) return { error: "Archivo no válido." };
  const buenas = filas.map(validarFilaPrefactura).filter((f) => f !== null);
  if (!buenas.length) return { error: "El archivo no trae filas válidas." };
  const supabase = createServiceClient();
  let id = cargaId;
  if (!id) {
    const { data, error } = await supabase.from("rep_cargas").insert({ tipo: "prefactura", archivo: limpio(archivo, 200) || "Prefactura", subido_por: usuario.id, subido_por_nombre: nombreDe(usuario) }).select("id").single();
    if (error) return { error: SIN_MIGRACION };
    id = data.id as string;
  }
  const { data: carga } = await supabase.from("rep_cargas").select("filas, nuevas, total").eq("id", id).eq("tipo", "prefactura").maybeSingle();
  if (!carga) return { error: "No se encontró la carga." };
  const { data, error } = await supabase
    .from("rep_prefactura")
    .upsert(
      buenas.map((f) => ({ carga_id: id, guia: f.guia, numero_pedido: f.numeroPedido, fecha: f.fecha, concepto: f.concepto, valor: f.valor, huella: f.huella })),
      { onConflict: "huella", ignoreDuplicates: true },
    )
    .select("id");
  if (error) return { error: "No se pudo guardar la prefactura." };
  const nuevas = data?.length ?? 0;
  await supabase
    .from("rep_cargas")
    .update({ filas: Number(carga.filas) + buenas.length, nuevas: Number(carga.nuevas) + nuevas, total: Math.round((Number(carga.total) + buenas.reduce((a, f) => a + f.valor, 0)) * 100) / 100 })
    .eq("id", id);
  revalidatePath("/tienda-reporteria", "layout");
  return { cargaId: id, nuevas };
}

/** El informe de pagos de Servientrega: los mismos cobros que usa la Conciliación bancaria. */
export async function guardarPagosServientregaRep(archivo: unknown, cobros: unknown[]): Promise<{ error: string } | { guardados: number }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !permisosRep(usuario).editar) return { error: SIN_PERMISO };
  if ((await cargarTiendasPermitidas()) !== null) return { error: "Lo sube quien ve todas las tiendas." };
  if (!Array.isArray(cobros) || !cobros.length || cobros.length > 1000) return { error: "Archivo no válido." };
  const buenos = cobros.map(validarCobro).filter((c) => c !== null && c.fuente === "servientrega") as NonNullable<ReturnType<typeof validarCobro>>[];
  if (!buenos.length) return { error: "El archivo no trae pagos de Servientrega." };
  const supabase = createServiceClient();
  try {
    const guardados = await guardarCobros(supabase, buenos);
    await supabase.from("rep_cargas").insert({
      tipo: "pagos",
      archivo: limpio(archivo, 200) || "Informe de pagos",
      filas: buenos.length,
      nuevas: guardados,
      total: Math.round(buenos.reduce((a, c) => a + c.monto_bruto, 0) * 100) / 100,
      subido_por: usuario.id,
      subido_por_nombre: nombreDe(usuario),
    });
    revalidatePath("/tienda-reporteria", "layout");
    return { guardados };
  } catch {
    return { error: "No se pudo guardar el informe." };
  }
}
