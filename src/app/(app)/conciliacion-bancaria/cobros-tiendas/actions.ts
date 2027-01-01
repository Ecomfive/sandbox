"use server";

import { registrarAuditoria } from "@/lib/auditoria";
import type { UsuarioActual } from "@/lib/auth";
import { esComoDiferencia, mezclaDeTiendas, observacionEscrita, repartirEntrada, type ComoDiferencia, type PedidoPorCobrar } from "@/lib/conciliacion/cobros-vista";
import { COBROS_DESDE, centavos, MINIMO_PROPINA, pedidosEscritos, plata, repartosEnEfectivo, separarPropina, tiendasDeCuenta, TIPOS_INGRESO, type CuentaCobros, type PedidoCobrado, type RepartoEnEfectivo, type Resultado } from "@/lib/conciliacion/cobros-tiendas";
import { MODULO_COBROS, tiendasYCuentas } from "@/lib/conciliacion/cobros-tiendas-contexto";
import { agregarPedidos, AVISO_AJENA, cruzarCobros, debe, descubrirComprobantes, elegirDeudora, faltaDelPedido, guardarConciliada, guardarOtroIngreso, guardarReporte, leerEfectivo, pagosPorPedido, ponerAlDia, sinAlmohadilla, SIN_MIGRACION_COBROS, yaSeUso, type Quien, type TiendaCobros } from "@/lib/conciliacion/cobros-tiendas-datos";
import { quitarPropina } from "@/lib/despacho/propinas-banco";
import { avisarAlAsesor, cerrarNoAparece } from "@/lib/tienda/adelantado-servidor";
import { COLUMNAS_PAGO, esperaPago, textoNoAparece, type PagoDePedido } from "@/lib/tienda/pago-anticipado";
import { abrirComprobante, acreditarSiguientes, buscarDeAsesores, deshacerLinea, leerComprobantes, pagarEnShopify, reintentarComprobante } from "@/lib/conciliacion/cobros-tiendas-servidor";
import { guardarLineas, TAMANO_LOTE, validarCobro, validarLinea } from "@/lib/conciliacion/guardar";
import type { CobroLeido, FormatoHoja, LineaLeida } from "@/lib/conciliacion/leer-excel";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { origenDeArchivo } from "@/lib/finanzas/guardar-libro";
import { esResponsable } from "@/lib/reporteria/cobros";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { SIN_ACCESO_PAIS } from "@/lib/seguridad/pais-acceso";
import { createServiceClient } from "@/lib/supabase/server";

// Conciliación bancaria › Cobros de tiendas (26 dic 2026). Cada paso largo va por partes: la pantalla llama una y otra vez y muestra el avance.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LEER_POR_VEZ = 6;
const ASESORES_POR_VEZ = 12;
const ACREDITAR_POR_VEZ = 6;
const PAGAR_POR_VEZ = 8;
type Falla = { error: string };

interface Contexto {
  usuario: UsuarioActual;
  quien: Quien;
  supabase: ReturnType<typeof createServiceClient>;
  tiendas: TiendaCobros[];
  cuentas: CuentaCobros[];
}

/** Permiso para cambiar algo: el módulo con edición y las tres tiendas a la vista (el banco es de las tres). */
async function entrar(): Promise<Falla | Contexto> {
  const supabase = createServiceClient();
  const { tiendas, cuentas } = await tiendasYCuentas(supabase);
  const a = await exigirAcceso({ modulo: MODULO_COBROS, escritura: true, unidades: tiendas.length ? tiendas.map((t) => t.id) : [null] });
  if (a.error !== undefined) return { error: a.error };
  // Las cuentas y las tiendas son de Panamá: igual que la página.
  if (!puedeVerPais(a.usuario.paisesPermitidos, "PA")) return { error: SIN_ACCESO_PAIS };
  return { usuario: a.usuario, quien: { id: a.usuario.id, nombre: a.usuario.nombre || a.usuario.email || "—" }, supabase, tiendas, cuentas };
}

