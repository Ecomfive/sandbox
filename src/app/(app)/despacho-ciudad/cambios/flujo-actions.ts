"use server";

// Cambios y reembolsos, flujo nuevo (28 dic 2026, pedido de María José; migración 1249). Lo que hace cada área con sus botones:
//   * Atención al cliente crea la solicitud con la plantilla única (desde la ficha del pedido o escribiendo tienda y número) y, si Despacho lo pide,
//     la completa. Al final le manda el comprobante al cliente («Enviar», en actions.ts).
//   * Despacho revisa las pruebas y aprueba (decide si se retira, pone fecha, repartidor y valor del envío) o pide más información; marca la salida.
//   * Finanzas paga: valor, cuenta de donde sale, fecha, referencia y comprobante.
// Los estados cambian solos con cada botón (`aplicarEtapa`) y la solicitud se cierra sola cuando ya está todo (`revisarCierre`).

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { getUsuarioActual, requireModulo, requireModuloEscritura, type UsuarioActual } from "@/lib/auth";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { SIN_ACCESO_TIENDA } from "@/lib/finanzas/acceso-tienda";
import { listasDelEspacio } from "@/lib/espacios/listas-servidor";
import { enlazarOrden, unidadDeTexto, variantesPedido, type OrdenCandidata } from "@/lib/monday/columnas";
import { comentarEnMonday, crearCasoEnMonday, despues } from "@/lib/monday/postventa-escribir";
import { GRUPO_ABIERTOS, nombreSolicitud, textoSolicitud, tiendasDePostventa, type DatosSolicitud } from "@/lib/postventa/reglas";
import {
  codigoSolicitud,
  cuentaSolicitud,
  esEtapa,
  esTipoSolicitud,
  etapaDeEstado,
  etapaTrasAprobar,
  faltaEnPlantilla,
  llevaReparto,
  MAX_CAMBIOS_PEDIDO,
  nombreTipo,
  seRetiraPorTipo,
  textoCuenta,
  tipoDeSolicitud,
  type Deduccion,
  type Etapa,
  type LineaElegida,
  type TipoSolicitud,
} from "@/lib/postventa/flujo";
import { datosPlantilla, type PedidoPlantilla } from "@/lib/postventa/plantilla-datos";
import { aplicarEtapa, registrarCaso, registrarSinRetiro, revisarCierre, selloCaso, type Autor } from "@/lib/postventa/servidor";
import { nombreComparable } from "@/lib/tienda/ordenes-finanzas";
import { createServiceClient } from "@/lib/supabase/server";
import { unidadDeTienda } from "@/lib/ventas/matriz";
import { hoyPanama } from "@/lib/postventa/datos";

type Supabase = ReturnType<typeof createServiceClient>;
type Resultado = { error?: string };

const MODULO = "despacho-cambios";
const MODULO_CUENTAS = "despacho-cambios-cuentas";
const MODULOS_DESPACHO = ["despacho-ciudad", "tienda-logistica"];
const BUCKET = "postventa-adjuntos";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const esItem = (v: unknown): v is string => typeof v === "string" && /^([0-9]{1,20}|S[0-9a-f]{32})$/.test(v);
const esDia = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const autorDe = (u: UsuarioActual): Autor => ({ id: u.id, nombre: u.nombre ?? u.email });
const escribe = (u: UsuarioActual, m: string) => u.modulos.includes(m) && !u.modulosSoloLectura.includes(m);
const esDespacho = (u: UsuarioActual) => MODULOS_DESPACHO.some((m) => escribe(u, m));
const esFinanzas = (u: UsuarioActual) => u.modulos.includes(MODULO_CUENTAS) && escribe(u, MODULO);
const texto = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const plata = (v: unknown): number | null => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > 100_000 ? null : Math.round(Number(v) * 100) / 100);
const revalidar = () => {
  revalidatePath("/despacho-ciudad/cambios");
  revalidatePath("/despacho-ciudad");
  revalidatePath("/tienda-pedidos");
};
const FALTA_1249 = "Falta correr en Supabase la migración 1249 (Cambios y reembolsos con plantilla única).";

const EXT_PRUEBA: Record<string, string> = { jpg: "jpg", jpeg: "jpg", png: "png", webp: "webp", heic: "heic", heif: "heic", pdf: "pdf", mp4: "mp4", mov: "mov", m4v: "mp4", webm: "webm" };
const EXT_COMPROBANTE: Record<string, string> = { jpg: "jpg", jpeg: "jpg", png: "png", webp: "webp", heic: "heic", pdf: "pdf" };
const extension = (nombre: string, permitidas: Record<string, string>) => permitidas[String(nombre).split(".").pop()?.toLowerCase() ?? ""] ?? null;
const RUTA_PRUEBA = /^pruebas\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp|heic|pdf|mp4|mov|webm)$/;

async function puedeVerLa(unidadId: string | null): Promise<boolean> {
  return puedeVerUnidad(await cargarTiendasPermitidas(), unidadId);
}

