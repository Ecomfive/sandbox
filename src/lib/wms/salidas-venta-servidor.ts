// Solo servidor (usa la clave de servicio que le pasan); sin `server-only` para poder correrlo también desde los scripts de sincronización.

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { aplicarEnBodega } from "@/lib/ventas/stock";
import { WMS_ACTIVO_DESDE } from "./wms-activo";
import {
  FASES_QUE_SALIERON,
  basesDeConteo,
  combosSinComponentes,
  cuantoVuelve,
  detalleDeReparticion,
  diaPanama,
  planificarOrden,
  planificarReserva,
  repartirEnProductos,
  salidaDe,
  salidaFisica,
  salioEnReparto,
  esViajeDeCambio,
  separarPorConteo,
  REFERENCIAS_DE_CONTEO,
  ultimoConteoPorProducto,
  type AsignacionOrden,
  type Componente,
  type MovimientoDeConteo,
  type LineaConciliar,
  type ProductoMaestro,
  type UnidadProducto,
} from "./salidas-venta";
import { guiasPorOrdenes } from "@/lib/tienda/guias-de-ordenes";
import { guiaDiceQueSalio, type GuiaTransito } from "./en-transito";

// Conciliador de salidas por venta (21 dic 2026). Los pedidos cambian de fase por muchos caminos (el botón del sistema, Monday, Servientrega,
// Drop, Shopify), y no todos pasan por `moverFase`. Este recorrido es la red de seguridad: mira lo que ya salió de cada tienda con bodega y
// deja el inventario al día. Se puede correr cuantas veces haga falta: lo ya descontado no se vuelve a tocar.

export interface TiendaConBodega {
  unidadId: string;
  nombre: string;
  bodegaId: string;
  bodega: string;
  desde: string;
  modo: "sombra" | "activo";
}

export interface ResumenConciliacion {
  descontadas: number;
  simuladas: number;
  reservadas: number;
  liberadas: number;
  conProblema: number;
  errores: string[];
}

const VACIO = (): ResumenConciliacion => ({ descontadas: 0, simuladas: 0, reservadas: 0, liberadas: 0, conProblema: 0, errores: [] });
const trozos = <T,>(l: T[], n: number): T[][] => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));
const DIA = /^\d{4}-\d{2}-\d{2}$/;

/** Las tiendas que ya tienen bodega en el WMS. Antes de la migración 1063 no hay ninguna. */
export async function tiendasConBodega(supabase: SupabaseClient): Promise<TiendaConBodega[]> {
  const { data, error } = await supabase.from("wms_tienda_bodega").select("unidad_id, bodega_id, desde, modo, fin_unidades(nombre), wms_bodegas(nombre)");
  if (error || !data) return [];
  return (data as unknown as { unidad_id: string; bodega_id: string; desde: string; modo: string; fin_unidades: { nombre: string } | null; wms_bodegas: { nombre: string } | null }[])
    .filter((t) => DIA.test(String(t.desde)))
    .map((t) => ({ unidadId: t.unidad_id, nombre: t.fin_unidades?.nombre ?? "Tienda", bodegaId: t.bodega_id, bodega: t.wms_bodegas?.nombre ?? "Bodega", desde: String(t.desde), modo: t.modo === "activo" ? "activo" : "sombra" }));
}

interface FilaOrden {
  id: string;
  numero: string;
  fase: string | null;
  stock_reservado: boolean | null;
  stock_descontado: boolean | null;
  despachada_en: string | null;
  entregada_en: string | null;
  fecha_envio: string | null;
  fecha: string | null;
}

const COLUMNAS = "id, numero, fase, stock_reservado, stock_descontado, despachada_en, entregada_en, fecha_envio, fecha";

export async function lineasDe(supabase: SupabaseClient, ids: string[]): Promise<Map<string, LineaConciliar[]>> {
  const por = new Map<string, LineaConciliar[]>();
  for (const parte of trozos(ids, 100)) {
    const { data } = await supabase.from("ven_orden_lineas").select("orden_id, producto, sku, sku_maestro_id, cantidad").in("orden_id", parte).eq("es_servicio", false);
    for (const l of (data ?? []) as { orden_id: string; producto: string | null; sku: string | null; sku_maestro_id: string | null; cantidad: number | string }[]) {
      const lista = por.get(l.orden_id) ?? [];
      lista.push({ producto: l.producto, sku: l.sku?.trim() || null, skuMaestroId: l.sku_maestro_id, cantidad: Math.max(1, Math.round(Number(l.cantidad) || 1)) });
      por.set(l.orden_id, lista);
    }
  }
  return por;
}

/** Lo que hace falta saber de los productos de unos pedidos: qué son, de qué se componen los combos y cuándo se contó cada uno en la bodega. */
interface Contexto {
  maestros: Map<string, ProductoMaestro>;
  componentes: Map<string, Componente[]>;
  /** Último día (Panamá) en que se contó cada producto en la bodega; sin entrada = nunca contado. */
  baseConteo: Map<string, string>;
}

/** Qué son los productos de unas líneas (y de los componentes de sus combos). */
export async function cargarProductos(supabase: SupabaseClient, lineas: LineaConciliar[]): Promise<{ maestros: Map<string, ProductoMaestro>; componentes: Map<string, Componente[]> }> {
  const maestros = new Map<string, ProductoMaestro>();
  const componentes = new Map<string, Componente[]>();
  const traerMaestros = async (ids: string[]) => {
    for (const parte of trozos(ids.filter((i) => !maestros.has(i)), 80)) {
      const { data } = await supabase.from("skus_maestros").select("id, codigo, nombre, tipo").in("id", parte);
      for (const m of (data ?? []) as ProductoMaestro[]) maestros.set(m.id, m);
    }
  };
  await traerMaestros([...new Set(lineas.map((l) => l.skuMaestroId).filter((x): x is string => !!x))]);
  const combos = [...maestros.values()].filter((m) => m.tipo === "combo").map((m) => m.id);
  for (const parte of trozos(combos, 80)) {
    const { data } = await supabase.from("sku_maestro_componentes").select("combo_id, componente_id, cantidad").in("combo_id", parte);
    for (const c of (data ?? []) as { combo_id: string; componente_id: string; cantidad: number | string }[]) {
      const lista = componentes.get(c.combo_id) ?? [];
      lista.push({ componenteId: c.componente_id, cantidad: Math.max(1, Math.round(Number(c.cantidad) || 1)) });
      componentes.set(c.combo_id, lista);
    }
  }
  await traerMaestros([...componentes.values()].flat().map((c) => c.componenteId));
  return { maestros, componentes };
}

async function cargarContexto(supabase: SupabaseClient, bodegaId: string, lineas: LineaConciliar[]): Promise<Contexto> {
  const { maestros, componentes } = await cargarProductos(supabase, lineas);
  const productos = [...new Set([...maestros.values()].filter((m) => m.tipo !== "combo").map((m) => m.id))];
  const baseConteo = new Map<string, string>();
  for (const parte of trozos(productos, 60)) {
    // El último conteo de cada producto en la bodega (`wms_ultimo_conteo`, migración 1217): el del Levantamiento (también el que coincide con el sistema y no deja movimiento) y los de «Corregir stock»
    // y «¿Cuánto hay?». Es lo mismo que muestran las etiquetas «WMS» de Inventario y Producto.
    const { data: ultimos, error: eUltimos } = await supabase.rpc("wms_ultimo_conteo", { p_bodegas: [bodegaId], p_skus: parte });
    if (!eUltimos) {
      for (const f of (ultimos ?? []) as { sku_maestro_id: string; creado_en: string }[]) {
        const dia = diaPanama(f.creado_en);
        const antes = baseConteo.get(f.sku_maestro_id);
        if (dia && (!antes || dia > antes)) baseConteo.set(f.sku_maestro_id, dia);
      }
      continue;
    }
    // Antes de la migración 1217: solo los movimientos.
    // Los conteos del Levantamiento y los que se hacen con «Corregir stock» o respondiendo «¿Cuánto hay?» (23 dic 2026): el último de cada producto es su base.
    const columnas = "sku_maestro_id, creado_en, origen, tipo, referencia";
    const [delLevantamiento, correcciones] = await Promise.all([
      traerTodasLasFilas<MovimientoDeConteo>((a, b) =>
        supabase.from("wms_movimientos").select(columnas).eq("bodega_id", bodegaId).eq("origen", "conteo").in("sku_maestro_id", parte).order("creado_en", { ascending: false }).range(a, b),
      ),
      traerTodasLasFilas<MovimientoDeConteo>((a, b) =>
        supabase.from("wms_movimientos").select(columnas).eq("bodega_id", bodegaId).eq("origen", "manual").eq("tipo", "ajuste").in("referencia", REFERENCIAS_DE_CONTEO).in("sku_maestro_id", parte).order("creado_en", { ascending: false }).range(a, b),
      ),
    ]);
    for (const [id, dia] of ultimoConteoPorProducto([...delLevantamiento, ...correcciones])) baseConteo.set(id, dia);
  }
  return { maestros, componentes, baseConteo };
}