const falla = (e: unknown, alterna: string): Falla => {
  const m = e instanceof Error ? e.message : "";
  if (yaSeUso(e)) return { error: "Uno de esos pedidos o cobros ya se usó en otra línea del banco. Actualiza la página." };
  if (m === SIN_MIGRACION_COBROS || /relation "?(public\.)?cob_/.test(m)) return { error: SIN_MIGRACION_COBROS };
  console.error("[cobros-tiendas]", m);
  return { error: alterna };
};
const motivoDe = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
const FALTA_MOTIVO = "Escribe el motivo.";
const FALTA_OBSERVACION = "Escribe en la observación por qué son esos pedidos.";

/** La línea del banco, si es de una cuenta de las tiendas y se trabaja aquí. */
async function lineaDe(c: Contexto, id: unknown) {
  if (!UUID.test(String(id))) return null;
  const { data } = await c.supabase.from("conc_lineas").select("id, cuenta_id, fecha, monto, descripcion, estado, cob_lineas(estado, metodo, propuesta, avisos)").eq("id", String(id)).in("cuenta_id", c.cuentas.map((x) => x.id)).gt("monto", 0).gte("fecha", COBROS_DESDE).maybeSingle();
  if (!data) return null;
  const h = (Array.isArray(data.cob_lineas) ? data.cob_lineas[0] : data.cob_lineas) as { estado: string; metodo: Resultado["metodo"]; avisos: string[] | null; propuesta: { cobros?: string[]; comprobantes?: string[]; pedidos?: PedidoCobrado[] } | null } | null;
  return { id: data.id as string, fecha: String(data.fecha).slice(0, 10), monto: Number(data.monto), descripcion: String(data.descripcion ?? ""), cuenta: c.cuentas.find((x) => x.id === data.cuenta_id)!, hecha: h?.estado === "conciliado" || h?.estado === "otro_ingreso" || (!h && data.estado === "conciliada"), propia: h };
}
const NO_ESTA = "No se encontró esa línea del banco.";
const OTRA_PERSONA = "Alguien concilió esa línea mientras tanto. Actualiza la página.";
const YA_HECHA = "Esa línea ya está conciliada: desconcíliala primero.";

const auditar = (accion: string, lineaId: string, detalle: string) => registrarAuditoria({ accion, entidad: "cob_lineas", entidadId: lineaId, detalle });

// ── Subir los archivos ───────────────────────────────────────────────────────

/** Un lote de líneas del extracto de una de las cuentas de las tiendas. */
export async function subirLineasCobros(cuentaId: string, archivo: string, hoja: string, formato: string, filas: unknown[]): Promise<Falla | { guardados: number; nuevas: number; rechazados: number }> {
  const c = await entrar();
  if ("error" in c) return c;
  if (!c.cuentas.some((x) => x.id === cuentaId)) return { error: "Elige la cuenta del extracto." };
  if (!["banco_general", "bac", "generico"].includes(formato) || !Array.isArray(filas) || !filas.length || filas.length > TAMANO_LOTE) return { error: "El archivo no se pudo leer." };
  try {
    const buenas = filas.map(validarLinea).filter((x): x is LineaLeida => !!x);
    const r = await guardarLineas(c.supabase, { cuentaId, archivo: origenDeArchivo(String(archivo ?? "")), hoja: String(hoja ?? "").slice(0, 60), formato: formato as FormatoHoja }, buenas, c.usuario.id);
    await registrarAuditoria({ accion: "subir_archivo_cobros", entidad: "cob_lineas", detalle: `${c.cuentas.find((x) => x.id === cuentaId)!.nombre}: ${buenas.length} líneas, ${r.nuevas} nuevas (${origenDeArchivo(String(archivo ?? ""))})` });
    return { guardados: r.guardadas, nuevas: r.nuevas, rechazados: filas.length - buenas.length };
  } catch (e) {
    return falla(e, "No se pudieron guardar las líneas del banco.");
  }
}

/** Un lote de Yappy, de MiPOS o de un informe de Servientrega de una tienda. */
export async function subirReporteCobros(filas: unknown[], informe: { numero: string | null; fecha: string } | null): Promise<Falla | { guardados: number; repetidas: number; rechazados: number }> {
  const c = await entrar();
  if ("error" in c) return c;
  if (!Array.isArray(filas) || !filas.length || filas.length > TAMANO_LOTE) return { error: "El archivo no se pudo leer." };
  const buenos = filas.map(validarCobro).filter((x): x is CobroLeido => !!x);
  const esSE = buenos.some((x) => x.fuente === "servientrega");
  if (esSE && (!informe || !/^\d{4}-\d{2}-\d{2}$/.test(String(informe.fecha)))) return { error: "Ese informe de Servientrega no trae su fecha en el encabezado." };
  if (esSE && informe!.fecha < COBROS_DESDE) return { error: "Ese informe es de antes de diciembre: aquí solo se cargan los de diciembre en adelante." };
  try {
    const r = await guardarReporte(c.supabase, buenos, esSE ? { numero: informe!.numero ? String(informe!.numero).slice(0, 40) : null, fecha: informe!.fecha } : null);
    await registrarAuditoria({ accion: "subir_archivo_cobros", entidad: "cob_lineas", detalle: `${buenos[0]?.fuente ?? "Reporte"}: ${buenos.length} cobros${informe?.fecha ? `, informe del ${informe.fecha}` : ""}` });
    return { ...r, rechazados: filas.length - buenos.length };
  } catch (e) {
    return falla(e, "No se pudo guardar el reporte.");
  }
}

// ── Cruzar, por partes ───────────────────────────────────────────────────────

/** Busca los comprobantes de cierres, repartos y Servientrega (`desde` 0) y los que subieron los asesores, por partes. */
export async function buscarComprobantesCobros(desde: number): Promise<Falla | { siguiente: number | null; nuevos: number }> {
  const c = await entrar();
  if ("error" in c) return c;
  const n = Number.isInteger(desde) && desde >= 0 ? desde : 0;
  try {
    const nuevos = n === 0 ? await descubrirComprobantes(c.supabase, c.tiendas) : 0;
    const r = await buscarDeAsesores(c.supabase, c.tiendas, n, ASESORES_POR_VEZ);
    return { siguiente: r.siguiente, nuevos: nuevos + r.nuevos };
  } catch (e) {
    return falla(e, "No se pudieron buscar los comprobantes.");
  }
}

export async function leerComprobantesCobros(): Promise<Falla | { leidos: number; quedan: number; error?: undefined; aviso?: string }> {
  const c = await entrar();
  if ("error" in c) return c;
  try {
    const r = await leerComprobantes(c.supabase, c.quien, LEER_POR_VEZ);
    return { leidos: r.leidos, quedan: r.quedan, ...(r.error ? { aviso: r.error } : {}) };
  } catch (e) {
    return falla(e, "No se pudieron leer los comprobantes.");
  }
}

export async function cruzarCobrosTiendas(): Promise<Falla | { conciliadas: number; porRevisar: number; sinPedido: number }> {
  const c = await entrar();
  if ("error" in c) return c;
  try {
    const r = await cruzarCobros(c.supabase, c.tiendas, c.cuentas);
    await registrarAuditoria({ accion: "cruzar_cobros_tiendas", entidad: "cob_lineas", detalle: `${r.conciliadas} conciliadas, ${r.porRevisar} por revisar, ${r.sinPedido} transacciones sin pedido` });
    return r;
  } catch (e) {
    return falla(e, "No se pudo cruzar.");
  }
}

export async function acreditarCobros(): Promise<Falla | { hechos: number; fallas: number; quedan: number }> {
  const c = await entrar();
  if ("error" in c) return c;
  try {
    return await acreditarSiguientes(c.supabase, c.tiendas, c.quien, ACREDITAR_POR_VEZ);
  } catch (e) {
    return falla(e, "No se pudieron acreditar los pedidos.");
  }
}

/** Vuelve a poner en la cola los pedidos que Shopify no dejó acreditar. */
export async function reintentarAcreditarCobros(ordenIds: string[]): Promise<Falla | { ok: true }> {
  const c = await entrar();
  if ("error" in c) return c;
  const ids = (Array.isArray(ordenIds) ? ordenIds : []).filter((x) => UUID.test(String(x))).slice(0, 200);
  if (!ids.length) return { error: "No hay pedidos." };
  try {
    await debe(c.supabase.from("cob_pedidos").update({ acreditado_error: null }).in("orden_id", ids).is("acreditado_en", null));
    return { ok: true };
  } catch (e) {
    return falla(e, "No se pudo volver a intentar.");
  }
}

/** «Pagado» en Shopify, solo de los pedidos elegidos y ya acreditados aquí. */
export async function marcarPagadosCobros(ordenIds: string[]): Promise<Falla | { hechos: string[]; fallas: { numero: string; error: string }[] }> {
  const c = await entrar();
  if ("error" in c) return c;
  const ids = (Array.isArray(ordenIds) ? ordenIds : []).filter((x) => UUID.test(String(x))).slice(0, PAGAR_POR_VEZ);
  if (!ids.length) return { error: "Elige los pedidos." };
  try {
    const r = await pagarEnShopify(c.supabase, c.tiendas, ids, c.quien);
    if (r.hechos.length) await registrarAuditoria({ accion: "pagado_shopify_cobros", entidad: "cob_lineas", detalle: `${r.hechos.length} ${r.hechos.length === 1 ? "pedido" : "pedidos"} a «Pagado» en Shopify` });
    return r;
  } catch (e) {
    return falla(e, "No se pudieron marcar en Shopify.");
  }
}

// ── A mano ───────────────────────────────────────────────────────────────────

/** Busca los pedidos escritos en las tres tiendas y revisa que se puedan cobrar. */
async function pedidosDeTexto(c: Contexto, texto: string, paraCobrar = true): Promise<Falla | PedidoPorCobrar[]> {
  const escritos = pedidosEscritos(texto).slice(0, 60);
  if (!escritos.length) return { error: "Escribe el número de al menos un pedido." };
  const variantes = [...new Set(escritos.flatMap((e) => [e.numero, `#${e.numero}`]))];
  const { data, error } = await c.supabase.from("ven_ordenes").select("id, numero, total, unidad_id, estado_entrega").in("unidad_id", c.tiendas.map((t) => t.id)).in("numero", variantes);
  if (error) throw new Error(error.message);
  const tiendaDe = new Map(c.tiendas.map((t) => [t.id, t.nombre]));
  const salida: PedidoPorCobrar[] = [];
  for (const e of escritos) {
    const hay = (data ?? []).filter((o) => sinAlmohadilla(o.numero).toUpperCase() === e.numero && (!e.tienda || tiendaDe.get(o.unidad_id as string) === e.tienda));
    if (!hay.length) return { error: `No existe el pedido #${e.numero}${e.tienda ? ` en ${e.tienda}` : ""}.` };
    if (hay.length > 1) return { error: `#${e.numero} existe en ${hay.map((o) => tiendaDe.get(o.unidad_id as string)).join(" y ")}: escribe también la tienda, por ejemplo «${e.numero} ${tiendaDe.get(hay[0].unidad_id as string)}».` };
    if (paraCobrar && hay[0].estado_entrega === "cancelada") return { error: `El pedido #${e.numero} está cancelado.` };
    salida.push({ id: hay[0].id as string, numero: sinAlmohadilla(hay[0].numero), tienda: tiendaDe.get(hay[0].unidad_id as string)!, total: Number(hay[0].total) || 0, falta: Number(hay[0].total) || 0 });
  }
  if (!paraCobrar) return salida;
  // Un pedido acepta otro pago mientras lo que entró no cubra su venta (31 dic 2026).
  const pagos = await pagosPorPedido(c.supabase, salida.map((o) => o.id));
  const conFalta = salida.map((o) => (pagos.has(o.id) ? { ...o, falta: faltaDelPedido(o.total, pagos.get(o.id)!.suma) } : o));
  const completos = conFalta.filter((o) => pagos.has(o.id) && !o.falta);
  if (completos.length) return { error: `${completos.map((o) => `#${o.numero}`).join(", ")} ya se cobró completo en otra línea del banco.` };
  return conFalta;
}

export interface PedidoPorConfirmar {
  id: string;
  numero: string;
  tienda: string;
  cliente: string | null;
  total: number;
  /** Lo que todavía no ha entrado: menos que el total si ya tiene un pago. */
  falta: number;
  estado: string;
}
const ESTADO_PEDIDO: Record<string, string> = { pendiente: "Sin salir", en_transito: "En camino", entregada: "Entregado", devuelta: "Devuelto", cancelada: "Cancelado" };

/** A qué se le ponen los pedidos: una línea del banco o una transacción de Yappy o MiPOS. */
export type DestinoCobro = { linea: string } | { cobro: string };
const NO_COBRO = "No se encontró la transacción.";

async function transaccionDe(c: Contexto, id: unknown) {
  if (!UUID.test(String(id))) return null;
  const { data } = await c.supabase.from("conc_fuentes_cobro").select("id, fuente, monto_bruto, linea_id, referencia").eq("id", String(id)).in("fuente", ["yappy", "mipos"]).maybeSingle();
  return data ? { id: data.id as string, de: data.fuente === "yappy" ? "Yappy" : "MiPOS", monto: Number(data.monto_bruto), lineaId: data.linea_id as string | null, referencia: (data.referencia as string | null) ?? "" } : null;
}

/** Lo que entró y si todavía se le pueden poner pedidos. En la liquidación de MiPOS caen las tres tiendas; en lo demás, Nuvo va aparte. */
async function destinoDe(c: Contexto, d: DestinoCobro): Promise<Falla | { monto: number; separaNuvo: boolean }> {
  if (d && "linea" in d) {
    const l = await lineaDe(c, d.linea);
    return !l ? { error: NO_ESTA } : l.hecha ? { error: YA_HECHA } : { monto: l.monto, separaNuvo: l.cuenta.clave !== "mipos" };
  }
  const x = await transaccionDe(c, d?.cobro);
  if (!x) return { error: NO_COBRO };
  if (!x.lineaId) return { error: "El depósito de ese día todavía no está conciliado: carga primero el banco y cruza." };
  const { data: ya } = await c.supabase.from("cob_pedidos").select("numero").eq("cobro_id", x.id).limit(1);
  return ya?.length ? { error: `Esa transacción ya es del pedido #${ya[0].numero}: desconcíliala primero.` } : { monto: x.monto, separaNuvo: true };
}

/** Los pedidos escritos, con su cliente, su monto y su estado, para mirarlos antes de conciliar a mano (30 dic 2026, pedido de María José). No cambia nada. */
export async function revisarPedidosCobro(destino: DestinoCobro, pedidos: string): Promise<Falla | { pedidos: PedidoPorConfirmar[]; suma: number; diferencia: number }> {
  const c = await entrar();
  if ("error" in c) return c;
  try {
    const l = await destinoDe(c, destino);
    if ("error" in l) return l;
    const os = await pedidosDeTexto(c, String(pedidos ?? "").slice(0, 2000));
    if ("error" in os) return os;
    const mezcla = l.separaNuvo ? mezclaDeTiendas(os.map((o) => o.tienda)) : null;
    if (mezcla) return { error: mezcla };
    const [{ data: clientes }, { data: estados }] = await Promise.all([
      c.supabase.from("ven_ordenes_clientes").select("orden_id, nombre").in("orden_id", os.map((o) => o.id)),
      c.supabase.from("ven_ordenes").select("id, estado_entrega").in("id", os.map((o) => o.id)),
    ]);
    const nombreDe = new Map((clientes ?? []).map((x) => [x.orden_id as string, x.nombre as string | null]));
    const estadoDe = new Map((estados ?? []).map((x) => [x.id as string, String(x.estado_entrega ?? "pendiente")]));
    const suma = os.reduce((t, o) => t + centavos(o.falta), 0);
    return {
      pedidos: os.map((o) => ({ ...o, cliente: nombreDe.get(o.id) ?? null, estado: ESTADO_PEDIDO[estadoDe.get(o.id) ?? ""] ?? "Sin estado" })),
      suma: suma / 100,
      diferencia: (centavos(l.monto) - suma) / 100,
    };
  } catch (e) {
    return falla(e, "No se pudieron buscar los pedidos.");
  }
}

/** Cuántos días antes del depósito pudo haber entregado el repartidor. */
const DIAS_DE_REPARTO = 6;

/** Las entregas en efectivo de los días antes de un depósito, por repartidor: para conciliar a mano los que no traen comprobante. */
export async function repartosDeLinea(lineaId: string): Promise<Falla | { repartos: RepartoEnEfectivo[] }> {
  const c = await entrar();
  if ("error" in c) return c;
  try {
    const l = await lineaDe(c, lineaId);
    if (!l) return { error: NO_ESTA };
    const desde = new Date(Date.parse(`${l.fecha}T12:00:00Z`) - DIAS_DE_REPARTO * 86_400_000).toISOString().slice(0, 10);
    const suyas = c.tiendas.filter((t) => tiendasDeCuenta(l.cuenta.clave).includes(t.nombre));
    return { repartos: repartosEnEfectivo(await leerEfectivo(c.supabase, suyas, desde, l.fecha), l.monto).slice(0, 120) };
  } catch (e) {
    return falla(e, "No se pudieron buscar las entregas de los repartidores.");
  }
}

/** Concilia una línea con los pedidos que escribe la persona. Si no suma lo mismo, lo dice y pide elegir qué es la diferencia. */
export async function conciliarCobroAMano(lineaId: string, pedidos: string, motivo: string, como: ComoDiferencia | null): Promise<Falla | { diferencia: number } | { ok: true }> {
  const c = await entrar();
  if ("error" in c) return c;
  const m = motivoDe(motivo);
  if (!observacionEscrita(m)) return { error: FALTA_OBSERVACION };
  try {
    const l = await lineaDe(c, lineaId);
    if (!l) return { error: NO_ESTA };
    if (l.hecha) return { error: YA_HECHA };
    const os = await pedidosDeTexto(c, String(pedidos ?? "").slice(0, 2000));
    if ("error" in os) return os;
    const mezcla = l.cuenta.clave !== "mipos" ? mezclaDeTiendas(os.map((o) => o.tienda)) : null;
    if (mezcla) return { error: mezcla };
    const reparto = repartirEntrada(os, l.monto, esComoDiferencia(como) ? como : null, null);
    if (!("pedidos" in reparto)) return reparto;
    const tiendas = [...new Set(os.map((o) => o.tienda))];
    const r: Resultado = { lineaId: l.id, estado: "conciliado", metodo: "a_mano", motivo: "Conciliada a mano", avisos: [], tienda: tiendas.length === 1 ? tiendas[0] : null, cobros: [], comprobantes: l.propia?.propuesta?.comprobantes ?? [], pedidos: reparto.pedidos };
    if (!(await guardarConciliada(c.supabase, r, l.cuenta.clave, c.tiendas, c.quien, { motivo: m, ...(reparto.ajuste ? { ajuste: reparto.ajuste } : {}) }))) return { error: OTRA_PERSONA };
    await ponerAlDia(c.supabase, c.tiendas, c.cuentas);
    await auditar("conciliar_cobro_a_mano", l.id, `${plata(l.monto)} del ${l.fecha} con ${os.map((o) => `#${o.numero}`).join(", ")}${reparto.detalle}: ${m}`);
    return { ok: true };
  } catch (e) {
    return falla(e, "No se pudo conciliar.");
  }
}

/** Acepta la diferencia de una línea cuyo comprobante y pedidos ya se conocen. */
export async function ajustarCobro(lineaId: string, motivo: string, como: ComoDiferencia = "diferencia"): Promise<Falla | { ok: true }> {
  const c = await entrar();
  if ("error" in c) return c;
  const m = motivoDe(motivo);
  if (!m) return { error: FALTA_MOTIVO };
  try {
    const l = await lineaDe(c, lineaId);
    if (!l) return { error: NO_ESTA };
    if (l.hecha) return { error: YA_HECHA };
    const p = l.propia?.propuesta;
    if (!p?.pedidos?.length) return { error: "Esa línea no tiene pedidos propuestos: usa «Conciliar a mano»." };
    const pagos = await pagosPorPedido(c.supabase, p.pedidos.map((x) => x.ordenId));
    const os = p.pedidos.map((x): PedidoPorCobrar => ({ id: x.ordenId, numero: x.numero, tienda: x.tienda, total: x.esperado, falta: pagos.has(x.ordenId) ? faltaDelPedido(x.esperado, pagos.get(x.ordenId)!.suma) : x.esperado }));
    const completos = os.filter((o) => pagos.has(o.id) && !o.falta);
    if (completos.length) return { error: `${completos.map((o) => `#${o.numero}`).join(", ")} ya se cobró completo en otra línea del banco.` };
    const reparto = repartirEntrada(os, l.monto, esComoDiferencia(como) ? como : "diferencia", null);
    if (!("pedidos" in reparto)) return "error" in reparto ? reparto : { error: "La diferencia cambió. Actualiza la página." };
    const { ajuste } = reparto;
    // Lo que ya se sabía de cada pedido (su transacción, su comprobante) se conserva.
    const pedidos = p.pedidos.map((x, i): PedidoCobrado => (p.pedidos!.length === 1 ? { ...reparto.pedidos[i], cobroId: x.cobroId, comprobanteId: x.comprobanteId } : x));
    const tiendas = [...new Set(p.pedidos.map((x) => x.tienda))];
    const r: Resultado = { lineaId: l.id, estado: "conciliado", metodo: l.propia?.metodo ?? "a_mano", motivo: ajuste ? "Conciliada con un ajuste" : "Confirmada por la persona", avisos: l.propia?.avisos ?? [], tienda: tiendas.length === 1 ? tiendas[0] : null, cobros: p.cobros ?? [], comprobantes: p.comprobantes ?? [], pedidos };
    if (!(await guardarConciliada(c.supabase, r, l.cuenta.clave, c.tiendas, c.quien, { ajuste, motivo: m }))) return { error: OTRA_PERSONA };
    await ponerAlDia(c.supabase, c.tiendas, c.cuentas);
    await auditar("ajustar_cobro", l.id, `${plata(l.monto)} del ${l.fecha}, ${reparto.detalle ? reparto.detalle.slice(2) : "confirmada"}: ${m}`);
    return { ok: true };
  } catch (e) {
    return falla(e, "No se pudo guardar el ajuste.");
  }
}

/** Una entrada que no es una venta. */
export async function otroIngresoCobro(lineaId: string, tipo: string, tiendaId: string, motivo: string): Promise<Falla | { ok: true }> {
  const c = await entrar();
  if ("error" in c) return c;
  const m = motivoDe(motivo);
  if (!m) return { error: FALTA_MOTIVO };
  if (!(TIPOS_INGRESO as readonly string[]).includes(tipo)) return { error: "Elige qué ingreso es." };
  const tienda = c.tiendas.find((t) => t.id === tiendaId);
  if (!tienda) return { error: "Elige la tienda." };
  try {
    const l = await lineaDe(c, lineaId);
    if (!l) return { error: NO_ESTA };
    if (l.hecha) return { error: YA_HECHA };
    if (!(await guardarOtroIngreso(c.supabase, l.id, tipo, tienda.nombre, m, c.quien))) return { error: OTRA_PERSONA };
    await auditar("otro_ingreso_cobro", l.id, `${plata(l.monto)} del ${l.fecha}, ${tipo.toLowerCase()} de ${tienda.nombre}: ${m}`);
    return { ok: true };
  } catch (e) {
    return falla(e, "No se pudo guardar.");
  }
}

/** Deshace una línea: sus pedidos vuelven a «no acreditado». */
export async function desconciliarCobro(lineaId: string, motivo: string): Promise<Falla | { pedidos: number; pagados: string[] }> {
  const c = await entrar();
  if ("error" in c) return c;
  const m = motivoDe(motivo);
  if (!m) return { error: FALTA_MOTIVO };
  try {
    const l = await lineaDe(c, lineaId);
    if (!l) return { error: NO_ESTA };
    if (!l.propia || l.propia.estado === "por_revisar") return { error: l.hecha ? "Esa línea se concilió en la pestaña Conciliación: se deshace allá." : "Esa línea no está conciliada." };
    const r = await deshacerLinea(c.supabase, c.tiendas, l.id, m, c.quien);
    if ("error" in r) return r;
    await auditar("desconciliar_cobro", l.id, `${plata(l.monto)} del ${l.fecha}, ${r.pedidos} ${r.pedidos === 1 ? "pedido vuelve" : "pedidos vuelven"} a «no acreditado»: ${m}`);
    return r;
  } catch (e) {
    return falla(e, "No se pudo desconciliar.");
  }
}

/** Deja que el cruce vuelva a mirar una línea que se desconcilió a mano. */
export async function volverACruzarCobro(lineaId: string): Promise<Falla | { ok: true }> {
  const c = await entrar();
  if ("error" in c) return c;
  try {
    const l = await lineaDe(c, lineaId);
    if (!l) return { error: NO_ESTA };
    await debe(c.supabase.from("cob_lineas").update({ no_cruzar: false }).eq("linea_id", l.id).eq("estado", "por_revisar"));
    return { ok: true };
  } catch (e) {
    return falla(e, "No se pudo volver a cruzar.");
  }
}

/** Plata de Nuvo que entró en Banco General: la persona dice cuál de las dos tiendas de esa cuenta se la debe. */
export async function elegirDeudoraCobro(lineaId: string, tiendaId: string): Promise<Falla | { ok: true }> {
  const c = await entrar();
  if ("error" in c) return c;
  try {
    const l = await lineaDe(c, lineaId);
    if (!l?.propia || l.propia.estado !== "conciliado") return { error: NO_ESTA };
    const deudor = c.tiendas.find((t) => t.id === tiendaId);
    const aviso = (l.propia.avisos ?? []).find((a) => a.startsWith(AVISO_AJENA));
    if (!deudor || !aviso || aviso.endsWith(` de ${deudor.nombre}`)) return { error: "Elige la tienda que debe el dinero." };
    await elegirDeudora(c.supabase, l.id, l.cuenta.clave, c.tiendas, deudor.id, c.quien);
    await auditar("deuda_entre_tiendas_cobro", l.id, `${deudor.nombre} debe${aviso.slice(AVISO_AJENA.length + 1)}`);
    return { ok: true };
  } catch (e) {
    return falla(e, "No se pudo anotar la deuda.");
  }
}

/** Una transacción de Yappy o MiPOS sin pedido: la persona dice de cuál es, o de cuáles si el cliente pagó varios de una vez (30 dic 2026). */
export async function asignarPedidosCobro(cobroId: string, pedidos: string, motivo: string, como: ComoDiferencia | null): Promise<Falla | { diferencia: number } | { ok: true }> {
  const c = await entrar();
  if ("error" in c) return c;
  const m = motivoDe(motivo);
  if (!observacionEscrita(m)) return { error: FALTA_OBSERVACION };
  try {
    const libre = await destinoDe(c, { cobro: cobroId });
    if ("error" in libre) return libre;
    const x = (await transaccionDe(c, cobroId))!;
    const l = await lineaDe(c, x.lineaId);
    if (!l) return { error: NO_ESTA };
    const os = await pedidosDeTexto(c, String(pedidos ?? "").slice(0, 2000));
    if ("error" in os) return os;
    const mezcla = mezclaDeTiendas(os.map((o) => o.tienda));
    if (mezcla) return { error: mezcla };
    const reparto = repartirEntrada(os, x.monto, esComoDiferencia(como) ? como : null, x.id);
    if (!("pedidos" in reparto)) return reparto;
    // Un cobro que paga varios pedidos los paga completos: con otra suma, alguno no está pagado.
    if (reparto.ajuste && os.length > 1) return { error: `Los pedidos suman ${plata(x.monto - reparto.ajuste)} y entró ${plata(x.monto)}. Con varios pedidos, la suma tiene que dar lo que entró.` };
    const quedo = await agregarPedidos(c.supabase, l.id, l.cuenta.clave, reparto.pedidos, c.tiendas, c.quien, m);
    if (!quedo) return { error: "El depósito de esa transacción ya no está conciliado. Actualiza la página." };
    await ponerAlDia(c.supabase, c.tiendas, c.cuentas);
    await auditar("asignar_pedido_cobro", l.id, `${x.de} ${x.referencia} de ${plata(x.monto)} a ${os.map((o) => `#${o.numero}`).join(", ")}${reparto.detalle}: ${m}`);
    return { ok: true };
  } catch (e) {
    return falla(e, "No se pudo asignar el pedido.");
  }
}

/** El pago de un pedido de estas tiendas. */
async function pagoDe(c: Contexto, id: unknown) {
  if (!UUID.test(String(id))) return null;
  const { data, error } = await c.supabase.from("cob_pedidos").select("id, orden_id, linea_id, numero, esperado, cobrado, propina, propina_semana, parcial, ven_ordenes!orden_id(cierre_mes)").eq("id", String(id)).in("unidad_id", c.tiendas.map((t) => t.id)).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}
const NO_PAGO = "Ese pago ya no está. Actualiza la página.";

/** Un pago ya conciliado por más de lo que vale el pedido: lo de más es la propina del repartidor, o deja de serlo (31 dic 2026, pedido de María José). */
export async function marcarPropinaCobro(pagoId: string, esPropina: boolean): Promise<Falla | { ok: true }> {
  const c = await entrar();
  if ("error" in c) return c;
  try {
    const p = await pagoDe(c, pagoId);
    if (!p) return { error: NO_PAGO };
    const l = await lineaDe(c, p.linea_id);
    if (!l) return { error: NO_ESTA };
    const entro = (centavos(Number(p.cobrado)) + centavos(Number(p.propina))) / 100;
    const otros = (await pagosPorPedido(c.supabase, [p.orden_id as string])).get(p.orden_id as string)!.suma - Number(p.cobrado);
    const propina = esPropina ? separarPropina(entro, faltaDelPedido(Number(p.esperado), otros)).propina : 0;
    if (esPropina && propina < MINIMO_PROPINA) return { error: "Ese pago no trae propina: lo de más es redondeo." };
    if (propina === Number(p.propina)) return { ok: true };
    // Lo que ya estaba en el pago semanal del repartidor sale de ahí primero.
    if (p.propina_semana) await quitarPropina(c.supabase, p.id as string);
    const { data: quedo, error } = await c.supabase.rpc("cob_marcar_propina", { p_pago: p.id, p_propina: propina });
    if (error) throw new Error(error.message);
    if (!quedo) return { error: NO_PAGO };
    await ponerAlDia(c.supabase, c.tiendas, c.cuentas);
    await auditar("propina_cobro", l.id, esPropina ? `#${p.numero}: ${plata(propina)} de los ${plata(entro)} que entraron son propina del repartidor` : `#${p.numero}: los ${plata(Number(p.propina))} de más ya no son propina`);
    return { ok: true };
  } catch (e) {
    return falla(e, "No se pudo guardar la propina.");
  }
}

/** Da por completo un pedido con «Pago incompleto»: el resto no va a entrar. */
export async function cerrarPagoIncompleto(pagoId: string, motivo: string): Promise<Falla | { ok: true }> {
  const c = await entrar();
  if ("error" in c) return c;
  const m = motivoDe(motivo);
  if (!m) return { error: FALTA_MOTIVO };
  try {
    const p = await pagoDe(c, pagoId);
    if (!p) return { error: NO_PAGO };
    const falta = faltaDelPedido(Number(p.esperado), (await pagosPorPedido(c.supabase, [p.orden_id as string])).get(p.orden_id as string)!.suma);
    const { data: quedo, error } = await c.supabase.rpc("cob_cerrar_incompleto", { p_orden: p.orden_id, p_motivo: m, p_nombre: c.quien.nombre });
    if (error) throw new Error(error.message);
    if (!quedo) return { error: "Ese pedido ya no tiene el pago incompleto. Actualiza la página." };
    await auditar("cerrar_pago_incompleto_cobro", p.linea_id as string, `#${p.numero} se acepta con ${plata(falta)} menos: ${m}`);
    return { ok: true };
  } catch (e) {
    return falla(e, "No se pudo guardar.");
  }
}

/** Deshace una sola transacción: sus pedidos vuelven a «no acreditado» y el resto de su depósito sigue igual. */
export async function desconciliarTransaccionCobro(cobroId: string, motivo: string): Promise<Falla | { pedidos: number; pagados: string[] }> {
  const c = await entrar();
  if ("error" in c) return c;
  const m = motivoDe(motivo);
  if (!m) return { error: FALTA_MOTIVO };
  try {
    // Antes de tocar Shopify: sin la migración no habría cómo terminar.
    const { error } = await c.supabase.from("conc_fuentes_cobro").select("no_cruzar").limit(1);
    if (error) return { error: "Falta correr la migración 1264 en Supabase." };
    const x = await transaccionDe(c, cobroId);
    if (!x) return { error: NO_COBRO };
    const l = x.lineaId ? await lineaDe(c, x.lineaId) : null;
    if (!l) return { error: NO_ESTA };
    const { data: suyos } = await c.supabase.from("cob_pedidos").select("orden_id").eq("cobro_id", x.id).limit(1);
    if (!suyos?.length) return { error: "Esa transacción no tiene pedidos." };
    const r = await deshacerLinea(c.supabase, c.tiendas, l.id, m, c.quien, { id: x.id, cuenta: l.cuenta.clave });
    if ("error" in r) return r;
    await auditar("desconciliar_cobro", l.id, `${x.de} ${x.referencia} de ${plata(x.monto)}, ${r.pedidos} ${r.pedidos === 1 ? "pedido vuelve" : "pedidos vuelven"} a «no acreditado»: ${m}`);
    return r;
  } catch (e) {
    return falla(e, "No se pudo desconciliar.");
  }
}

/** Una observación del depósito de un pedido, con quién la resuelve. Se sigue en la Reportería. */
export async function observarCobro(lineaId: string, pedido: string, responsable: string, texto: string): Promise<Falla | { ok: true }> {
  const c = await entrar();
  if ("error" in c) return c;
  const t = String(texto ?? "").trim().slice(0, 1000);
  if (!esResponsable(responsable)) return { error: "Elige el responsable." };
  if (t.length < 3) return { error: "Escribe la observación." };
  try {
    const l = await lineaDe(c, lineaId);
    if (!l) return { error: NO_ESTA };
    const os = await pedidosDeTexto(c, String(pedido ?? "").slice(0, 200), false);
    if ("error" in os) return os;
    await debe(c.supabase.from("rep_observaciones").insert({ orden_id: os[0].id, sobre: "deposito", responsable, texto: `${t} (depósito de ${plata(l.monto)} del ${l.fecha}, ${l.cuenta.nombre})`, creado_por: c.quien.id, creado_por_nombre: c.quien.nombre }));
    return { ok: true };
  } catch (e) {
    return falla(e, "No se pudo guardar la observación.");
  }
}

/** «No encuentro el dinero» de un pago por adelantado: el pedido sigue en espera y el asesor que lo marcó recibe la pregunta (27 dic 2026). */
export async function noAparecePago(ordenId: string, nota: string): Promise<Falla | { ok: true }> {
  const c = await entrar();
  if ("error" in c) return c;
  if (!UUID.test(String(ordenId))) return { error: "Pedido no válido." };
  try {
    const { data } = await c.supabase.from("ven_ordenes").select(`id, numero, unidad_id, ${COLUMNAS_PAGO}`).eq("id", ordenId).in("unidad_id", c.tiendas.map((t) => t.id)).maybeSingle();
    const o = data as unknown as (PagoDePedido & { id: string; numero: string; unidad_id: string }) | null;
    if (!o || !esperaPago(o)) return { error: "Ese pedido ya no está esperando su pago. Actualiza la página." };
    const texto = textoNoAparece(motivoDe(nota));
    // Una pregunta nueva reemplaza a la anterior.
    await cerrarNoAparece(c.supabase, o.id, c.quien.nombre);
    await debe(c.supabase.from("rep_observaciones").insert({ orden_id: o.id, sobre: "deposito", responsable: "atc", texto, creado_por: c.quien.id, creado_por_nombre: c.quien.nombre }));
    await avisarAlAsesor(c.supabase, { ordenId: o.id, numero: String(o.numero), tienda: c.tiendas.find((t) => t.id === o.unidad_id)!.nombre }, texto, c.quien);
    await registrarAuditoria({ accion: "pago_adelantado_no_aparece", entidad: "ven_ordenes", entidadId: o.id, detalle: `${o.numero}: Conciliación no encuentra el pago por adelantado` });
    return { ok: true };
  } catch (e) {
    return falla(e, "No se pudo guardar la pregunta.");
  }
}

/** La dirección temporal de un comprobante. Basta poder ver la pantalla. */
export async function verComprobanteCobro(id: string): Promise<Falla | { url: string; esPdf: boolean }> {
  const supabase = createServiceClient();
  const { tiendas } = await tiendasYCuentas(supabase);
  const a = await exigirAcceso({ modulo: MODULO_COBROS, unidades: tiendas.length ? tiendas.map((t) => t.id) : [null] });
  if (a.error !== undefined) return { error: a.error };
  // Las cuentas y las tiendas son de Panamá: igual que la página.
  if (!puedeVerPais(a.usuario.paisesPermitidos, "PA")) return { error: SIN_ACCESO_PAIS };
  if (!UUID.test(String(id))) return { error: "Comprobante no válido." };
  try {
    const { data } = await supabase.from("cob_comprobantes").select("fuente").eq("id", id).maybeSingle();
    const r = data ? await abrirComprobante(supabase, data.fuente) : null;
    return r ?? { error: "No se pudo abrir el comprobante." };
  } catch (e) {
    return falla(e, "No se pudo abrir el comprobante.");
  }
}

export async function releerComprobanteCobro(id: string): Promise<Falla | { ok: true }> {
  const c = await entrar();
  if ("error" in c) return c;
  if (!UUID.test(String(id))) return { error: "Comprobante no válido." };
  try {
    await reintentarComprobante(c.supabase, id);
    return { ok: true };
  } catch (e) {
    return falla(e, "No se pudo volver a leer.");
  }
}