/** La solicitud con su fila, si la persona ve el módulo y su tienda. */
async function caso(itemId: string): Promise<{ supabase: Supabase; usuario: UsuarioActual; fila: Record<string, unknown> } | { error: string }> {
  if (!esItem(itemId)) return { error: "Solicitud no válida." };
  const usuario = await requireModulo(MODULO);
  const supabase = createServiceClient();
  const { data: fila } = await supabase.from("mon_postventa").select("*").eq("item_id", itemId).maybeSingle();
  if (!fila) return { error: "Esa solicitud ya no existe." };
  if (!(await puedeVerLa((fila.unidad_id as string | null) ?? null))) return { error: SIN_ACCESO_TIENDA };
  if (fila.archivado_en) return { error: "La solicitud está archivada." };
  return { supabase, usuario, fila: fila as Record<string, unknown> };
}

const etapaDe = (fila: Record<string, unknown>): Etapa => (esEtapa(fila.etapa) ? fila.etapa : etapaDeEstado(fila.estado as string | null));

/** Permisos para subir las pruebas (fotos, capturas, videos) directo al almacén privado, antes de crear la solicitud. */
export async function prepararSubidaPruebas(nombres: string[]): Promise<{ permisos: { ruta: string; token: string }[] } | { error: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  const lista = (Array.isArray(nombres) ? nombres : []).slice(0, 10);
  const supabase = createServiceClient();
  const permisos: { ruta: string; token: string }[] = [];
  for (const n of lista) {
    const ext = extension(n, EXT_PRUEBA);
    if (!ext) return { error: `«${String(n).slice(0, 60)}» no es una foto, un PDF o un video (MP4, MOV, WEBM).` };
    const ruta = `pruebas/${usuario.id}/${crypto.randomUUID()}.${ext}`;
    const { data, error } = await supabase.storage.from(BUCKET).createSignedUploadUrl(ruta);
    if (error || !data) return { error: "No se pudo preparar la subida." };
    permisos.push({ ruta, token: data.token });
  }
  return { permisos };
}

/** Permiso para subir el comprobante del reembolso (Finanzas). */
export async function prepararSubidaComprobante(itemId: string, nombre: string): Promise<{ ruta: string; token: string } | { error: string }> {
  const r = await caso(itemId);
  if ("error" in r) return r;
  if (!esFinanzas(r.usuario)) return { error: "Solo Finanzas paga los reembolsos." };
  const ext = extension(nombre, EXT_COMPROBANTE);
  if (!ext) return { error: "El comprobante va en foto o PDF." };
  const ruta = `${itemId}/comprobante-${crypto.randomUUID()}.${ext}`;
  const { data, error } = await r.supabase.storage.from(BUCKET).createSignedUploadUrl(ruta);
  if (error || !data) return { error: "No se pudo preparar la subida." };
  return { ruta, token: data.token };
}

/** La etiqueta de la tienda en Cambios y reembolsos (KENKU, OFERFY…) a partir de su unidad («OFERFY PAN»). */
async function tiendaPostventa(unidad: string): Promise<string> {
  return tiendasDePostventa(await listasDelEspacio()).find((t) => nombreComparable(unidad).startsWith(t.nombre))?.nombre ?? nombreComparable(unidad).split(" ")[0];
}

async function enlazar(supabase: Supabase, numero: string, tienda: string): Promise<{ orden_id: string | null; unidad_id: string | null }> {
  const { data: unidades } = await supabase.from("fin_unidades").select("id, nombre");
  const unidad = unidadDeTexto(tienda, (unidades ?? []) as { id: string; nombre: string }[], unidadDeTienda);
  const variantes = variantesPedido(numero);
  if (!variantes.length) return { orden_id: null, unidad_id: unidad };
  const { data } = await supabase.from("ven_ordenes").select("id, unidad_id, numero, periodo").in("numero", variantes);
  const candidatas: OrdenCandidata[] = (data ?? []).map((o) => ({ id: o.id as string, unidad_id: o.unidad_id as string, numero: o.numero as string, periodo: String(o.periodo).slice(0, 10) }));
  const orden = enlazarOrden(numero, unidad, candidatas);
  return { orden_id: orden?.id ?? null, unidad_id: unidad ?? orden?.unidad_id ?? null };
}