/** Aplica una fase a cada producto de la lista (por su código, ya sin combos). Devuelve cuántos movimientos alcanzó a hacer (reserva o despacho) y el primer error. */
async function aplicarUnidades(supabase: SupabaseClient, bodegaId: string, numero: string, unidades: UnidadProducto[], maestros: Map<string, ProductoMaestro>, fases: ("reserva" | "liberacion" | "despacho")[]): Promise<{ movidos: number; error: string | null }> {
  let movidos = 0;
  for (const u of unidades) {
    const codigo = maestros.get(u.productoId)?.codigo;
    if (!codigo) return { movidos, error: "Producto sin código en el sistema" };
    for (const fase of fases) {
      const { error } = await supabase.rpc("wms_aplicar_venta", { p_codigo: codigo, p_cantidad: u.cantidad, p_bodega: bodegaId, p_fase: fase, p_origen: "pedido", p_referencia: `Shopify ${numero}` });
      if (error) return { movidos, error: `Inventario (${codigo}): ${error.message.replace(/^.*?exception:\s*/i, "")}` };
      movidos++;
    }
  }
  return { movidos, error: null };
}

interface LecturaDeSalida {
  orden_id: string;
  tipo: string;
  leido_en: string;
  recogido_en?: string | null;
}

/** Lee con `recibido_bodega_en` («Recibido en bodega», migración 1251) y, si la columna todavía no existe, sin ella. */
async function conRecibido<T>(leer: (columna: string) => Promise<T>): Promise<T> {
  try {
    return await leer(", recibido_bodega_en");
  } catch (e) {
    if (!/recibido_bodega_en/.test(String((e as { message?: string })?.message ?? e))) throw e;
    return leer("");
  }
}

/** Las asignaciones de Servientrega y los «No salió» desde el corte. Sin la migración 1250 (no hay `recogido_en`), se leen sin la recogida. */
async function lecturasDesde(supabase: SupabaseClient, corte: string): Promise<LecturaDeSalida[]> {
  const inicio = `${corte}T05:00:00Z`;
  const leer = (columnas: string, filtro: string) =>
    traerTodasLasFilas<LecturaDeSalida>((a, b) =>
      supabase.from("despacho_pistoleo").select(columnas).in("tipo", ["asignacion_servientrega", "no_salio"]).or(filtro).is("anulado_en", null).not("orden_id", "is", null).order("leido_en").order("id").range(a, b) as unknown as PromiseLike<{ data: LecturaDeSalida[] | null; error: { message: string } | null }>,
    );
  try {
    return await leer("orden_id, tipo, leido_en, recogido_en", `leido_en.gte.${inicio},recogido_en.gte.${inicio}`);
  } catch (e) {
    if (!/recogido_en/.test(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e))) throw e;
    return leer("orden_id, tipo, leido_en", `leido_en.gte.${inicio}`);
  }
}

interface FilaPerdida {
  item_id: string;
  orden_id: string | null;
  otras_ordenes?: string[] | null;
  fecha_despacho: string;
  falta_en?: string | null;
  recibido_bodega_en?: string | null;
}

/**
 * Las filas de reparto cuyo paquete se perdió con el delivery (ficha «Falta un paquete», migración 1253); con `ordenId`, solo las de ese pedido. Las archivadas
 * cuentan: la unidad no apareció. Si después llega a bodega, deja de estar perdida. Sin la migración no hay ninguna.
 */
async function filasPerdidas(supabase: SupabaseClient, ordenId?: string): Promise<FilaPerdida[]> {
  try {
    const filas = await traerTodasLasFilas<FilaPerdida>((a, b) => {
      const q = supabase.from("mon_despachos").select("item_id, orden_id, otras_ordenes, fecha_despacho, falta_en, recibido_bodega_en").eq("falta_paquete", "perdido");
      return (ordenId ? q.or(filasDe(ordenId)) : q).order("item_id").range(a, b) as unknown as PromiseLike<{ data: FilaPerdida[] | null; error: { message: string } | null }>;
    });
    return filas.filter((f) => !f.recibido_bodega_en);
  } catch (e) {
    if (/falta_paquete|recibido_bodega_en/.test(String((e as { message?: string })?.message ?? e))) return [];
    throw e;
  }
}

/** Por pedido, el día del primer viaje en que se perdió: lo que salga después es un reemplazo. Si a esa fila la mueven a otro día, vale el día en que se marcó perdida. */
function diaPerdido(filas: FilaPerdida[]): Map<string, string> {
  const por = new Map<string, string>();
  for (const f of filas) {
    const marcada = diaPanama(f.falta_en);
    const dia = marcada && marcada < f.fecha_despacho ? marcada : f.fecha_despacho;
    for (const id of [f.orden_id, ...(f.otras_ordenes ?? [])]) {
      if (!id) continue;
      const antes = por.get(id);
      if (!antes || dia < antes) por.set(id, dia);
    }
  }
  return por;
}

/**
 * Lo que dicen el reparto y Servientrega de los pedidos desde el corte: con delivery o guía (asignado), cargado o recogido (salió) y «No salió». Las filas archivadas
 * (quitadas), las canceladas y las de cambios, retiros o complementos no cuentan.
 */
export async function asignacionesDesde(supabase: SupabaseClient, corte: string): Promise<Map<string, AsignacionOrden>> {
  const hoy = diaPanama(new Date().toISOString());
  const por = new Map<string, AsignacionOrden>();
  const de = (id: string) => {
    let a = por.get(id);
    if (!a) por.set(id, (a = { deliveryDias: [], guiaEn: null, noSalioEn: null, salioEn: null }));
    return a;
  };
  // Vale el último viaje: un paquete que vuelve y sale otra vez está en el estante entre los dos, y un conteo de esos días lo encontró.
  const salio = (a: AsignacionOrden, cuando: string) => {
    if (!a.salioEn || (diaPanama(cuando) ?? "") > (diaPanama(a.salioEn) ?? "")) a.salioEn = cuando;
  };
  type Fila = { orden_id: string | null; otras_ordenes?: string[] | null; fecha_despacho: string; estado: string | null; forma_pago: string | null; recibido_bodega_en?: string | null };
  const filas = await conRecibido((recibido) =>
    traerTodasLasFilas<Fila>((a, b) =>
      supabase
        .from("mon_despachos")
        .select(`orden_id, otras_ordenes, fecha_despacho, estado, forma_pago${recibido}`)
        .eq("clase", "ciudad")
        .is("archivado_en", null)
        .gte("fecha_despacho", corte)
        .not("courier", "is", null)
        .neq("estado_grupo", "cancelado")
        .order("item_id")
        .range(a, b) as unknown as PromiseLike<{ data: Fila[] | null; error: { message: string } | null }>,
    ),
  );
  // El viaje de un reemplazo (después de una pérdida) no es «la salida del pedido»: se descuenta aparte, en `descontarReemplazos`.
  const perdido = diaPerdido(await filasPerdidas(supabase));
  for (const f of filas) {
    if (esViajeDeCambio(f.forma_pago)) continue;
    for (const id of [f.orden_id, ...(f.otras_ordenes ?? [])]) {
      if (!id) continue;
      const a = de(id);
      a.deliveryDias.push(f.fecha_despacho);
      if (f.recibido_bodega_en) a.recibido = true;
      const dePerdida = perdido.get(id);
      if (salioEnReparto(f, hoy) && !(dePerdida && f.fecha_despacho > dePerdida)) salio(a, f.fecha_despacho);
    }
  }
  // Vienen de la más vieja a la más nueva: se queda la última de cada clase.
  for (const l of await lecturasDesde(supabase, corte)) {
    if (l.tipo === "no_salio") de(l.orden_id).noSalioEn = l.leido_en;
    else {
      const a = de(l.orden_id);
      a.guiaEn = l.leido_en;
      if (l.recogido_en) salio(a, l.recogido_en);
    }
  }
  return por;
}

