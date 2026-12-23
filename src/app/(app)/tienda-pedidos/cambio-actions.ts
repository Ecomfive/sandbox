"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { getUsuarioActual, type UsuarioActual } from "@/lib/auth";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { GRUPO_ABIERTOS, nombreSolicitud, textoSolicitud, tiendasDePostventa } from "@/lib/postventa/reglas";
import { registrarCaso, selloCaso, type Autor } from "@/lib/postventa/servidor";
import { comentarEnMonday, crearCasoEnMonday, despues } from "@/lib/monday/postventa-escribir";
import { createServiceClient } from "@/lib/supabase/server";
import { cobroCambio, esDelCliente, esMotivo, esTipoCambio, lineaCronologiaCambio, numeroCambio, siguienteCambio, textoMotivo, TEXTO_RETIRO, type RetiroEstado } from "@/lib/tienda/cambios-producto";
import { bodegaDeTienda, datosGenerarCambio, type DatosGenerarCambio } from "@/lib/tienda/cambios-producto-datos";
import { nombreComparable } from "@/lib/tienda/ordenes-finanzas";
import { listasDelEspacio } from "@/lib/espacios/listas-servidor";

// Generar cambio de producto (2 dic 2026, pedido de Beatriz; prototipo aprobado, migración 0384). La asesora crea el pedido de cambio #1987-C1 desde la
// ficha; despacho lo imprime, marca la salida y recibe el retiro. El pedido de Shopify no se toca. Cada paso queda en la cronología del pedido.

type Supabase = ReturnType<typeof createServiceClient>;
type Resultado = { ok: true; texto: string } | { error: string };