/** El pedido para la plantilla: por su id (desde la ficha) o por tienda y número. */
export async function pedidoParaPlantilla(arg: { ordenId?: string; tienda?: string; numero?: string }): Promise<{ pedido: PedidoPlantilla | null; tienda: string | null } | { error: string }> {
  await requireModulo(MODULO);
  const supabase = createServiceClient();
  if (arg.ordenId) {
    if (!UUID.test(arg.ordenId)) return { error: "Pedido no válido." };
    const { data: o } = await supabase.from("ven_ordenes").select("unidad_id, fin_unidades(nombre)").eq("id", arg.ordenId).maybeSingle();
    if (!o) return { pedido: null, tienda: null };
    if (!(await puedeVerLa((o.unidad_id as string | null) ?? null))) return { error: SIN_ACCESO_TIENDA };
    const unidad = (Array.isArray(o.fin_unidades) ? o.fin_unidades[0] : o.fin_unidades) as { nombre: string } | null;
    return { pedido: await datosPlantilla(supabase, arg.ordenId), tienda: unidad ? await tiendaPostventa(unidad.nombre) : null };
  }
  const tienda = texto(arg.tienda, 40);
  if (!tiendasDePostventa(await listasDelEspacio()).some((t) => t.nombre === tienda)) return { error: "Elige la tienda." };
  const n = texto(arg.numero, 20).replace(/^#\s*/, "");
  if (n.replace(/\D/g, "").length < 3) return { pedido: null, tienda };
  const { orden_id, unidad_id } = await enlazar(supabase, `#${n}`, tienda);
  if (!(await puedeVerLa(unidad_id))) return { error: SIN_ACCESO_TIENDA };
  return { pedido: orden_id ? await datosPlantilla(supabase, orden_id) : null, tienda };
}

export interface CrearPlantilla {
  tienda: string;
  numero: string;
  ordenId: string | null;
  tipo: string;
  /** Los productos del pedido marcados, por su línea. */
  lineas: { linea: number; cantidad: number }[];
  /** En un cambio, lo que se envía, por su variante de la tienda. */
  enviar: { varianteId: string; cantidad: number }[];
  causa: string | null;
  motivo: string;
  observacion: string;
  fecha: string | null;
  pruebas: string[];
  penalizacion: number;
  penalizacionMotivo: string;
  deducciones: Deduccion[];
  pago: "transferencia" | "saldo" | null;
  banco: string;
  bancoOtro: string;
  tipoCuenta: string;
  numeroCuenta: string;
  titular: string;
  saldoPedido: string;
  saldoMonto: number | null;
}

/** Crea la solicitud con la plantilla. Las líneas, los precios y el stock se toman del servidor, no de lo que mande el navegador. */
export async function crearSolicitudPlantilla(d: CrearPlantilla): Promise<Resultado & { itemId?: string }> {
  const usuario = await requireModuloEscritura(MODULO);
  const autor = autorDe(usuario);
  const tienda = texto(d?.tienda, 40);
  if (!tiendasDePostventa(await listasDelEspacio()).some((t) => t.nombre === tienda)) return { error: "Elige la tienda." };
  if (!esTipoSolicitud(d.tipo)) return { error: "Elige qué solicitud es: reembolso, cambio, retiro o complemento." };
  const tipo: TipoSolicitud = d.tipo;
  const supabase = createServiceClient();
  let ordenId = d.ordenId && UUID.test(d.ordenId) ? d.ordenId : null;
  let unidadId: string | null = null;
  if (ordenId) {
    const { data: o } = await supabase.from("ven_ordenes").select("unidad_id").eq("id", ordenId).maybeSingle();
    unidadId = (o?.unidad_id as string | null) ?? null;
    if (!o) ordenId = null;
  }
  if (!ordenId) {
    const n = texto(d.numero, 20).replace(/^#\s*/, "");
    const e = await enlazar(supabase, `#${n}`, tienda);
    ordenId = e.orden_id;
    unidadId = e.unidad_id;
  }
  if (!(await puedeVerLa(unidadId))) return { error: SIN_ACCESO_TIENDA };
  if (!ordenId) return { error: "No se encontró ese pedido en Pedidos de tienda: revisa la tienda y el número." };
  const pedido = await datosPlantilla(supabase, ordenId);
  if (!pedido) return { error: "No se encontró ese pedido en Pedidos de tienda." };
  if (!pedido.entregado && !(pedido.prepagado && tipo === "reembolso")) return { error: "Solo se crean solicitudes de pedidos entregados (o reembolsos de pedidos pagados por adelantado)." };

  const elegidas: (LineaElegida & { linea: number; skuMaestroId: string | null })[] = [];
  for (const x of Array.isArray(d.lineas) ? d.lineas.slice(0, 30) : []) {
    const l = pedido.lineas.find((y) => y.linea === Number(x.linea));
    const cantidad = Math.round(Number(x.cantidad));
    if (!l) return { error: "Uno de los productos marcados ya no está en el pedido: recarga la plantilla." };
    if (!Number.isFinite(cantidad) || cantidad < 1 || cantidad > l.cantidad) return { error: `La cantidad de ${l.producto} va de 1 a ${l.cantidad}.` };
    elegidas.push({ linea: l.linea, producto: l.producto, cantidad, precio: tipo === "cambio" ? l.precioVenta : (l.precioPagado ?? l.precioVenta), skuMaestroId: l.skuMaestroId });
  }
  const enviar: (LineaElegida & { varianteId: string; skuMaestroId: string | null })[] = [];
  if (tipo === "cambio") {
    for (const x of Array.isArray(d.enviar) ? d.enviar.slice(0, 20) : []) {
      const p = pedido.productos.find((y) => y.varianteId === String(x.varianteId));
      const cantidad = Math.round(Number(x.cantidad));
      if (!p) return { error: "Uno de los productos que se envían ya no está en la tienda." };
      if (!Number.isFinite(cantidad) || cantidad < 1 || cantidad > 100) return { error: `Revisa la cantidad de ${p.nombre}.` };
      if (p.disponible !== null && p.disponible < cantidad) return { error: `No hay stock de ${p.nombre} en ${pedido.bodega ?? "la bodega"}: elige otro del mismo precio.` };
      enviar.push({ varianteId: p.varianteId, producto: p.nombre, cantidad, precio: p.precio, skuMaestroId: p.skuMaestroId });
    }
    if (pedido.cambios >= MAX_CAMBIOS_PEDIDO) return { error: `Este pedido ya tiene ${MAX_CAMBIOS_PEDIDO} cambios: es el máximo.` };
  }
  const pruebas = (Array.isArray(d.pruebas) ? d.pruebas : []).filter((r) => typeof r === "string" && RUTA_PRUEBA.test(r) && r.startsWith(`pruebas/${usuario.id}/`)).slice(0, 10);
  const deducciones = (Array.isArray(d.deducciones) ? d.deducciones : []).map((x) => ({ monto: plata(x?.monto) ?? 0, motivo: texto(x?.motivo, 120) })).filter((x) => x.monto > 0).slice(0, 5);
  const penalizacion = plata(d.penalizacion) ?? 0;
  const productosTotal = Math.round(elegidas.reduce((t, l) => t + (l.precio ?? 0) * l.cantidad, 0) * 100) / 100;
  const cuenta = cuentaSolicitud({ tipo, productos: productosTotal, penalizacion, envio: null, envioCobrado: false, deducciones });
  const plantilla = {
    tipo,
    lineas: elegidas,
    enviar,
    causa: d.causa === "Cliente" || d.causa === "Tienda" ? d.causa : null,
    motivo: texto(d.motivo, 200),
    pruebas: pruebas.length,
    penalizacion,
    penalizacionMotivo: texto(d.penalizacionMotivo, 200),
    deducciones,
    pago: tipo === "reembolso" ? ((d.pago === "saldo" ? "saldo" : "transferencia") as "transferencia" | "saldo") : null,
    banco: texto(d.banco, 60),
    bancoOtro: texto(d.bancoOtro, 60),
    tipoCuenta: d.tipoCuenta === "Ahorro" || d.tipoCuenta === "Corriente" ? d.tipoCuenta : "",
    numeroCuenta: texto(d.numeroCuenta, 30),
    titular: texto(d.titular, 120),
    saldoPedido: texto(d.saldoPedido, 30),
    saldoMonto: plata(d.saldoMonto),
    total: cuenta.total,
  };
  const falta = faltaEnPlantilla(plantilla);
  if (falta) return { error: falta };
  if (d.fecha && !esDia(d.fecha)) return { error: "Fecha no válida." };

  const mismas = pedido.solicitudes.filter((s) => s.tipo === tipo).length;
  const codigo = codigoSolicitud(pedido.numero, tipo, mismas + 1);
  const numeroPedido = `#${pedido.numero.replace(/^#/, "")}`;
  const lineasTexto = (l: LineaElegida[]) => (l.length ? l.map((x) => `${x.cantidad} × ${x.producto}`).join(", ").slice(0, 1000) : null);
  const retirar = tipo === "complemento" ? [] : elegidas;
  const aEnviar = tipo === "cambio" ? enviar : tipo === "complemento" ? elegidas : [];
  const observacion = texto(d.observacion, 500) || null;
  const datos: DatosSolicitud = {
    tienda,
    numero: pedido.numero,
    tipos: [tipo],
    retirar: retirar.map(({ cantidad, producto }) => ({ cantidad, producto })),
    enviar: aEnviar.map(({ cantidad, producto }) => ({ cantidad, producto })),
    reembolso: tipo === "reembolso" ? cuenta.total : null,
    reembolsoComo: tipo === "reembolso" ? (plantilla.pago === "saldo" ? "Saldo a favor" : "Transferencia") : null,
    motivo: plantilla.motivo,
    detalle: [observacion, penalizacion ? `Penalización $${penalizacion.toFixed(2)}: ${plantilla.penalizacionMotivo}` : null, ...deducciones.map((x) => `Deducción $${x.monto.toFixed(2)}: ${x.motivo}`)].filter(Boolean).join(". ") || null,
    costoEnvio: null,
    enviaPaga: "empresa",
  };
  const itemId = `S${crypto.randomUUID().replace(/-/g, "")}`;
  const ahora = new Date().toISOString();
  const fila = {
    item_id: itemId,
    tablero_id: "sistema",
    origen: "sistema",
    nombre: nombreSolicitud(datos),
    tienda_texto: tienda,
    numero_pedido: numeroPedido,
    orden_id: ordenId,
    unidad_id: unidadId,
    tipos: [tipo],
    estado: "En Proceso",
    etapa: "por_validar",
    grupo: GRUPO_ABIERTOS,
    codigo,
    retirar: lineasTexto(retirar),
    enviar: lineasTexto(aEnviar),
    lineas: elegidas,
    enviar_lineas: tipo === "cambio" ? enviar : null,
    reembolso: tipo === "reembolso" ? cuenta.total : null,
    reembolso_texto: tipo === "reembolso" ? `$${cuenta.total.toFixed(2)} (${plantilla.pago === "saldo" ? "saldo a favor" : "transferencia"})` : null,
    penalizacion: penalizacion ? `$${penalizacion.toFixed(2)}: ${plantilla.penalizacionMotivo}`.slice(0, 200) : null,
    penal_monto: penalizacion || null,
    penal_motivo: penalizacion ? plantilla.penalizacionMotivo : null,
    deducciones,
    productos_total: productosTotal,
    total_solicitud: cuenta.total,
    pago_forma: plantilla.pago,
    saldo_pedido: plantilla.pago === "saldo" ? plantilla.saldoPedido : null,
    saldo_monto: plantilla.pago === "saldo" ? plantilla.saldoMonto : null,
    pruebas: pruebas.map((r) => `storage:${r}`),
    adjuntos: pruebas.map((r) => `storage:${r}`),
    causa: plantilla.causa,
    motivo: plantilla.motivo,
    observacion,
    solicitud: textoSolicitud(datos),
    fecha: d.fecha || null,
    notas: 0,
    creado_por: usuario.id,
    creado_monday: ahora,
    actualizado_monday: ahora,
    editado_en: ahora,
    editado_por: usuario.id,
    leido_en: ahora,
  };
  const { error } = await supabase.from("mon_postventa").insert(fila);
  if (error) return { error: /column|schema cache/.test(error.message) ? FALTA_1249 : "No se pudo crear la solicitud." };
  await registrarCaso(supabase, itemId, autor, `Creada con la plantilla: ${nombreTipo(tipo)} ${codigo}`);
  if (tipo === "reembolso") {
    const datosPago = textoCuenta(plantilla);
    if (datosPago) await supabase.from("postventa_cuentas").insert({ item_id: itemId, datos: datosPago.slice(0, 1000), escrito_por: usuario.id });
  }
  await supabase.from("ven_orden_notas").insert({ orden_id: ordenId, texto: `Solicitud ${codigo} (${nombreTipo(tipo).toLowerCase()}) creada: ${plantilla.motivo}`.slice(0, 2000), autor: autor.nombre });
  despues(() => crearCasoEnMonday(supabase, itemId));
  await registrarAuditoria({ accion: "postventa_crear", entidad: "mon_postventa", entidadId: itemId, detalle: `${tienda} ${codigo}` });
  revalidar();
  return { itemId };
}

export interface Aprobacion {
  seRetira: boolean | null;
  envioPor: "delivery" | "servientrega" | null;
  fecha: string | null;
  courier: string | null;
  valorEnvio: number | null;
  cobraCliente: boolean;
}

/** Los repartidores activos de Envíos Delivery (para elegir al aprobar). */
export async function repartidoresActivos(): Promise<{ courier: string; nombre: string }[]> {
  await requireModulo(MODULO);
  const { data } = await createServiceClient().from("despacho_deliverys").select("nombre, couriers, activo").eq("activo", true).order("nombre");
  return ((data ?? []) as { nombre: string; couriers: string[] | null }[]).filter((d) => d.couriers?.length).map((d) => ({ courier: d.couriers![0], nombre: d.nombre }));
}

/** El reparto en Envíos Delivery: forma de pago CAMBIO, RETIRO o COMPLEMENTO, con el repartidor, el día, el valor del envío y lo que cobra. */
async function crearReparto(supabase: Supabase, fila: Record<string, unknown>, tipo: TipoSolicitud, a: { fecha: string; courier: string; valorEnvio: number; cobra: number }, autor: Autor): Promise<string | { error: string }> {
  const forma = tipo === "complemento" ? "COMPLEMENTO" : tipo === "cambio" ? "CAMBIO" : "RETIRO";
  const codigoReparto = tipo === "reembolso" ? codigoSolicitud(String(fila.numero_pedido ?? ""), "retiro") : String(fila.codigo ?? "");
  const resumen = [fila.retirar && tipo !== "complemento" ? `Retirar: ${fila.retirar}` : null, fila.enviar ? `Entregar: ${fila.enviar}` : null].filter(Boolean).join(" · ") || String(fila.nombre);
  const numero = fila.numero_pedido ? String(fila.numero_pedido).replace(/^#/, "") : null;
  const despachoId = `S${crypto.randomUUID().replace(/-/g, "")}`;
  const ahora = new Date().toISOString();
  const { error } = await supabase.from("mon_despachos").insert({
    item_id: despachoId,
    tablero_id: "sistema",
    clase: "ciudad",
    origen: "sistema",
    nombre: numero,
    numero_pedido: numero,
    tienda_texto: fila.tienda_texto ?? null,
    orden_id: fila.orden_id ?? null,
    unidad_id: fila.unidad_id ?? null,
    courier: a.courier,
    forma_pago: forma,
    edo_pago: a.cobra > 0 ? "PENDIENTE" : null,
    por_cobrar: a.cobra > 0 ? a.cobra : null,
    coste_envio: a.valorEnvio,
    comentario: `${forma}: ${codigoReparto ? `${codigoReparto} · ` : ""}${resumen}`.slice(0, 1000),
    estado_grupo: "sin_estado",
    fecha_despacho: a.fecha,
    periodo: `${a.fecha.slice(0, 7)}-01`,
    editado_en: ahora,
    editado_por: autor.id,
    actualizado_monday: ahora,
    leido_en: ahora,
  });
  if (error) return { error: "No se pudo crear el reparto en Envíos Delivery." };
  await supabase.from("despacho_actividad").insert({ item_id: despachoId, texto: `Creada desde Cambios y reembolsos: ${String(fila.nombre).slice(0, 300)}`, autor_id: autor.id, autor_nombre: autor.nombre });
  return despachoId;
}

/** Despacho aprueba: decide si se retira, pone fecha, repartidor y valor del envío, y si el envío se le cobra al cliente. No ve los datos del banco. */
export async function aprobarSolicitud(itemId: string, a: Aprobacion): Promise<Resultado> {
  const r = await caso(itemId);
  if ("error" in r) return r;
  const { supabase, usuario, fila } = r;
  if (!esDespacho(usuario)) return { error: "Solo Despacho valida las solicitudes." };
  if (etapaDe(fila) !== "por_validar") return { error: "Esta solicitud no está por validar." };
  const tipo = tipoDeSolicitud((fila.tipos as string[] | null) ?? []);
  if (!tipo) return { error: "La solicitud no tiene tipo." };
  const seRetira = seRetiraPorTipo(tipo, typeof a?.seRetira === "boolean" ? a.seRetira : null);
  if (seRetira === null) return { error: "Decide si el producto se retira o el cliente se lo queda." };
  const reparto = llevaReparto(tipo, seRetira);
  const valorEnvio = plata(a.valorEnvio);
  const repartidores = reparto && a.envioPor === "delivery" ? await repartidoresActivos() : [];
  if (reparto) {
    if (a.envioPor !== "delivery" && a.envioPor !== "servientrega") return { error: "Elige si sale con un repartidor o por Servientrega." };
    if (!esDia(a.fecha)) return { error: "Pon la fecha de salida." };
    if (a.envioPor === "delivery" && !repartidores.some((x) => x.courier === a.courier)) return { error: "Elige el repartidor." };
    if (valorEnvio === null) return { error: "Pon el valor del envío." };
  }
  const envio = reparto ? (valorEnvio ?? 0) : 0;
  const cobra = reparto && !!a.cobraCliente;
  const deducciones = (Array.isArray(fila.deducciones) ? fila.deducciones : []) as Deduccion[];
  const cuenta = cuentaSolicitud({ tipo, productos: Number(fila.productos_total ?? fila.reembolso ?? 0), penalizacion: Number(fila.penal_monto ?? 0), envio, envioCobrado: cobra, deducciones });
  const autor = autorDe(usuario);
  const extra: Record<string, unknown> = {
    se_retira: seRetira,
    envio_por: reparto ? a.envioPor : null,
    valor_envio: reparto ? envio : null,
    envio_paga: reparto ? (cobra ? "cliente" : "empresa") : null,
    costo_envio: reparto ? `$${envio.toFixed(2)} · ${cobra ? "lo paga el cliente" : "lo paga la empresa"}` : null,
    total_solicitud: cuenta.total,
    fecha: reparto ? a.fecha : (fila.fecha ?? null),
    validado_por: usuario.id,
    validado_en: new Date().toISOString(),
    info_pedida: null,
  };
  if (tipo === "reembolso") {
    extra.reembolso = cuenta.total;
    extra.reembolso_texto = `$${cuenta.total.toFixed(2)} (${fila.pago_forma === "saldo" ? "saldo a favor" : "transferencia"})`;
    if (seRetira && !((fila.tipos as string[]) ?? []).includes("retiro")) extra.tipos = ["reembolso", "retiro"];
  }
  if (reparto && a.envioPor === "delivery") {
    if (fila.despacho_item_id) {
      const { data: ya } = await supabase.from("mon_despachos").select("archivado_en").eq("item_id", fila.despacho_item_id as string).maybeSingle();
      if (ya && !ya.archivado_en) return { error: "Ya tiene un reparto en Envíos Delivery." };
    }
    const id = await crearReparto(supabase, { ...fila, ...extra }, tipo, { fecha: a.fecha!, courier: a.courier!, valorEnvio: envio, cobra: tipo === "reembolso" ? 0 : cuenta.total }, autor);
    if (typeof id !== "string") return id;
    extra.despacho_item_id = id;
    extra.seguimiento = `Programado en Envíos Delivery ${a.fecha!.slice(8, 10)}/${a.fecha!.slice(5, 7)} con ${repartidores.find((x) => x.courier === a.courier)?.nombre ?? a.courier}`;
  } else if (reparto) extra.seguimiento = `Sale por Servientrega el ${a.fecha!.slice(8, 10)}/${a.fecha!.slice(5, 7)}`;
  const etapa = etapaTrasAprobar(tipo);
  const res = await aplicarEtapa(supabase, fila, etapa, autor, extra, [
    { a: "creador", titulo: `Aprobada: ${String(fila.nombre ?? "")}`, texto: etapa === "por_reembolsar" ? "Despacho la aprobó: ahora Finanzas paga el reembolso." : "Despacho la aprobó: se prepara para salir." },
  ]);
  if (res.error) return res;
  await registrarCaso(supabase, itemId, autor, `Aprobada por Despacho: ${seRetira ? "se retira" : tipo === "complemento" ? "se envía lo que faltó" : "el cliente se queda el producto"}${reparto ? ` · ${a.envioPor === "delivery" ? "repartidor" : "Servientrega"} el ${a.fecha} · envío $${envio.toFixed(2)}${cobra ? " (se le cobra)" : ""}` : ""}`);
  // Si el cliente se queda el producto: queda solo como registro en Mermas (no pasa al libro: su costo ya está en el pedido).
  if (!seRetira && (tipo === "reembolso" || tipo === "cambio")) await registrarSinRetiro(supabase, { ...fila, ...extra }, autor);
  revalidar();
  return {};
}

/** Despacho pide más información (falta un dato o una prueba): vuelve a atención al cliente. */
export async function pedirInformacion(itemId: string, que: string): Promise<Resultado> {
  const r = await caso(itemId);
  if ("error" in r) return r;
  const { supabase, usuario, fila } = r;
  if (!esDespacho(usuario)) return { error: "Solo Despacho valida las solicitudes." };
  if (etapaDe(fila) !== "por_validar") return { error: "Esta solicitud no está por validar." };
  const t = texto(que, 500);
  if (t.length < 5) return { error: "Escribe qué falta." };
  const autor = autorDe(usuario);
  const res = await aplicarEtapa(supabase, fila, "falta_informacion", autor, { info_pedida: t }, [{ a: "creador", titulo: `Falta información: ${String(fila.nombre ?? "")}`, texto: t }]);
  if (res.error) return res;
  await supabase.from("postventa_notas").insert({ item_id: itemId, texto: `Falta información: ${t}`, autor_id: usuario.id, autor_nombre: autor.nombre });
  revalidar();
  return {};
}

/** Atención al cliente completa lo que pidió Despacho (con pruebas nuevas, si hacen falta) y la devuelve a «Por validar». */
export async function completarInformacion(itemId: string, d: { nota: string; pruebas: string[] }): Promise<Resultado> {
  const r = await caso(itemId);
  if ("error" in r) return r;
  const { supabase, usuario, fila } = r;
  if (!escribe(usuario, MODULO)) return { error: "No tienes permiso para completar la solicitud." };
  if (etapaDe(fila) !== "falta_informacion") return { error: "A esta solicitud no le falta información." };
  const nota = texto(d?.nota, 1000);
  const nuevas = (Array.isArray(d?.pruebas) ? d.pruebas : []).filter((x) => typeof x === "string" && RUTA_PRUEBA.test(x) && x.startsWith(`pruebas/${usuario.id}/`)).slice(0, 10).map((x) => `storage:${x}`);
  if (!nota && !nuevas.length) return { error: "Escribe lo que faltaba o agrega las pruebas." };
  const autor = autorDe(usuario);
  const extra: Record<string, unknown> = { info_pedida: null };
  if (nuevas.length) {
    extra.pruebas = [...((fila.pruebas as string[] | null) ?? []), ...nuevas].slice(-20);
    extra.adjuntos = [...((fila.adjuntos as string[] | null) ?? []), ...nuevas].slice(-20);
  }
  const res = await aplicarEtapa(supabase, fila, "por_validar", autor, extra);
  if (res.error) return res;
  if (nota) await supabase.from("postventa_notas").insert({ item_id: itemId, texto: `Completada: ${nota}`, autor_id: usuario.id, autor_nombre: autor.nombre });
  if (nuevas.length) await registrarCaso(supabase, itemId, autor, `Agregó ${nuevas.length === 1 ? "una prueba" : `${nuevas.length} pruebas`}`);
  revalidar();
  return {};
}

/** Despacho: la solicitud salió (va con el repartidor o con Servientrega). */
export async function marcarSalida(itemId: string): Promise<Resultado> {
  const r = await caso(itemId);
  if ("error" in r) return r;
  const { supabase, usuario, fila } = r;
  if (!esDespacho(usuario)) return { error: "Solo Despacho marca la salida." };
  if (etapaDe(fila) !== "por_preparar") return { error: "Esta solicitud no está por preparar." };
  const res = await aplicarEtapa(supabase, fila, "asignado", autorDe(usuario), { salida_en: new Date().toISOString() });
  if (res.error) return res;
  revalidar();
  return {};
}

/** Despacho: lo que salió por Servientrega se entregó (lo del repartidor se marca en Envíos Delivery). */
export async function marcarEntregado(itemId: string): Promise<Resultado> {
  const r = await caso(itemId);
  if ("error" in r) return r;
  const { supabase, usuario, fila } = r;
  if (!esDespacho(usuario)) return { error: "Solo Despacho marca la entrega." };
  if (fila.envio_por !== "servientrega") return { error: "Lo del repartidor se marca ENTREGADO en Envíos Delivery." };
  if (fila.entregado_en) return { error: "Ya está marcada como entregada." };
  const autor = autorDe(usuario);
  await supabase.from("mon_postventa").update({ entregado_en: new Date().toISOString(), ...selloCaso(autor) }).eq("item_id", itemId);
  await registrarCaso(supabase, itemId, autor, "Entregada por Servientrega");
  await revisarCierre(supabase, itemId, autor);
  revalidar();
  return {};
}

export interface Reembolsado {
  monto: number;
  cuentaId: string;
  fecha: string;
  referencia: string;
  comprobante: string;
}

/** Finanzas paga el reembolso: sin valor, cuenta, fecha, referencia y comprobante no se marca. Pasa a «Pagado, enviar al cliente». */
export async function marcarReembolsado(itemId: string, d: Reembolsado): Promise<Resultado> {
  const r = await caso(itemId);
  if ("error" in r) return r;
  const { supabase, usuario, fila } = r;
  if (!esFinanzas(usuario)) return { error: "Solo Finanzas paga los reembolsos." };
  if (etapaDe(fila) !== "por_reembolsar") return { error: "Este reembolso no está por pagar." };
  const monto = plata(d?.monto);
  if (!monto) return { error: "Pon el valor reembolsado." };
  if (!UUID.test(String(d.cuentaId ?? ""))) return { error: "Elige la cuenta de donde sale." };
  if (!esDia(d.fecha) || d.fecha > hoyPanama()) return { error: "Pon la fecha del pago (hoy o antes)." };
  const referencia = texto(d.referencia, 80);
  if (referencia.length < 3) return { error: "Pon la referencia del banco." };
  const ruta = String(d.comprobante ?? "");
  if (!new RegExp(`^${itemId}/comprobante-[0-9a-f-]{36}\\.(jpg|png|webp|heic|pdf)$`).test(ruta)) return { error: "Adjunta el comprobante." };
  const { data: cuenta } = await supabase.from("fin_cuentas").select("id, nombre").eq("id", d.cuentaId).maybeSingle();
  if (!cuenta) return { error: "Esa cuenta no existe." };
  const autor = autorDe(usuario);
  const ahora = new Date().toISOString();
  const extra = {
    reembolso_pagado: monto,
    reembolso_cuenta_id: cuenta.id,
    reembolso_cuenta: String(cuenta.nombre).slice(0, 120),
    reembolso_fecha: d.fecha,
    reembolso_referencia: referencia,
    reembolsado_por: usuario.id,
    reembolsado_en: ahora,
    comprobante: `storage:${ruta}`,
    adjuntos: [...((fila.adjuntos as string[] | null) ?? []), `storage:${ruta}`].slice(-20),
  };
  const res = await aplicarEtapa(supabase, fila, "pagado", autor, extra, [{ a: "creador", titulo: `Reembolso pagado: ${String(fila.nombre ?? "")}`, texto: "Finanzas ya pagó: envíale el comprobante al cliente con «Enviar»." }]);
  if (res.error) return res;
  await registrarCaso(supabase, itemId, autor, `Reembolsado $${monto.toFixed(2)} desde ${cuenta.nombre} el ${d.fecha} (ref. ${referencia})`);
  await registrarAuditoria({ accion: "postventa_reembolsado", entidad: "mon_postventa", entidadId: itemId, detalle: `$${monto.toFixed(2)} ${cuenta.nombre} ${d.fecha}` });
  revalidar();
  return {};
}

/** Cancela una solicitud con su motivo: se archiva (no se borra) y queda dicho en Monday. No si ya salió o está programada. */
export async function cancelarSolicitud(itemId: string, motivo: string): Promise<Resultado> {
  const r = await caso(itemId);
  if ("error" in r) return r;
  const { supabase, usuario, fila } = r;
  if (!escribe(usuario, MODULO) && !esDespacho(usuario)) return { error: "No tienes permiso para cancelar la solicitud." };
  const etapa = etapaDe(fila);
  if (etapa === "hecho" || etapa === "asignado" || etapa === "pagado") return { error: etapa === "pagado" ? "El reembolso ya se pagó: no se puede cancelar." : "La solicitud ya salió o está terminada: no se puede cancelar." };
  const t = texto(motivo, 300);
  if (t.length < 5) return { error: "Escribe por qué se cancela." };
  if (fila.despacho_item_id) {
    const { data: rep } = await supabase.from("mon_despachos").select("archivado_en").eq("item_id", fila.despacho_item_id as string).maybeSingle();
    if (rep && !rep.archivado_en) return { error: "Ya está programada en Envíos Delivery: archiva primero esa fila del reparto." };
  }
  const autor = autorDe(usuario);
  const { error } = await supabase.from("mon_postventa").update({ archivado_en: new Date().toISOString(), archivado_por: usuario.id, cancelado_motivo: t, ...selloCaso(autor) }).eq("item_id", itemId);
  if (error) return { error: /column|schema cache/.test(error.message) ? FALTA_1249 : "No se pudo cancelar." };
  await registrarCaso(supabase, itemId, autor, `Cancelada: ${t}`);
  if (fila.orden_id) await supabase.from("ven_orden_notas").insert({ orden_id: fila.orden_id, texto: `Solicitud ${String(fila.codigo ?? fila.nombre)} cancelada: ${t}`.slice(0, 2000), autor: autor.nombre });
  if (fila.monday_id || fila.origen !== "sistema") despues(() => comentarEnMonday(supabase, itemId, `${autor.nombre} canceló esta solicitud en el sistema: ${t}`));
  revalidar();
  return {};
}

/** Para quien entra sin sesión de módulo (no debería pasar): quién es y qué puede hacer en el flujo. */
export async function permisosFlujo(): Promise<{ atencion: boolean; despacho: boolean; finanzas: boolean }> {
  const u = await getUsuarioActual();
  if (!u) return { atencion: false, despacho: false, finanzas: false };
  return { atencion: escribe(u, MODULO), despacho: esDespacho(u), finanzas: esFinanzas(u) };
}

/** Las cuentas nuestras de donde puede salir un reembolso (Finanzas, al pagar). Sin tarjetas. */
export async function cuentasParaReembolso(): Promise<{ id: string; nombre: string }[]> {
  const u = await requireModulo(MODULO);
  if (!esFinanzas(u)) return [];
  const { data } = await createServiceClient().from("fin_cuentas").select("id, nombre, clase, moneda").neq("clase", "tarjeta").eq("moneda", "USD").eq("activo", true).order("nombre");
  return ((data ?? []) as { id: string; nombre: string }[]).map((c) => ({ id: c.id, nombre: c.nombre }));
}