/** Mueve la reserva de todas las unidades de un pedido, todo o nada: si una falla, deshace las anteriores. */
async function moverReserva(supabase: SupabaseClient, bodegaId: string, numero: string, unidades: UnidadProducto[], maestros: Map<string, ProductoMaestro>, fase: "reserva" | "liberacion"): Promise<string | null> {
  const hechas: UnidadProducto[] = [];
  for (const u of unidades) {
    const res = await aplicarUnidades(supabase, bodegaId, numero, [u], maestros, [fase]);
    if (res.error) {
      await aplicarUnidades(supabase, bodegaId, numero, hechas, maestros, [fase === "reserva" ? "liberacion" : "reserva"]);
      return res.error;
    }
    hechas.push(u);
  }
  return null;
}

/**
 * Aparta lo de los pedidos asignados que todavía no salieron y suelta lo de los que se anularon con «No salió». Solo aparta si TODOS los productos del pedido tienen un conteo
 * que enciende el WMS, para que al despachar o cancelar se sepa exactamente qué estaba apartado. No toca el físico.
 */
async function reservarAsignados(supabase: SupabaseClient, t: TiendaConBodega, corte: string, asignaciones: Map<string, AsignacionOrden>, r: ResumenConciliacion): Promise<void> {
  const ordenes: FilaOrden[] = [];
  for (const parte of trozos([...asignaciones.keys()], 80)) {
    const { data, error } = await supabase.from("ven_ordenes").select(COLUMNAS).eq("unidad_id", t.unidadId).in("fase", ["por_confirmar", "confirmada", "despachada", "devuelta"]).eq("stock_descontado", false).in("id", parte);
    if (error) throw new Error(error.message);
    ordenes.push(...((data ?? []) as unknown as FilaOrden[]));
  }
  const planes = ordenes
    .map((o) => ({ o, plan: planificarReserva({ fase: o.fase, stockReservado: !!o.stock_reservado, stockDescontado: !!o.stock_descontado }, asignaciones.get(o.id)!, corte) }))
    .filter((x) => x.plan !== "nada");
  if (!planes.length) return;
  const lineas = await lineasDe(supabase, planes.map((x) => x.o.id));
  const ctx = await cargarContexto(supabase, t.bodegaId, planes.flatMap((x) => lineas.get(x.o.id) ?? []));
  const bases = basesDeConteo(ctx.baseConteo, t.desde, WMS_ACTIVO_DESDE).descontar;
  for (const { o, plan } of planes) {
    // Un rechazado desarmado: se suelta lo que de verdad tiene apartado, no todo el pedido.
    if (o.fase === "devuelta") {
      const s = await soltarApartado(supabase, o.id);
      if (s.error) r.errores.push(`${o.numero}: ${s.error}`);
      else r.liberadas++;
      continue;
    }
    const ls = lineas.get(o.id) ?? [];
    // Una línea sin producto o un combo sin componentes se reporta al despachar; aquí solo no se aparta.
    if (!ls.length || ls.some((l) => !l.skuMaestroId) || combosSinComponentes(ls, ctx.maestros, ctx.componentes).length) continue;
    const unidades = repartirEnProductos(ls, ctx.maestros, ctx.componentes);
    if (plan === "reservar" && !unidades.every((u) => bases.has(u.productoId))) continue;
    const reservar = plan === "reservar";
    const { data: reclamado } = await supabase.from("ven_ordenes").update({ stock_reservado: reservar }).eq("id", o.id).eq("stock_reservado", !reservar).eq("stock_descontado", false).select("id");
    if (!reclamado?.length) continue;
    const e = await moverReserva(supabase, t.bodegaId, o.numero, unidades, ctx.maestros, reservar ? "reserva" : "liberacion");
    if (e) {
      await supabase.from("ven_ordenes").update({ stock_reservado: !reservar }).eq("id", o.id);
      r.errores.push(`${o.numero}: ${e}`);
      continue;
    }
    if (reservar) r.reservadas++;
    else r.liberadas++;
  }
}

