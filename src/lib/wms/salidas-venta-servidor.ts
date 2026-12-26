// Solo servidor (usa la clave de servicio que le pasan); sin `server-only` para poder correrlo también desde los scripts de sincronización.

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { aplicarEnBodega } from "@/lib/ventas/stock";
import { WMS_ACTIVO_DESDE } from "./wms-activo";
import {
  FASES_QUE_SALIERON,
  basesDeConteo,
  combosSinComponentes,
  detalleDeReparticion,
  diaPanama,
  planificarOrden,
  repartirEnProductos,
  salidaDe,
  separarPorConteo,
  REFERENCIAS_DE_CONTEO,
  ultimoConteoPorProducto,
  type Componente,
  type MovimientoDeConteo,
  type LineaConciliar,
  type ProductoMaestro,
  type UnidadProducto,
} from "./salidas-venta";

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
  liberadas: number;
  conProblema: number;
  errores: string[];
}

const VACIO = (): ResumenConciliacion => ({ descontadas: 0, simuladas: 0, liberadas: 0, conProblema: 0, errores: [] });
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
async function aplicarUnidades(supabase: SupabaseClient, bodegaId: string, numero: string, unidades: UnidadProducto[], maestros: Map<string, ProductoMaestro>, fases: ("reserva" | "despacho")[]): Promise<{ movidos: number; error: string | null }> {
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

async function conciliarTienda(supabase: SupabaseClient, t: TiendaConBodega, r: ResumenConciliacion): Promise<void> {
  // Los que salieron desde el corte y todavía no descontaron, y los cancelados que habían reservado.
  const salieron = await traerTodasLasFilas<FilaOrden>((a, b) =>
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
  const canceladas = t.modo === "activo"
    ? await traerTodasLasFilas<FilaOrden>((a, b) => supabase.from("ven_ordenes").select(COLUMNAS).eq("unidad_id", t.unidadId).eq("fase", "cancelada").eq("stock_reservado", true).eq("stock_descontado", false).order("id").range(a, b))
    : [];
  const ordenes = [...salieron, ...canceladas];
  if (!ordenes.length) return;
  const lineas = await lineasDe(supabase, ordenes.map((o) => o.id));
  const control: { orden_id: string; unidad_id: string; estado: string; detalle: string | null; lineas: number; revisada_en: string }[] = [];
  const ahora = new Date().toISOString();
  // Para juzgar cada producto por su último conteo hay que saber qué son y cuándo se contaron: se carga una vez por tienda.
  const aDespachar = ordenes.filter((o) => planificarOrden({ fase: o.fase, stockReservado: !!o.stock_reservado, stockDescontado: !!o.stock_descontado, salidaEn: salidaDe(o), lineas: lineas.get(o.id) ?? [] }, t.desde).accion === "despachar");
  const ctx = aDespachar.length ? await cargarContexto(supabase, t.bodegaId, aDespachar.flatMap((o) => lineas.get(o.id) ?? [])) : null;
  const nombreDe = (id: string) => ctx?.maestros.get(id)?.nombre ?? ctx?.maestros.get(id)?.codigo ?? "producto";
  const bases = ctx ? basesDeConteo(ctx.baseConteo, t.desde, WMS_ACTIVO_DESDE) : null;

  for (const o of ordenes) {
    const ls = lineas.get(o.id) ?? [];
    const plan = planificarOrden({ fase: o.fase, stockReservado: !!o.stock_reservado, stockDescontado: !!o.stock_descontado, salidaEn: salidaDe(o), lineas: ls }, t.desde);
    if (plan.accion === "nada") continue;
    const fila = (estado: string, detalle: string | null) => control.push({ orden_id: o.id, unidad_id: t.unidadId, estado, detalle, lineas: ls.length, revisada_en: ahora });

    if (plan.accion === "problema") {
      r.conProblema++;
      fila("con_problema", plan.detalle);
      continue;
    }
    // Cada producto parte de su último conteo: solo se descuenta lo que salió después de contarlo.
    const unidades = plan.accion === "despachar" && ctx ? repartirEnProductos(ls, ctx.maestros, ctx.componentes) : null;
    const dia = diaPanama(salidaDe(o)) ?? "";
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
    if (t.modo === "sombra") {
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
    if (o.stock_reservado) {
      // Ya reservó al confirmarse con todas sus líneas: baja el físico de todas.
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
      } catch (e) {
        r.errores.push(`${t.nombre}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
  } catch (e) {
    r.errores.push(e instanceof Error ? e.message : String(e));
  }
  return r;
}