const MODULOS_ASESORA = ["tienda-pedidos", "tienda-confirmacion"];
// «despacho-cambios» no basta: desde el 10 dic 2026 lo tienen los asesores para pedir cambios y reembolsos, y marcar la salida mueve inventario.
const MODULOS_DESPACHO = ["despacho-ciudad", "tienda-logistica"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIN_PERMISO = "No tienes permiso para gestionar cambios de este pedido.";
const NO_ENCONTRADO = "No se encontró el pedido.";
const puedeEscribir = (u: UsuarioActual, modulos: string[]) => modulos.some((m) => u.modulos.includes(m) && !u.modulosSoloLectura.includes(m));
const autorDe = (u: UsuarioActual): Autor => ({ id: u.id, nombre: u.nombre ?? u.email });
const limpio = (e: { message: string }) => e.message.replace(/^.*?exception:\s*/i, "");
const revalidar = () => {
  revalidatePath("/tienda-pedidos");
  revalidatePath("/despacho-ciudad/cambios");
};

interface Orden {
  id: string;
  numero: string;
  unidad_id: string;
  etiquetas: string | null;
  estado_entrega: string | null;
  fase: string | null;
  entregada_en: string | null;
  shopify_entregado_en: string | null;
  unidad: { nombre: string; pais_id: string; clase: string };
  paisCodigo: string | null;
}

/** El pedido, si la persona tiene alguno de esos módulos con escritura y puede ver su tienda y su país. */
async function ordenConPermiso(ordenId: string, modulos: string[]): Promise<{ supabase: Supabase; usuario: UsuarioActual; orden: Orden } | { error: string }> {
  const usuario = await getUsuarioActual();
  if (!usuario || !puedeEscribir(usuario, modulos)) return { error: SIN_PERMISO };
  if (!UUID.test(String(ordenId ?? ""))) return { error: "Pedido no válido." };
  const supabase = createServiceClient();
  const { data: o } = await supabase
    .from("ven_ordenes")
    .select("id, numero, unidad_id, etiquetas, estado_entrega, fase, entregada_en, shopify_entregado_en, fin_unidades(nombre, pais_id, clase)")
    .eq("id", ordenId)
    .maybeSingle();
  const unidad = (o ? (Array.isArray(o.fin_unidades) ? o.fin_unidades[0] : o.fin_unidades) : null) as Orden["unidad"] | null;
  if (!o || !unidad || unidad.clase !== "tienda") return { error: NO_ENCONTRADO };
  if (!puedeVerUnidad(await cargarTiendasPermitidas(), (o.unidad_id as string | null) ?? null)) return { error: NO_ENCONTRADO };
  const { data: pais } = await supabase.from("paises").select("codigo").eq("id", unidad.pais_id).maybeSingle();
  const paisCodigo = (pais?.codigo as string | undefined) ?? null;
  if (usuario.paisesPermitidos !== null && !puedeVerPais(usuario.paisesPermitidos, paisCodigo)) return { error: NO_ENCONTRADO };
  return { supabase, usuario, orden: { ...(o as unknown as Omit<Orden, "unidad" | "paisCodigo">), unidad, paisCodigo } };
}

async function nota(supabase: Supabase, ordenId: string, texto: string, autor: string) {
  await supabase.from("ven_orden_notas").insert({ orden_id: ordenId, texto: texto.slice(0, 2000), autor });
}

/** Lo que necesita el formulario al abrirse: líneas, opciones con stock, zona, plazo y el número que tendrá. */
export async function datosParaCambio(ordenId: string): Promise<DatosGenerarCambio | { error: string }> {
  const r = await ordenConPermiso(ordenId, MODULOS_ASESORA);
  if ("error" in r) return r;
  return datosGenerarCambio(r.supabase, { ...r.orden, unidadNombre: r.orden.unidad.nombre });
}

export interface NuevoCambio {
  ordenId: string;
  linea: number;
  tipo: string;
  varianteId: string;
  cantidad: number;
  motivo: string;
  abierto: boolean;
  retira: boolean;
  nota: string;
}

/** La etiqueta de la tienda en Cambios y reembolsos (KENKU, OFERFY, NUVO…) a partir de su unidad («OFERFY PAN»). */
const tiendaPostventa = async (unidad: string) => tiendasDePostventa(await listasDelEspacio()).find((t) => nombreComparable(unidad).startsWith(t.nombre))?.nombre ?? nombreComparable(unidad).split(" ")[0];

/**
 * Crea el pedido de cambio: valida contra lo que dice el servidor (línea, opción del mismo precio con stock, un cambio por pedido), reserva el producto
 * nuevo en la bodega, crea la solicitud en Cambios y reembolsos (para programarla en Envíos Delivery) y deja la línea en la cronología.
 */
export async function crearCambio(d: NuevoCambio): Promise<Resultado & { cambioId?: string }> {
  const r = await ordenConPermiso(d?.ordenId, MODULOS_ASESORA);
  if ("error" in r) return r;
  const { supabase, usuario, orden } = r;
  if (orden.paisCodigo !== "PA") return { error: "Por ahora los cambios se generan solo en las tiendas de Panamá (los montos son los de su tabla)." };
  if (!esTipoCambio(d.tipo)) return { error: "Elige qué tipo de cambio es." };
  if (!esMotivo(d.motivo)) return { error: "Elige el motivo del cambio." };
  const motivo = d.motivo;
  const notaTexto = String(d.nota ?? "").replace(/\s+/g, " ").trim().slice(0, 500) || null;
  const datos = await datosGenerarCambio(supabase, { ...orden, unidadNombre: orden.unidad.nombre });
  if (datos.error) return { error: datos.error };
  const linea = datos.lineas.find((l) => l.linea === Number(d.linea));
  if (!linea) return { error: "Elige el producto del pedido que se cambia." };
  if (linea.motivo) return { error: linea.motivo };
  const opcion = linea.opciones[d.tipo].find((o) => o.varianteId === d.varianteId);
  if (!opcion) return { error: d.tipo === "otro" ? "Elige un producto del mismo precio." : "Elige por cuál se cambia." };
  const cantidad = Math.round(Number(d.cantidad));
  if (!Number.isFinite(cantidad) || cantidad < 1 || cantidad > linea.cantidad) return { error: `La cantidad va de 1 a ${linea.cantidad}.` };
  if (opcion.disponible !== null && opcion.disponible < cantidad) return { error: `No hay stock de ${opcion.nombre}: elige otro del mismo precio.` };
  const { data: existentes } = await supabase.from("ven_cambios").select("secuencia, estado").eq("orden_id", orden.id);
  const sig = siguienteCambio((existentes ?? []) as { secuencia: number; estado: string }[], motivo);
  if ("error" in sig) return sig;
  const cobro = cobroCambio({ motivo, zona: datos.zona, abierto: !!d.abierto });
  if ("error" in cobro) return cobro;
  const numero = numeroCambio(orden.numero, sig.secuencia);
  const bodega = await bodegaDeTienda(supabase, orden.unidad_id);
  const autor = autorDe(usuario);

  const { data: creado, error } = await supabase
    .from("ven_cambios")
    .insert({
      orden_id: orden.id,
      unidad_id: orden.unidad_id,
      secuencia: sig.secuencia,
      numero,
      tipo: d.tipo,
      motivo,
      linea: linea.linea,
      original_producto: linea.producto.slice(0, 300),
      original_sku_maestro_id: linea.skuMaestroId,
      original_cantidad: cantidad,
      nuevo_producto: opcion.nombre.slice(0, 300),
      nuevo_variante_id: opcion.varianteId,
      nuevo_sku_maestro_id: opcion.skuMaestroId,
      nuevo_cantidad: cantidad,
      precio: opcion.precio,
      retira: !!d.retira,
      abierto: !!d.abierto,
      zona: datos.zona,
      cobro_envio: cobro.envio,
      cobro_abierto: cobro.abierto,
      fuera_de_plazo: datos.plazo.fuera,
      nota: notaTexto,
      bodega_id: bodega?.id ?? null,
      creado_por: usuario.id,
      creado_por_nombre: autor.nombre,
    })
    .select("id")
    .single();
  if (error || !creado) {
    if (error && /relation|does not exist|schema cache/i.test(error.message)) return { error: "Falta correr en Supabase la migración 0384 (cambios de producto)." };
    if (error && /duplicate|unique/i.test(error.message)) return { error: "Alguien acaba de crear un cambio en este pedido: recarga la ficha." };
    return { error: "No se pudo crear el cambio." };
  }
  const cambioId = String(creado.id);

  // Reserva del producto nuevo: si falla (sin stock en la bodega), el cambio no se crea.
  let avisoStock: string | null = null;
  if (bodega && opcion.skuMaestroId) {
    const { data: sku } = await supabase.from("skus_maestros").select("codigo").eq("id", opcion.skuMaestroId).maybeSingle();
    if (sku?.codigo) {
      const { error: e } = await supabase.rpc("wms_aplicar_venta", { p_codigo: sku.codigo, p_cantidad: cantidad, p_bodega: bodega.id, p_fase: "reserva", p_origen: "pedido", p_referencia: `Cambio ${numero}`, p_usuario: usuario.id });
      if (e) {
        await supabase.from("ven_cambios").delete().eq("id", cambioId);
        return { error: `No se pudo reservar ${opcion.nombre} en ${bodega.nombre}: ${limpio(e)}` };
      }
      await supabase.from("ven_cambios").update({ stock_reservado: true }).eq("id", cambioId);
    }
  } else {
    avisoStock = bodega ? "El producto nuevo no está vinculado a un producto nuestro: no se reservó inventario." : "La tienda no tiene bodega: no se reservó inventario.";
  }

  // La solicitud en Cambios y reembolsos, con el número del cambio: desde ahí despacho la programa en Envíos Delivery y pasa a Hecho al entregarse.
  const tienda = await tiendaPostventa(orden.unidad.nombre);
  const enviar = [{ cantidad, producto: opcion.nombre }];
  const retirar = d.retira ? [{ cantidad, producto: linea.producto }] : [];
  const delCliente = esDelCliente(motivo);
  const detalle = [notaTexto, d.abierto ? "Producto abierto o usado" : null, datos.plazo.fuera ? "Fuera de los 10 días" : null].filter(Boolean).join(". ") || null;
  const datosSolicitud = { tienda, numero: numero.replace(/^#/, ""), tipos: ["cambio" as const], retirar, enviar, reembolso: null, reembolsoComo: null, motivo: textoMotivo(motivo), detalle, costoEnvio: cobro.total || null, enviaPaga: (delCliente || cobro.total ? "cliente" : "empresa") as "cliente" | "empresa" };
  const itemId = `S${crypto.randomUUID().replace(/-/g, "")}`;
  const ahora = new Date().toISOString();
  const texto = (l: { cantidad: number; producto: string }[]) => (l.length ? l.map((x) => `${x.cantidad} × ${x.producto}`).join(", ").slice(0, 1000) : null);
  const fila = {
    item_id: itemId,
    tablero_id: "sistema",
    origen: "sistema",
    nombre: nombreSolicitud(datosSolicitud),
    tienda_texto: tienda,
    numero_pedido: numero,
    orden_id: orden.id,
    unidad_id: orden.unidad_id,
    tipos: ["cambio"],
    estado: "En Proceso",
    grupo: GRUPO_ABIERTOS,
    retirar: texto(retirar),
    enviar: texto(enviar),
    costo_envio: cobro.total ? `$${cobro.total.toFixed(2)} · lo paga el cliente` : "Lo cubre la tienda",
    valor_envio: cobro.total || null,
    envio_paga: cobro.total ? "cliente" : "empresa",
    motivo: textoMotivo(motivo),
    observacion: detalle,
    solicitud: textoSolicitud(datosSolicitud),
    causa: delCliente ? "Cliente" : "Tienda",
    notas: 0,
    creado_por: usuario.id,
    creado_monday: ahora,
    actualizado_monday: ahora,
    editado_en: ahora,
    editado_por: usuario.id,
    leido_en: ahora,
  };
  let avisoSolicitud: string | null = null;
  let { error: ep } = await supabase.from("mon_postventa").insert(fila);
  if (ep && /causa/.test(ep.message)) {
    const { causa: _sinCausa, ...sinCausa } = fila;
    void _sinCausa;
    ({ error: ep } = await supabase.from("mon_postventa").insert(sinCausa));
  }
  if (ep) avisoSolicitud = "No se pudo crear la solicitud en Cambios y reembolsos: créala a mano para programar el reparto.";
  else {
    await registrarCaso(supabase, itemId, autor, `Creada desde la ficha del pedido ${orden.numero} (Generar cambio ${numero})`);
    await supabase.from("ven_cambios").update({ postventa_item_id: itemId }).eq("id", cambioId);
    despues(() => crearCasoEnMonday(supabase, itemId));
  }

  const linea0 = lineaCronologiaCambio({ numero, tipo: d.tipo, original: `${cantidad} × ${linea.producto}`, nuevo: `${cantidad} × ${opcion.nombre}`, motivo, abierto: !!d.abierto, retira: !!d.retira, cobro: cobro.total });
  await nota(supabase, orden.id, `${linea0}${datos.plazo.fuera ? " · fuera de los 10 días" : ""}${notaTexto ? ` · Nota: ${notaTexto}` : ""}`, autor.nombre);
  await registrarAuditoria({ accion: "atc_cambio_producto", entidad: "ven_ordenes", entidadId: orden.id, detalle: `${orden.unidad.nombre} ${linea0}`.slice(0, 500) });
  revalidar();
  const avisos = [avisoStock, avisoSolicitud].filter(Boolean).join(" ");
  return { ok: true, texto: `Se creó el pedido de cambio ${numero}.${avisos ? ` ${avisos}` : ""}`, cambioId };
}

interface FilaCambio {
  id: string;
  orden_id: string;
  unidad_id: string;
  numero: string;
  estado: string;
  retira: boolean;
  retiro_estado: string | null;
  original_producto: string;
  original_sku_maestro_id: string | null;
  original_cantidad: number;
  nuevo_producto: string;
  nuevo_sku_maestro_id: string | null;
  nuevo_cantidad: number;
  bodega_id: string | null;
  stock_reservado: boolean;
  stock_descontado: boolean;
  postventa_item_id: string | null;
}

async function cambioConPermiso(cambioId: string, modulos: string[]): Promise<{ supabase: Supabase; usuario: UsuarioActual; orden: Orden; cambio: FilaCambio } | { error: string }> {
  if (!UUID.test(String(cambioId ?? ""))) return { error: "Cambio no válido." };
  const supabase = createServiceClient();
  const { data } = await supabase
    .from("ven_cambios")
    .select("id, orden_id, unidad_id, numero, estado, retira, retiro_estado, original_producto, original_sku_maestro_id, original_cantidad, nuevo_producto, nuevo_sku_maestro_id, nuevo_cantidad, bodega_id, stock_reservado, stock_descontado, postventa_item_id")
    .eq("id", cambioId)
    .maybeSingle();
  if (!data) return { error: "Ese cambio ya no existe." };
  const r = await ordenConPermiso(String(data.orden_id), modulos);
  if ("error" in r) return r;
  return { ...r, cambio: data as unknown as FilaCambio };
}

async function codigoDe(supabase: Supabase, skuId: string | null): Promise<string | null> {
  if (!skuId) return null;
  const { data } = await supabase.from("skus_maestros").select("codigo").eq("id", skuId).maybeSingle();
  return (data?.codigo as string | undefined) ?? null;
}

/** Despacho: el cambio salió (con el reparto o con guía de Servientrega). Descuenta de la bodega el producto reservado. */
export async function marcarCambioDespachado(cambioId: string, guiaCruda: unknown): Promise<Resultado> {
  const r = await cambioConPermiso(cambioId, MODULOS_DESPACHO);
  if ("error" in r) return r;
  const { supabase, usuario, cambio } = r;
  if (cambio.estado !== "por_despachar") return { error: cambio.estado === "cancelado" ? "El cambio está cancelado." : "Ese cambio ya salió." };
  const guia = String(guiaCruda ?? "").replace(/\s+/g, "").slice(0, 30) || null;
  if (guia && !/^[0-9A-Za-z-]{4,30}$/.test(guia)) return { error: "La guía no parece válida." };
  let aviso = "";
  let descontado = false;
  if (cambio.stock_reservado && !cambio.stock_descontado && cambio.bodega_id) {
    const codigo = await codigoDe(supabase, cambio.nuevo_sku_maestro_id);
    if (codigo) {
      const { error } = await supabase.rpc("wms_aplicar_venta", { p_codigo: codigo, p_cantidad: Math.round(Number(cambio.nuevo_cantidad)), p_bodega: cambio.bodega_id, p_fase: "despacho", p_origen: "pedido", p_referencia: `Cambio ${cambio.numero}`, p_usuario: usuario.id });
      if (error) return { error: `No se pudo descontar del inventario: ${limpio(error)}` };
      descontado = true;
    }
  } else if (!cambio.stock_reservado) aviso = " (sin inventario: no se había reservado)";
  const { error } = await supabase
    .from("ven_cambios")
    .update({ estado: "despachado", guia, despachado_en: new Date().toISOString(), despachado_por: usuario.id, ...(descontado ? { stock_descontado: true } : {}) })
    .eq("id", cambio.id)
    .eq("estado", "por_despachar");
  if (error) return { error: "No se pudo guardar." };
  const linea = `Cambio ${cambio.numero}: salió${guia ? ` con la guía ${guia}` : " a reparto"} · ${cambio.nuevo_cantidad} × ${cambio.nuevo_producto}${descontado ? " descontado de la bodega" : aviso}`;
  await nota(supabase, cambio.orden_id, linea, autorDe(usuario).nombre);
  await registrarAuditoria({ accion: "cambio_producto_salida", entidad: "ven_cambios", entidadId: cambio.id, detalle: linea.slice(0, 500) });
  revalidar();
  return { ok: true, texto: `${cambio.numero} marcado en ruta${descontado ? "; se descontó del inventario" : aviso}.` };
}

/** Despacho: llegó (o no) el producto original. Bueno vuelve al inventario; dañado entra y queda en Defectuosos; «no vino» se queda en el pedido. */
export async function recibirRetiroCambio(cambioId: string, estadoCrudo: unknown): Promise<Resultado> {
  const r = await cambioConPermiso(cambioId, MODULOS_DESPACHO);
  if ("error" in r) return r;
  const { supabase, usuario, cambio } = r;
  const estado = String(estadoCrudo) as RetiroEstado;
  if (!(estado in TEXTO_RETIRO)) return { error: "Elige cómo volvió el producto." };
  if (cambio.estado === "cancelado") return { error: "El cambio está cancelado." };
  if (!cambio.retira) return { error: "En este cambio no se retira nada." };
  if (cambio.retiro_estado) return { error: "El retiro ya se registró." };
  const cantidad = Math.round(Number(cambio.original_cantidad));
  let aviso = "";
  if (estado !== "no_vino") {
    const bodega = cambio.bodega_id;
    if (!bodega || !cambio.original_sku_maestro_id) aviso = " No se movió el inventario: el producto no está vinculado o la tienda no tiene bodega.";
    else {
      const { error } = await supabase.rpc("wms_registrar_movimiento", { p_sku: cambio.original_sku_maestro_id, p_bodega: bodega, p_tipo: "entrada", p_cantidad: cantidad, p_origen: "devolucion", p_referencia: `Retiro ${cambio.numero}`, p_motivo: estado === "bueno" ? "Retiro de cambio en buen estado" : "Retiro de cambio dañado", p_usuario: usuario.id });
      if (error) return { error: `No se pudo ingresar al inventario: ${limpio(error)}` };
      if (estado === "danado") {
        const { error: e2 } = await supabase.rpc("wms_marcar_danado", { p_sku: cambio.original_sku_maestro_id, p_bodega: bodega, p_accion: "marcar", p_cantidad: cantidad, p_motivo: `Retiro del cambio ${cambio.numero}`, p_usuario: usuario.id });
        if (e2) aviso = ` Entró al inventario, pero no se pudo pasar a Defectuosos: ${limpio(e2)}. Hazlo desde Inventario.`;
      }
    }
  }
  const { error } = await supabase.from("ven_cambios").update({ retiro_estado: estado, retiro_en: new Date().toISOString(), retiro_por: usuario.id }).eq("id", cambio.id).is("retiro_estado", null);
  if (error) return { error: "No se pudo guardar." };
  const linea = `Cambio ${cambio.numero}: el original (${cantidad} × ${cambio.original_producto}) ${TEXTO_RETIRO[estado]}`;
  await nota(supabase, cambio.orden_id, linea, autorDe(usuario).nombre);
  await registrarAuditoria({ accion: "cambio_producto_retiro", entidad: "ven_cambios", entidadId: cambio.id, detalle: linea.slice(0, 500) });
  revalidar();
  return { ok: true, texto: `Retiro registrado: ${TEXTO_RETIRO[estado]}.${aviso}` };
}

/** Cancela un cambio que todavía no salió: libera la reserva y archiva su solicitud (si no está programada en Envíos Delivery). */
export async function cancelarCambio(cambioId: string, motivoCrudo: unknown): Promise<Resultado> {
  const r = await cambioConPermiso(cambioId, [...MODULOS_ASESORA, ...MODULOS_DESPACHO]);
  if ("error" in r) return r;
  const { supabase, usuario, cambio } = r;
  const motivo = String(motivoCrudo ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (motivo.length < 5) return { error: "Escribe por qué se cancela." };
  if (cambio.estado !== "por_despachar") return { error: cambio.estado === "cancelado" ? "Ya está cancelado." : "Ya salió: no se puede cancelar." };
  const autor = autorDe(usuario);
  if (cambio.postventa_item_id) {
    const { data: caso } = await supabase.from("mon_postventa").select("despacho_item_id").eq("item_id", cambio.postventa_item_id).maybeSingle();
    if (caso?.despacho_item_id) {
      const { data: rep } = await supabase.from("mon_despachos").select("archivado_en").eq("item_id", caso.despacho_item_id as string).maybeSingle();
      if (rep && !rep.archivado_en) return { error: "Ya está programado en Envíos Delivery: archiva primero esa fila del reparto." };
    }
  }
  if (cambio.stock_reservado && !cambio.stock_descontado && cambio.bodega_id) {
    const codigo = await codigoDe(supabase, cambio.nuevo_sku_maestro_id);
    if (codigo) {
      const { error } = await supabase.rpc("wms_aplicar_venta", { p_codigo: codigo, p_cantidad: Math.round(Number(cambio.nuevo_cantidad)), p_bodega: cambio.bodega_id, p_fase: "liberacion", p_origen: "pedido", p_referencia: `Cambio ${cambio.numero} cancelado`, p_usuario: usuario.id });
      if (error) return { error: `No se pudo liberar la reserva: ${limpio(error)}` };
    }
  }
  const { error } = await supabase
    .from("ven_cambios")
    .update({ estado: "cancelado", cancelado_en: new Date().toISOString(), cancelado_por: usuario.id, cancelado_motivo: motivo, stock_reservado: false })
    .eq("id", cambio.id)
    .eq("estado", "por_despachar");
  if (error) return { error: "No se pudo cancelar." };
  if (cambio.postventa_item_id) {
    await supabase.from("mon_postventa").update({ archivado_en: new Date().toISOString(), archivado_por: usuario.id, ...selloCaso(autor) }).eq("item_id", cambio.postventa_item_id).is("archivado_en", null);
    await registrarCaso(supabase, cambio.postventa_item_id, autor, `Archivada: se canceló el cambio ${cambio.numero} (${motivo})`);
    const item = cambio.postventa_item_id;
    // En Monday no se borra: queda dicho que se canceló (una que todavía no salió, ya no sale por estar archivada).
    despues(() => comentarEnMonday(supabase, item, `${autor.nombre} canceló el cambio ${cambio.numero} en el sistema: ${motivo}`));
  }
  const linea = `Cambio ${cambio.numero} cancelado: ${motivo}`;
  await nota(supabase, cambio.orden_id, linea, autor.nombre);
  await registrarAuditoria({ accion: "cambio_producto_cancelado", entidad: "ven_cambios", entidadId: cambio.id, detalle: linea.slice(0, 500) });
  revalidar();
  return { ok: true, texto: `${cambio.numero} cancelado.` };
}