async function conciliarTienda(supabase: SupabaseClient, t: TiendaConBodega, r: ResumenConciliacion): Promise<void> {
  // Con el WMS apagado no se aparta nada. Encendido, lo asignado desde ese día queda reservado hasta que sale.
  const senales = await asignacionesDesde(supabase, t.desde);
  if (WMS_ACTIVO_DESDE !== null) await reservarAsignados(supabase, t, WMS_ACTIVO_DESDE > t.desde ? WMS_ACTIVO_DESDE : t.desde, senales, r);
  // Los que salieron desde el corte y todavía no descontaron (cargados, recogidos, entregados o devueltos), y los cancelados que habían reservado.
  const entregados = await traerTodasLasFilas<FilaOrden>((a, b) =>
    supabase
      .from("ven_ordenes")
      .select(COLUMNAS)
      .eq("unidad_id", t.unidadId)
      .in("fase", [...FASES_QUE_SALIERON])
      .eq("stock_descontado", false)
      .or(`despachada_en.gte.${t.desde},entregada_en.gte.${t.desde},fecha_envio.gte.${t.desde},fecha.gte.${t.desde}`)
      .order("id")
      .range(a, b),
  );
  // Lo apartado se suelta siempre, esté la tienda en «sombra» o no: si hay reserva es porque se movió de verdad.
  const canceladas = await traerTodasLasFilas<FilaOrden>((a, b) => supabase.from("ven_ordenes").select(COLUMNAS).eq("unidad_id", t.unidadId).eq("fase", "cancelada").eq("stock_reservado", true).eq("stock_descontado", false).order("id").range(a, b));
  const enLaCalle: FilaOrden[] = [];
  const yaEstan = new Set(entregados.map((o) => o.id));
  for (const parte of trozos([...senales].filter(([id, a]) => a.salioEn && !yaEstan.has(id)).map(([id]) => id), 80)) {
    const { data, error } = await supabase.from("ven_ordenes").select(COLUMNAS).eq("unidad_id", t.unidadId).neq("fase", "cancelada").eq("stock_descontado", false).in("id", parte);
    if (error) throw new Error(error.message);
    enLaCalle.push(...((data ?? []) as unknown as FilaOrden[]));
  }
  const ordenes = [...entregados, ...enLaCalle, ...canceladas];
  if (!ordenes.length) return;
  // Un devuelto sin carga ni recogida marcada igual salió si el historial de su guía muestra que Servientrega lo tuvo.
  const porGuia = await enviadasConServientrega(supabase, ordenes.filter((o) => o.fase === "devuelta" && !senales.get(o.id)?.salioEn).map((o) => o.id));
  const salidaDePedido = (o: FilaOrden) => salidaFisica(o, senales.get(o.id)?.salioEn ?? (porGuia.has(o.id) ? salidaDe(o) : null));
  const lineas = await lineasDe(supabase, ordenes.map((o) => o.id));
  const control: { orden_id: string; unidad_id: string; estado: string; detalle: string | null; lineas: number; revisada_en: string }[] = [];
  const ahora = new Date().toISOString();
  // Para juzgar cada producto por su último conteo hay que saber qué son y cuándo se contaron: se carga una vez por tienda.
  const aDespachar = ordenes.filter((o) => planificarOrden({ fase: o.fase, stockReservado: !!o.stock_reservado, stockDescontado: !!o.stock_descontado, salidaEn: salidaDePedido(o), lineas: lineas.get(o.id) ?? [] }, t.desde).accion === "despachar");
  const ctx = aDespachar.length ? await cargarContexto(supabase, t.bodegaId, aDespachar.flatMap((o) => lineas.get(o.id) ?? [])) : null;
  const nombreDe = (id: string) => ctx?.maestros.get(id)?.nombre ?? ctx?.maestros.get(id)?.codigo ?? "producto";
  const bases = ctx ? basesDeConteo(ctx.baseConteo, t.desde, WMS_ACTIVO_DESDE) : null;

  for (const o of ordenes) {
    const ls = lineas.get(o.id) ?? [];
    const plan = planificarOrden({ fase: o.fase, stockReservado: !!o.stock_reservado, stockDescontado: !!o.stock_descontado, salidaEn: salidaDePedido(o), lineas: ls }, t.desde);
    if (plan.accion === "nada") continue;
    const fila = (estado: string, detalle: string | null) => control.push({ orden_id: o.id, unidad_id: t.unidadId, estado, detalle, lineas: ls.length, revisada_en: ahora });

    if (plan.accion === "problema") {
      r.conProblema++;
      fila("con_problema", plan.detalle);
      continue;
    }
    // Cada producto parte de su último conteo: solo se descuenta lo que salió después de contarlo.
    const unidades = plan.accion === "despachar" && ctx ? repartirEnProductos(ls, ctx.maestros, ctx.componentes) : null;
    const dia = diaPanama(salidaDePedido(o)) ?? "";
    const rep = unidades && bases ? separarPorConteo(unidades, dia, bases.descontar) : null;
    // Con el descuento apagado, el detalle compara igual desde el corte de la tienda (la «sombra» sigue diciendo qué se descontaría).
    const repAnotado = unidades && bases ? separarPorConteo(unidades, dia, bases.anotar) : null;
    const sinPartes = plan.accion === "despachar" && ctx ? combosSinComponentes(ls, ctx.maestros, ctx.componentes) : [];
    if (sinPartes.length) {
      r.conProblema++;
      fila("con_problema", `Combo sin componentes: ${sinPartes.slice(0, 3).join(", ")}`);
      continue;
    }
    const detalleConteo = repAnotado ? detalleDeReparticion(repAnotado, nombreDe) : null;
    // Un pedido con reserva sigue adelante aunque no haya nada que sacar: hay que soltarla.
    if (t.modo === "sombra" && !o.stock_reservado) {
      // El WMS se enciende producto por producto (24 dic 2026, pedido de Jhokser): en «sombra» lo que ya se contó se descuenta de verdad (en todas las tiendas a la vez, porque la bodega
      // es la misma) y lo que todavía no se contó solo se anota. El interruptor de la tienda queda para reservar al confirmar y liberar al cancelar.
      if (plan.accion !== "despachar") continue;
      if (!rep || rep.aplicar.length === 0) {
        r.simuladas++;
        fila("simulada", detalleConteo);
        continue;
      }
    }

    if (plan.accion === "liberar") {
      const e = await aplicarEnBodega(supabase, t.bodegaId, o.id, o.numero, "liberacion");
      if (e) {
        r.errores.push(`${o.numero}: ${e}`);
        continue;
      }
      await supabase.from("ven_ordenes").update({ stock_reservado: false }).eq("id", o.id);
      r.liberadas++;
      continue;
    }

    // Despachar: primero se reclama el pedido (si otra corrida o el botón del sistema ya lo descontó, no se repite) y luego se mueve el inventario.
    const { data: reclamado } = await supabase.from("ven_ordenes").update({ stock_descontado: true }).eq("id", o.id).eq("stock_descontado", false).select("id");
    if (!reclamado?.length) continue;
    let e: string | null;
    let movidos = 0;
    if (o.stock_reservado && rep && ctx) {
      // Reservó al asignarse con todas sus unidades: baja el físico de lo que salió después de contarlo y solo suelta la reserva de lo que el conteo ya incluye.
      const salio = await aplicarUnidades(supabase, t.bodegaId, o.numero, rep.aplicar, ctx.maestros, ["despacho"]);
      const soltar = salio.error ? null : await aplicarUnidades(supabase, t.bodegaId, o.numero, [...rep.yaContadas, ...rep.sinConteo], ctx.maestros, ["liberacion"]);
      e = salio.error ?? soltar?.error ?? null;
      movidos = salio.movidos + (soltar?.movidos ?? 0);
    } else if (o.stock_reservado) {
      e = await aplicarEnBodega(supabase, t.bodegaId, o.id, o.numero, "despacho");
    } else if (rep && ctx) {
      const res = await aplicarUnidades(supabase, t.bodegaId, o.numero, rep.aplicar, ctx.maestros, ["reserva", "despacho"]);
      e = res.error;
      movidos = res.movidos;
    } else {
      e = await aplicarEnBodega(supabase, t.bodegaId, o.id, o.numero, "reserva");
      e = e ?? (await aplicarEnBodega(supabase, t.bodegaId, o.id, o.numero, "despacho"));
    }
    if (e) {
      // Si no alcanzó a mover nada se puede reintentar sin riesgo; si movió una parte, se deja marcado para no descontar dos veces.
      if (movidos === 0) await supabase.from("ven_ordenes").update({ stock_descontado: false }).eq("id", o.id);
      r.conProblema++;
      r.errores.push(`${o.numero}: ${e}`);
      fila("con_problema", `${movidos > 0 ? `Alcanzó a hacer ${movidos} movimiento(s) y se detuvo; revisar a mano. ` : "No se pudo descontar: "}${e}`.slice(0, 300));
      continue;
    }
    await supabase.from("ven_ordenes").update({ stock_reservado: false }).eq("id", o.id);
    r.descontadas++;
    fila("descontada", detalleConteo);
  }

  for (const parte of trozos(control, 200)) {
    const { error } = await supabase.from("wms_venta_control").upsert(parte, { onConflict: "orden_id" });
    if (error) r.errores.push(`Control: ${error.message}`);
  }
}

/** Las filas de reparto de un pedido: como principal o como uno de los varios de una fila. */
const filasDe = (ordenId: string) => `orden_id.eq.${ordenId},otras_ordenes.cs.{${ordenId}}`;

/**
 * Deshace la salida de un pedido que volvió antes de entregarse (Despacho lo quitó de la carga, o se quitó una lectura de Servientrega): la unidad vuelve al físico y
 * queda apartada para ese pedido. No hace nada si el pedido no se había descontado, si ya figura entregado, o si otra fila u otra recogida dicen que sigue fuera.
 * `exceptoItemId`: la fila que se está quitando. Devuelve el error, o null.
 */
export async function devolverSalida(supabase: SupabaseClient, ordenId: string, exceptoItemId?: string): Promise<string | null> {
  const perdidas = await filasPerdidas(supabase, ordenId).catch(() => null);
  if (!perdidas) return "No se pudo revisar el reparto: el inventario quedó como estaba.";
  // Lo que se perdió con el delivery no vuelve, aunque se archive su fila: de ese pedido solo puede volver un reemplazo.
  if (perdidas.length) return devolverReemplazos(supabase, ordenId, new Set(perdidas.map((f) => f.item_id)), exceptoItemId);
  const { data: o } = await supabase.from("ven_ordenes").select("id, numero, unidad_id, fase, stock_descontado").eq("id", ordenId).maybeSingle();
  const orden = o as { id: string; numero: string; unidad_id: string; fase: string | null; stock_descontado: boolean | null } | null;
  if (!orden?.stock_descontado || orden.fase === "entregada") return null;
  const tienda = (await tiendasConBodega(supabase)).find((t) => t.unidadId === orden.unidad_id);
  if (!tienda) return null;

  type Viva = { item_id: string; estado: string | null; forma_pago: string | null; fecha_despacho: string | null; recibido_bodega_en?: string | null };
  const [filas, recogidas] = await Promise.all([
    conRecibido(async (recibido) => {
      const { data, error } = await supabase.from("mon_despachos").select(`item_id, estado, forma_pago, fecha_despacho${recibido}`).eq("clase", "ciudad").or(filasDe(ordenId)).is("archivado_en", null).not("courier", "is", null);
      if (error) throw error;
      return { data: (data ?? []) as unknown as Viva[] };
    }).catch(() => null),
    supabase.from("despacho_pistoleo").select("id").eq("orden_id", ordenId).eq("tipo", "asignacion_servientrega").is("anulado_en", null).not("recogido_en", "is", null).limit(1),
  ]);
  if (!filas) return "No se pudo revisar el reparto: el inventario quedó como estaba.";
  const hoy = diaPanama(new Date().toISOString());
  if (filas.data.some((f) => f.item_id !== exceptoItemId && salioEnReparto(f, hoy))) return null;
  if (!recogidas.error && recogidas.data?.length) return null;

  // Lo que de verdad salió por este pedido (lo que ya estaba dentro de un conteo nunca se restó, así que tampoco se devuelve).
  const referencia = `Shopify ${orden.numero}`;
  const { data: movimientos, error } = await supabase
    .from("wms_movimientos")
    .select("sku_maestro_id, lote_id, tipo, cambios, referencia")
    .eq("bodega_id", tienda.bodegaId)
    .eq("origen", "pedido")
    .in("tipo", ["salida", "entrada"])
    .like("referencia", `${referencia}%`);
  if (error) return "No se pudo leer lo que había salido: el inventario quedó como estaba.";
  const neto = new Map<string, { sku: string; lote: string | null; unidades: number }>();
  for (const m of (movimientos ?? []) as { sku_maestro_id: string; lote_id: string | null; cambios: { fisico?: number } | null; referencia: string }[]) {
    if (m.referencia !== referencia && !m.referencia.startsWith(`${referencia} · `)) continue;
    const clave = `${m.sku_maestro_id}|${m.lote_id ?? ""}`;
    const x = neto.get(clave) ?? { sku: m.sku_maestro_id, lote: m.lote_id, unidades: 0 };
    x.unidades -= Number(m.cambios?.fisico ?? 0);
    neto.set(clave, x);
  }
  const porVolver = [...neto.values()].filter((x) => x.unidades > 0);
  if (!porVolver.length) return null;

  const { data: reclamado } = await supabase.from("ven_ordenes").update({ stock_descontado: false, stock_reservado: true }).eq("id", ordenId).eq("stock_descontado", true).select("id");
  if (!reclamado?.length) return null;
  let movidos = 0;
  for (const x of porVolver) {
    for (const tipo of ["entrada", "reserva"] as const) {
      const { error: e } = await supabase.rpc("wms_registrar_movimiento", {
        p_sku: x.sku,
        p_bodega: tienda.bodegaId,
        p_tipo: tipo,
        p_cantidad: x.unidades,
        p_origen: "pedido",
        p_referencia: `${referencia} · vuelve`,
        ...(tipo === "entrada" && x.lote ? { p_lote: x.lote } : {}),
      });
      if (e) {
        if (movidos === 0) await supabase.from("ven_ordenes").update({ stock_descontado: true, stock_reservado: false }).eq("id", ordenId);
        return `No se pudo devolver al inventario el pedido ${orden.numero}${movidos ? " (quedó a medias: revisar a mano)" : ""}: ${e.message}`;
      }
      movidos++;
    }
  }
  await supabase.from("wms_venta_control").delete().eq("orden_id", ordenId);
  return null;
}

/**
 * Una asignación de Servientrega que se quita por equivocada: si ya se había dado por recogida, la unidad vuelve; y si el pedido no tiene otra guía ni delivery,
 * se suelta lo apartado.
 */
export async function deshacerAsignacion(supabase: SupabaseClient, ordenId: string): Promise<string | null> {
  const error = await devolverSalida(supabase, ordenId);
  if (error) return error;
  const { data: o } = await supabase.from("ven_ordenes").select("numero, unidad_id, stock_reservado, stock_descontado").eq("id", ordenId).maybeSingle();
  const orden = o as { numero: string; unidad_id: string; stock_reservado: boolean | null; stock_descontado: boolean | null } | null;
  if (!orden?.stock_reservado || orden.stock_descontado) return null;
  const tienda = (await tiendasConBodega(supabase)).find((t) => t.unidadId === orden.unidad_id);
  if (!tienda) return null;
  const [filas, guias] = await Promise.all([
    supabase.from("mon_despachos").select("item_id").or(filasDe(ordenId)).is("archivado_en", null).not("courier", "is", null).limit(1),
    supabase.from("despacho_pistoleo").select("id").eq("orden_id", ordenId).eq("tipo", "asignacion_servientrega").is("anulado_en", null).limit(1),
  ]);
  if (filas.error || guias.error) return "No se pudo revisar si el pedido sigue asignado: quedó apartado.";
  if (filas.data?.length || guias.data?.length) return null;
  const { data: reclamado } = await supabase.from("ven_ordenes").update({ stock_reservado: false }).eq("id", ordenId).eq("stock_reservado", true).select("id");
  if (!reclamado?.length) return null;
  const e = await aplicarEnBodega(supabase, tienda.bodegaId, ordenId, orden.numero, "liberacion");
  if (e) await supabase.from("ven_ordenes").update({ stock_reservado: true }).eq("id", ordenId);
  return e;
}

/** Cada cuánto se vuelve a repasar una tienda cuando solo se anota. */
const MINUTOS_ENTRE_ANOTACIONES = 15;

async function revisadaHacePoco(supabase: SupabaseClient, unidadId: string): Promise<boolean> {
  const { data } = await supabase.from("wms_venta_control").select("revisada_en").eq("unidad_id", unidadId).order("revisada_en", { ascending: false }).limit(1);
  const ultima = Date.parse(String((data as { revisada_en: string }[] | null)?.[0]?.revisada_en ?? ""));
  return Number.isFinite(ultima) && Date.now() - ultima < MINUTOS_ENTRE_ANOTACIONES * 60_000;
}

/**
 * Revisa lo que salió de las tiendas con bodega y deja el inventario al día: lo que ya se contó se descuenta; lo que no, solo se anota (24 dic 2026: ya no depende del interruptor de la tienda). Nunca lanza: lo que falle
 * queda en `errores`, para que quien la llama (una sincronización) no se caiga por esto.
 */
export async function conciliarSalidasVenta(supabase: SupabaseClient, unidadId?: string): Promise<ResumenConciliacion> {
  const r = VACIO();
  try {
    for (const t of (await tiendasConBodega(supabase)).filter((x) => !unidadId || x.unidadId === unidadId)) {
      try {
        // Solo anotando (descuento apagado), no hace falta repasar miles de pedidos en cada aviso de Shopify: basta una vez cada tanto. El botón «Revisar ahora» (con tienda) no espera.
        if (!unidadId && t.modo === "sombra" && WMS_ACTIVO_DESDE === null && (await revisadaHacePoco(supabase, t.unidadId))) continue;
        await conciliarTienda(supabase, t, r);
        await recibirDevolucionesPendientes(supabase, t, r);
        await descontarReemplazos(supabase, t, r);
      } catch (e) {
        r.errores.push(`${t.nombre}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } catch (e) {
    r.errores.push(e instanceof Error ? e.message : String(e));
  }
  return r;
}

// «Devolución Servientrega» (29 dic 2026, pedido de María José): pistolear el paquete que volvió ES recibirlo, y la unidad vuelve al físico. La fila de
// `ven_devoluciones_recepcion` (una por pedido) es la que impide recibirlo dos veces, entre la pistola y «Recibir» de Ventas tiendas.

/** La nota de lo recibido con la pistola: solo eso se deshace al quitar la lectura. */
export const NOTA_PISTOLA = "Pistoleada en «Devolución Servientrega»";

export interface Recepcion {
  /** Quedó registrada como recibida en esta llamada. */
  recibida: boolean;
  unidades: number;
  aviso?: string;
  error?: string;
}

const SIN_RECIBIR: Recepcion = { recibida: false, unidades: 0 };

/** Lo que los movimientos de un pedido dicen que sigue fuera, por producto y lote (positivo = bajado y sin devolver). */
async function movidoDelPedido(supabase: SupabaseClient, bodegaId: string, numero: string): Promise<{ error: string } | { filas: { sku: string; lote: string | null; referencia: string; fisico: number }[] }> {
  const referencia = `Shopify ${numero}`;
  const { data, error } = await supabase.from("wms_movimientos").select("sku_maestro_id, lote_id, tipo, cambios, referencia").eq("bodega_id", bodegaId).eq("origen", "pedido").in("tipo", ["salida", "entrada"]).like("referencia", `${referencia}%`);
  if (error) return { error: "No se pudo leer lo que había salido: el inventario quedó como estaba." };
  return {
    filas: ((data ?? []) as { sku_maestro_id: string; lote_id: string | null; cambios: { fisico?: number } | null; referencia: string }[])
      .filter((m) => m.referencia === referencia || m.referencia.startsWith(`${referencia} · `))
      .map((m) => ({ sku: m.sku_maestro_id, lote: m.lote_id, referencia: m.referencia, fisico: Number(m.cambios?.fisico ?? 0) })),
  };
}

/** Suma lo que falta devolver por producto y lote, con el signo contrario al del físico. */
function fueraPorProducto(filas: { sku: string; lote: string | null; fisico: number }[]) {
  const por = new Map<string, Map<string | null, number>>();
  for (const f of filas) {
    const lotes = por.get(f.sku) ?? new Map<string | null, number>();
    lotes.set(f.lote, (lotes.get(f.lote) ?? 0) - f.fisico);
    por.set(f.sku, lotes);
  }
  return por;
}

/**
 * Recibe el paquete de un pedido que volvió. No hace nada con el descuento apagado, si la tienda no sale de una bodega del WMS o si ya estaba recibido.
 * Sube solo lo que el sistema ya no tenía adentro (`cuantoVuelve`), suelta lo apartado y deja el pedido marcado para que no se vuelva a restar.
 * `cuando`: el momento en que volvió (ISO). `activoDesde` existe para las pruebas.
 */
export async function recibirDevolucionWms(supabase: SupabaseClient, ordenId: string, quien: string | null, cuando: string, nota: string = NOTA_PISTOLA, activoDesde: string | null = WMS_ACTIVO_DESDE): Promise<Recepcion> {
  const vueltaDia = diaPanama(cuando);
  if (!activoDesde || !vueltaDia || vueltaDia < activoDesde) return SIN_RECIBIR;
  const { data } = await supabase.from("ven_ordenes").select(`${COLUMNAS}, unidad_id`).eq("id", ordenId).maybeSingle();
  const o = data as unknown as (FilaOrden & { unidad_id: string }) | null;
  if (!o) return SIN_RECIBIR;
  const tienda = (await tiendasConBodega(supabase)).find((t) => t.unidadId === o.unidad_id);
  if (!tienda) return SIN_RECIBIR;
  // Entregado y con un cambio: lo que vuelve es el producto original, y se recibe en la solicitud del cambio.
  if (o.fase === "entregada") {
    const { data: cambios } = await supabase.from("ven_cambios").select("id").eq("orden_id", ordenId).eq("retira", true).neq("estado", "cancelado").limit(1);
    if (cambios?.length) return { ...SIN_RECIBIR, aviso: "Este pedido tiene un cambio: el producto que vuelve se recibe en la solicitud del cambio." };
  }
  const { error: eReclamo } = await supabase.from("ven_devoluciones_recepcion").insert({ orden_id: ordenId, decision: "reingresar", nota, recibida_por: quien });
  if (eReclamo) return eReclamo.code === "23505" ? SIN_RECIBIR : { ...SIN_RECIBIR, error: "La devolución no entró al inventario: se vuelve a intentar sola." };
  let movidos = 0;
  const soltarReclamo = async (error: string): Promise<Recepcion> => {
    if (movidos === 0) await supabase.from("ven_devoluciones_recepcion").delete().eq("orden_id", ordenId);
    return { recibida: movidos > 0, unidades: 0, error: movidos > 0 ? `${error} Quedó a medias: revisar a mano el pedido ${o.numero}.` : error };
  };

  const lineas = (await lineasDe(supabase, [ordenId])).get(ordenId) ?? [];
  const ctx = await cargarContexto(supabase, tienda.bodegaId, lineas);
  const unidades = repartirEnProductos(lineas, ctx.maestros, ctx.componentes);
  const bases = basesDeConteo(ctx.baseConteo, tienda.desde, activoDesde).descontar;
  const movido = await movidoDelPedido(supabase, tienda.bodegaId, o.numero);
  if ("error" in movido) return soltarReclamo(movido.error);
  // Una variante sin repartir descuenta del stock del principal (la referencia termina en «· de CÓDIGO»): sus movimientos son de la variante y vuelven al principal.
  const porCodigo = new Map(unidades.map((u) => [ctx.maestros.get(u.productoId)?.codigo?.trim().toLowerCase() ?? "", u.productoId]));
  const fuera = new Map<string, Map<string, { sku: string; lote: string | null; n: number }>>();
  for (const f of movido.filas) {
    const variante = / · de ([^·]+)$/.exec(f.referencia)?.[1].trim().toLowerCase();
    const producto = (variante ? porCodigo.get(variante) : undefined) ?? f.sku;
    const destinos = fuera.get(producto) ?? new Map<string, { sku: string; lote: string | null; n: number }>();
    const clave = `${f.sku}|${f.lote ?? ""}`;
    const x = destinos.get(clave) ?? { sku: f.sku, lote: f.lote, n: 0 };
    x.n -= f.fisico;
    destinos.set(clave, x);
    fuera.set(producto, destinos);
  }
  const { data: recogida } = await supabase.from("despacho_pistoleo").select("recogido_en").eq("orden_id", ordenId).eq("tipo", "asignacion_servientrega").is("anulado_en", null).not("recogido_en", "is", null).order("recogido_en", { ascending: false }).limit(1);
  const salidaDia = diaPanama((recogida as { recogido_en: string }[] | null)?.[0]?.recogido_en ?? salidaDe(o));

  // Lo apartado que nunca salió del físico se suelta.
  if (o.stock_reservado && !o.stock_descontado) {
    const suelto = await aplicarUnidades(supabase, tienda.bodegaId, o.numero, unidades, ctx.maestros, ["liberacion"]);
    movidos += suelto.movidos;
    if (suelto.error) return soltarReclamo(suelto.error);
  }
  let total = 0;
  const conVencimiento: string[] = [];
  for (const u of unidades) {
    const destinos = [...(fuera.get(u.productoId)?.values() ?? [])].filter((x) => x.n > 0);
    // Nunca vuelve más de lo que llevaba el pedido.
    const restadas = Math.min(u.cantidad, destinos.reduce((s, x) => s + x.n, 0));
    let quedan = cuantoVuelve({ pedidas: u.cantidad, restadas, conteoDia: bases.get(u.productoId), vueltaDia, salidaDia });
    for (const x of restadas > 0 ? destinos : [{ sku: u.productoId, lote: null, n: quedan }]) {
      const n = Math.min(x.n, quedan);
      if (n <= 0) continue;
      const { error } = await supabase.rpc("wms_registrar_movimiento", { p_sku: x.sku, p_bodega: tienda.bodegaId, p_tipo: "entrada", p_cantidad: n, p_origen: "pedido", p_referencia: `Shopify ${o.numero} · devuelto`, p_motivo: "Devolución recibida", ...(x.lote ? { p_lote: x.lote } : {}) });
      // Sin saber de qué lote salió no se puede sumar solo: se avisa para hacerlo a mano.
      if (error && /maneja vencimiento/i.test(error.message)) {
        conVencimiento.push(ctx.maestros.get(u.productoId)?.nombre ?? "un producto");
        break;
      }
      if (error) return soltarReclamo(`No se pudo devolver al inventario: ${error.message.replace(/^.*?exception:\s*/i, "")}`);
      movidos++;
      total += n;
      quedan -= n;
    }
  }
  await supabase.from("ven_ordenes").update({ stock_descontado: true, stock_reservado: false }).eq("id", ordenId);
  const sinProducto = lineas.filter((l) => !l.skuMaestroId).length;
  const avisos = [
    sinProducto ? `${sinProducto === 1 ? "Una línea sin producto vinculado no sumó" : `${sinProducto} líneas sin producto vinculado no sumaron`} al inventario.` : null,
    conVencimiento.length ? `Maneja vencimiento, súmalo a mano en Inventario con su lote: ${conVencimiento.join(", ")}.` : null,
  ].filter(Boolean);
  return { recibida: true, unidades: total, aviso: avisos.join(" ") || undefined };
}

/** Se quitó una lectura de devolución equivocada: lo que había subido vuelve a bajar. Solo deshace lo recibido con la pistola. */
export async function deshacerDevolucionWms(supabase: SupabaseClient, ordenId: string): Promise<string | null> {
  const { data: fila } = await supabase.from("ven_devoluciones_recepcion").select("nota").eq("orden_id", ordenId).maybeSingle();
  if ((fila as { nota: string | null } | null)?.nota !== NOTA_PISTOLA) return null;
  const { data: otras } = await supabase.from("despacho_pistoleo").select("id").eq("orden_id", ordenId).eq("tipo", "devolucion_servientrega").is("anulado_en", null).limit(1);
  if (otras?.length) return null;
  const { data } = await supabase.from("ven_ordenes").select("numero, unidad_id").eq("id", ordenId).maybeSingle();
  const o = data as { numero: string; unidad_id: string } | null;
  if (!o) return null;
  const tienda = (await tiendasConBodega(supabase)).find((t) => t.unidadId === o.unidad_id);
  if (!tienda) return null;
  const movido = await movidoDelPedido(supabase, tienda.bodegaId, o.numero);
  if ("error" in movido) return movido.error;
  const { data: borrada } = await supabase.from("ven_devoluciones_recepcion").delete().eq("orden_id", ordenId).select("orden_id");
  if (!borrada?.length) return null;
  const devuelto = `Shopify ${o.numero} · devuelto`;
  for (const [sku, lotes] of fueraPorProducto(movido.filas.filter((f) => f.referencia === devuelto))) {
    for (const [lote, n] of lotes) {
      if (n >= 0) continue;
      const { error } = await supabase.rpc("wms_registrar_movimiento", { p_sku: sku, p_bodega: tienda.bodegaId, p_tipo: "salida", p_cantidad: -n, p_origen: "pedido", p_referencia: devuelto, p_motivo: "Se quitó la lectura de la devolución", ...(lote ? { p_lote: lote } : {}) });
      if (error) return `No se pudo volver a restar el pedido ${o.numero}: revisar a mano (${error.message.replace(/^.*?exception:\s*/i, "")}).`;
    }
  }
  // Si por este pedido nunca se restó nada, la conciliación vuelve a mirarlo; si sí, ya queda restado.
  const sigueFuera = movido.filas.filter((f) => f.referencia !== devuelto).reduce((s, f) => s - f.fisico, 0);
  if (sigueFuera <= 0) await supabase.from("ven_ordenes").update({ stock_descontado: false }).eq("id", ordenId);
  return null;
}

/** La red de la pistola: las devoluciones leídas con el descuento encendido que no llegaron a entrar (falló algo, o la lectura fue repetida). */
async function recibirDevolucionesPendientes(supabase: SupabaseClient, t: TiendaConBodega, r: ResumenConciliacion): Promise<void> {
  if (WMS_ACTIVO_DESDE === null) return;
  const lecturas = await traerTodasLasFilas<{ orden_id: string; leido_en: string; leido_por_nombre: string | null }>((a, b) =>
    supabase.from("despacho_pistoleo").select("orden_id, leido_en, leido_por_nombre").eq("tipo", "devolucion_servientrega").is("anulado_en", null).not("orden_id", "is", null).gte("leido_en", `${WMS_ACTIVO_DESDE}T05:00:00Z`).order("leido_en").order("id").range(a, b),
  );
  for (const parte of trozos(lecturas, 80)) {
    const ids = parte.map((l) => l.orden_id);
    const [propias, recibidas] = await Promise.all([supabase.from("ven_ordenes").select("id").eq("unidad_id", t.unidadId).in("id", ids), supabase.from("ven_devoluciones_recepcion").select("orden_id").in("orden_id", ids)]);
    if (propias.error || recibidas.error) throw new Error((propias.error ?? recibidas.error)!.message);
    const mias = new Set(((propias.data ?? []) as { id: string }[]).map((x) => x.id));
    const ya = new Set(((recibidas.data ?? []) as { orden_id: string }[]).map((x) => x.orden_id));
    for (const l of parte) {
      if (!mias.has(l.orden_id) || ya.has(l.orden_id)) continue;
      ya.add(l.orden_id);
      const d = await recibirDevolucionWms(supabase, l.orden_id, l.leido_por_nombre, l.leido_en);
      if (d.error) r.errores.push(d.error);
    }
  }
}

// El reemplazo de un paquete perdido (29 dic 2026): sale otra unidad del mismo pedido. `wms_reemplazos` (migración 1256) dice qué fila de reparto ya se descontó;
// sus movimientos llevan la referencia «Shopify N · reemplazo <fila>».

const referenciaDeReemplazo = (numero: string, itemId: string) => `${numero} · reemplazo ${itemId}`;

type FilaViva = { item_id: string; estado: string | null; forma_pago: string | null; fecha_despacho: string; recibido_bodega_en?: string | null };

/** Las filas de reparto sin archivar y con delivery de un pedido. */
async function filasVivas(supabase: SupabaseClient, ordenId: string): Promise<FilaViva[]> {
  return conRecibido(async (recibido) => {
    const { data, error } = await supabase.from("mon_despachos").select(`item_id, estado, forma_pago, fecha_despacho${recibido}`).eq("clase", "ciudad").or(filasDe(ordenId)).is("archivado_en", null).not("courier", "is", null);
    if (error) throw error;
    return (data ?? []) as unknown as FilaViva[];
  });
}

/**
 * Resta del físico la unidad de cada reemplazo que ya salió. Solo con el descuento encendido. Un reemplazo por cada pérdida: si el mismo paquete pasa a otra fila
 * (reprogramado sin haber vuelto a bodega) no se resta otra vez. `activoDesde` existe para las pruebas.
 */
export async function descontarReemplazos(supabase: SupabaseClient, t: TiendaConBodega, r: ResumenConciliacion, activoDesde: string | null = WMS_ACTIVO_DESDE): Promise<void> {
  if (!activoDesde) return;
  const perdidas = await filasPerdidas(supabase);
  const perdido = diaPerdido(perdidas);
  if (!perdido.size) return;
  const hoy = diaPanama(new Date().toISOString());
  const ordenes: { id: string; numero: string }[] = [];
  for (const parte of trozos([...perdido.keys()], 80)) {
    const { data, error } = await supabase.from("ven_ordenes").select("id, numero").eq("unidad_id", t.unidadId).neq("fase", "cancelada").in("id", parte);
    if (error) throw new Error(error.message);
    ordenes.push(...((data ?? []) as { id: string; numero: string }[]));
  }
  for (const o of ordenes) {
    const fuera = (await filasVivas(supabase, o.id)).filter((f) => f.fecha_despacho > perdido.get(o.id)! && f.fecha_despacho >= activoDesde && salioEnReparto(f, hoy));
    if (!fuera.length) continue;
    const { data: hechos, error: eHechos } = await supabase.from("wms_reemplazos").select("item_id").eq("orden_id", o.id);
    if (eHechos) {
      r.errores.push(`${o.numero}: no se pudo descontar su reemplazo (${eHechos.message})`);
      continue;
    }
    const contadas = new Set(((hechos ?? []) as { item_id: string }[]).map((h) => h.item_id));
    const cupo = perdidas.filter((p) => p.orden_id === o.id || (p.otras_ordenes ?? []).includes(o.id)).length - contadas.size;
    const nuevos = fuera.filter((f) => !contadas.has(f.item_id)).sort((a, b) => a.fecha_despacho.localeCompare(b.fecha_despacho) || a.item_id.localeCompare(b.item_id)).slice(0, Math.max(0, cupo));
    if (!nuevos.length) continue;
    const lineas = (await lineasDe(supabase, [o.id])).get(o.id) ?? [];
    const ctx = await cargarContexto(supabase, t.bodegaId, lineas);
    if (!lineas.length || lineas.some((l) => !l.skuMaestroId) || combosSinComponentes(lineas, ctx.maestros, ctx.componentes).length) {
      r.errores.push(`${o.numero}: no se pudo descontar su reemplazo, tiene un producto sin vincular.`);
      continue;
    }
    const unidades = repartirEnProductos(lineas, ctx.maestros, ctx.componentes);
    const bases = basesDeConteo(ctx.baseConteo, t.desde, activoDesde).descontar;
    for (const f of nuevos) {
      const { error } = await supabase.from("wms_reemplazos").insert({ orden_id: o.id, item_id: f.item_id });
      if (error) {
        // 23505 = esa fila ya se descontó.
        if (error.code !== "23505") r.errores.push(`${o.numero}: no se pudo descontar su reemplazo (${error.message})`);
        continue;
      }
      // Igual que cualquier salida: solo lo que salió después del último conteo del producto.
      const aplicar = separarPorConteo(unidades, f.fecha_despacho, bases).aplicar;
      const res = await aplicarUnidades(supabase, t.bodegaId, referenciaDeReemplazo(o.numero, f.item_id), aplicar, ctx.maestros, ["reserva", "despacho"]);
      if (res.error) {
        if (res.movidos === 0) await supabase.from("wms_reemplazos").delete().eq("orden_id", o.id).eq("item_id", f.item_id);
        r.errores.push(`${o.numero} (reemplazo): ${res.error}`);
      } else if (aplicar.length) r.descontadas++;
    }
  }
}

/** Devuelve al físico los reemplazos que ya no están fuera: quitados de la carga, archivados o recibidos en bodega. Devuelve el error, o null. */
async function devolverReemplazos(supabase: SupabaseClient, ordenId: string, perdidas: Set<string>, exceptoItemId?: string): Promise<string | null> {
  const { data: hechos, error } = await supabase.from("wms_reemplazos").select("item_id").eq("orden_id", ordenId);
  // Sin la migración 1256 nunca se descontó un reemplazo.
  if (error) return /wms_reemplazos/.test(error.message) ? null : "No se pudo revisar el reemplazo: el inventario quedó como estaba.";
  if (!hechos?.length) return null;
  const { data: o } = await supabase.from("ven_ordenes").select("numero, unidad_id").eq("id", ordenId).maybeSingle();
  const orden = o as { numero: string; unidad_id: string } | null;
  if (!orden) return null;
  const tienda = (await tiendasConBodega(supabase)).find((t) => t.unidadId === orden.unidad_id);
  if (!tienda) return null;
  const vivas = await filasVivas(supabase, ordenId).catch(() => null);
  if (!vivas) return "No se pudo revisar el reparto: el inventario quedó como estaba.";
  const hoy = diaPanama(new Date().toISOString());
  for (const { item_id } of hechos as { item_id: string }[]) {
    // Un reemplazo que también se perdió no vuelve.
    if (perdidas.has(item_id) || vivas.some((f) => f.item_id === item_id && f.item_id !== exceptoItemId && salioEnReparto(f, hoy))) continue;
    const movido = await movidoDelPedido(supabase, tienda.bodegaId, orden.numero);
    if ("error" in movido) return movido.error;
    const referencia = `Shopify ${referenciaDeReemplazo(orden.numero, item_id)}`;
    const { data: soltado } = await supabase.from("wms_reemplazos").delete().eq("orden_id", ordenId).eq("item_id", item_id).select("item_id");
    if (!soltado?.length) continue;
    for (const [, x] of netoPorSkuYLote(movido.filas.filter((f) => f.referencia === referencia || f.referencia.startsWith(`${referencia} · `)))) {
      if (x.n <= 0) continue;
      const { error: e } = await supabase.rpc("wms_registrar_movimiento", { p_sku: x.sku, p_bodega: tienda.bodegaId, p_tipo: "entrada", p_cantidad: x.n, p_origen: "pedido", p_referencia: referencia, p_motivo: "El reemplazo volvió o no salió", ...(x.lote ? { p_lote: x.lote } : {}) });
      if (e) return `No se pudo devolver al inventario el reemplazo del pedido ${orden.numero}: revisar a mano (${e.message}).`;
    }
  }
  return null;
}

/** Lo que sigue fuera por producto y lote (positivo = bajado y sin devolver). */
function netoPorSkuYLote(filas: { sku: string; lote: string | null; fisico: number }[]): Map<string, { sku: string; lote: string | null; n: number }> {
  const neto = new Map<string, { sku: string; lote: string | null; n: number }>();
  for (const f of filas) {
    const clave = `${f.sku}|${f.lote ?? ""}`;
    const x = neto.get(clave) ?? { sku: f.sku, lote: f.lote, n: 0 };
    x.n -= f.fisico;
    neto.set(clave, x);
  }
  return neto;
}

/** De esos pedidos, los que Servientrega tuvo en la mano según el historial de su guía (no basta con que la guía exista). */
export async function enviadasConServientrega(supabase: SupabaseClient, ids: string[]): Promise<Set<string>> {
  const salieron = new Set<string>();
  for (const parte of trozos(ids, 80)) {
    const { data, error } = await guiasPorOrdenes(supabase, "orden_id, estado, estado_grupo, historial", parte);
    if (error) throw new Error(error.message);
    for (const g of data ?? []) if (guiaDiceQueSalio(g as unknown as GuiaTransito)) salieron.add(String(g.orden_id));
  }
  return salieron;
}

/**
 * «Desarmado» (29 dic 2026, pedido de María José): el cliente ya no quiere un pedido que está armado en bodega; al confirmarlo se suelta lo apartado y la unidad
 * queda disponible. Suelta solo lo que los movimientos dicen que ese pedido tiene apartado. No hace nada si no hay reserva, y no suelta lo que figura fuera.
 */
export async function soltarApartado(supabase: SupabaseClient, ordenId: string): Promise<{ error?: string; unidades: number }> {
  const { data } = await supabase.from("ven_ordenes").select("numero, unidad_id, stock_reservado, stock_descontado").eq("id", ordenId).maybeSingle();
  const o = data as { numero: string; unidad_id: string; stock_reservado: boolean | null; stock_descontado: boolean | null } | null;
  if (!o?.stock_reservado || o.stock_descontado) return { unidades: 0 };
  const tienda = (await tiendasConBodega(supabase)).find((t) => t.unidadId === o.unidad_id);
  if (!tienda) return { unidades: 0 };
  const vivas = await filasVivas(supabase, ordenId).catch(() => null);
  if (!vivas) return { error: "No se pudo revisar el reparto: sigue apartado.", unidades: 0 };
  const hoy = diaPanama(new Date().toISOString());
  if (vivas.some((f) => salioEnReparto(f, hoy))) return { error: "Ese pedido figura fuera de bodega: primero hay que recibirlo.", unidades: 0 };
  const conGuia = await enviadasConServientrega(supabase, [ordenId]).catch(() => null);
  if (!conGuia) return { error: "No se pudo revisar la guía: sigue apartado.", unidades: 0 };
  if (conGuia.has(ordenId)) return { error: "Ese pedido salió con Servientrega: cuando vuelva se pistolea como devolución.", unidades: 0 };

  const referencia = `Shopify ${o.numero}`;
  const { data: movimientos, error } = await supabase.from("wms_movimientos").select("sku_maestro_id, cambios, referencia").eq("bodega_id", tienda.bodegaId).eq("origen", "pedido").in("tipo", ["reserva", "liberacion"]).like("referencia", `${referencia}%`);
  if (error) return { error: "No se pudo leer lo apartado: sigue como estaba.", unidades: 0 };
  const apartado = new Map<string, number>();
  for (const m of (movimientos ?? []) as { sku_maestro_id: string; cambios: { reservado?: number } | null; referencia: string }[]) {
    if (m.referencia !== referencia && !m.referencia.startsWith(`${referencia} · `)) continue;
    apartado.set(m.sku_maestro_id, (apartado.get(m.sku_maestro_id) ?? 0) + Number(m.cambios?.reservado ?? 0));
  }
  const { data: reclamado } = await supabase.from("ven_ordenes").update({ stock_reservado: false }).eq("id", ordenId).eq("stock_reservado", true).eq("stock_descontado", false).select("id");
  if (!reclamado?.length) return { unidades: 0 };
  let unidades = 0;
  for (const [sku, n] of apartado) {
    if (n <= 0) continue;
    const { error: e } = await supabase.rpc("wms_registrar_movimiento", { p_sku: sku, p_bodega: tienda.bodegaId, p_tipo: "liberacion", p_cantidad: n, p_origen: "pedido", p_referencia: `${referencia} · desarmado`, p_motivo: "Paquete desarmado" });
    if (e) {
      if (unidades === 0) await supabase.from("ven_ordenes").update({ stock_reservado: true }).eq("id", ordenId);
      return { error: `No se pudo soltar lo apartado${unidades ? " (quedó a medias: revisar a mano)" : ""}: ${e.message}`, unidades };
    }
    unidades += n;
  }
  return { unidades };
}
