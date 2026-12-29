// Pedir a inventario (16 nov 2026, migración 0305): lo que leen las dos pantallas. Despacho (Pedir a inventario) e inventario
// (Comunicación despacho › Solicitudes de despacho) ven la misma lista; cambian los botones. Por ahora solo Panamá: el destino es su bodega «Despacho…».

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { numeroTraslado } from "@/lib/wms/traslado";
import { BUCKET_CAPTURAS_NOVEDAD, leerCapturas } from "./capturas-novedad";
import { DIAS_NOVEDADES } from "./novedades";
import { conNombresDeHoy, esEstado, leerSalidaElegida, restarComprometido, type EstadoPedido, type ItemPedido, type PedidoInventario, type StockInventario, type StockPorBodegas } from "./reglas";

export interface BodegaPedido {
  id: string;
  nombre: string;
}

/** La bodega de despacho de Panamá (a donde llega lo que envía inventario) y las demás bodegas propias activas de Panamá (de donde sale). */
export async function cargarBodegasPedido(supabase: SupabaseClient): Promise<{ destino: BodegaPedido | null; origenes: BodegaPedido[] }> {
  const { data: pais } = await supabase.from("paises").select("id").eq("codigo", "PA").maybeSingle();
  if (!pais) return { destino: null, origenes: [] };
  const { data } = await supabase.from("wms_bodegas").select("id, nombre").eq("pais_id", pais.id).eq("tipo", "propia").eq("activa", true).order("orden").order("nombre");
  const bodegas = (data ?? []) as BodegaPedido[];
  const destino = bodegas.find((b) => /^despacho/i.test(b.nombre)) ?? null;
  return { destino, origenes: bodegas.filter((b) => b.id !== destino?.id) };
}

/** Lo disponible de esos productos en esas bodegas: `stock[bodega][sku]`. */
export async function cargarStock(supabase: SupabaseClient, bodegas: string[], skus: string[]): Promise<Record<string, Record<string, number>>> {
  const stock: Record<string, Record<string, number>> = {};
  if (!bodegas.length || !skus.length) return stock;
  for (let i = 0; i < skus.length; i += 200) {
    const { data } = await traerTodasConError<{ bodega_id: string; sku_maestro_id: string; disponible: number }>((d, h) =>
      supabase.from("wms_stock").select("bodega_id, sku_maestro_id, disponible").in("bodega_id", bodegas).in("sku_maestro_id", skus.slice(i, i + 200)).order("sku_maestro_id").order("bodega_id").range(d, h),
    );
    for (const s of data ?? []) (stock[s.bodega_id] ??= {})[s.sku_maestro_id] = Number(s.disponible);
  }
  return stock;
}

/**
 * Lo disponible en inventario de cada producto (19 nov 2026), sumando las bodegas de donde inventario envía, con el detalle por bodega. Solo lo que tiene algo;
 * `skus` limita a esos productos (sin él, todos: lo que ve despacho al elegir el producto). `comprometido` descuenta lo que va en camino en otros pedidos.
 */
export async function stockInventario(supabase: SupabaseClient, origenes: BodegaPedido[], skus?: string[], comprometido: StockPorBodegas = {}): Promise<Record<string, StockInventario>> {
  const fuera: Record<string, StockInventario> = {};
  if (!origenes.length || (skus && !skus.length)) return fuera;
  const nombreDe = new Map(origenes.map((b) => [b.id, b.nombre]));
  const tandas = skus ? Array.from({ length: Math.ceil(skus.length / 200) }, (_, i) => skus.slice(i * 200, i * 200 + 200)) : [null];
  for (const tanda of tandas) {
    const { data } = await traerTodasConError<{ bodega_id: string; sku_maestro_id: string; disponible: number }>((d, h) => {
      const q = supabase.from("wms_stock").select("bodega_id, sku_maestro_id, disponible").in("bodega_id", [...nombreDe.keys()]).gt("disponible", 0);
      return (tanda ? q.in("sku_maestro_id", tanda) : q).order("sku_maestro_id").order("bodega_id").range(d, h);
    });
    for (const s of data ?? []) {
      const n = (Number(s.disponible) || 0) - (comprometido[s.bodega_id]?.[s.sku_maestro_id] ?? 0);
      if (n <= 0) continue;
      const x = (fuera[s.sku_maestro_id] ??= { total: 0, bodegas: [] });
      x.total += n;
      x.bodegas.push({ nombre: nombreDe.get(s.bodega_id) ?? "Bodega", disponible: n });
    }
  }
  for (const x of Object.values(fuera)) x.bodegas.sort((a, b) => b.disponible - a.disponible);
  return fuera;
}

/**
 * Lo que va en camino en pedidos «Enviado» que despacho todavía no recibe (migración 0368), por bodega y producto: sigue en la bodega, pero ya está prometido.
 * Sin la tabla (o si falla), nada.
 */
export async function cargarComprometido(supabase: SupabaseClient): Promise<StockPorBodegas> {
  const fuera: StockPorBodegas = {};
  const { data } = await traerTodasConError<{ bodega_id: string; cantidad_enviada: number; cantidad_recibida: number | null; item: unknown }>((d, h) =>
    supabase
      .from("despacho_pedidos_inventario_envios")
      .select("id, bodega_id, cantidad_enviada, cantidad_recibida, item:despacho_pedidos_inventario_items!inner(sku_id), pedido:despacho_pedidos_inventario!inner(estado)")
      // Lo entregado que despacho todavía no recibe (27 nov 2026: con el pedido abierto; antes, «Enviado»).
      .in("pedido.estado", ["enviado", "solicitud", "en_proceso"])
      .is("traslado_id", null)
      .order("id")
      .range(d, h),
  );
  for (const e of data ?? []) {
    const sku = uno(e.item as { sku_id: string } | { sku_id: string }[] | null)?.sku_id;
    if (!sku) continue;
    const porSku = (fuera[e.bodega_id] ??= {});
    porSku[sku] = (porSku[sku] ?? 0) + Number(e.cantidad_recibida ?? e.cantidad_enviada);
  }
  return fuera;
}

/** Lo disponible de esos productos en esas bodegas, descontando lo que va en camino en otros pedidos. */
export async function cargarStockLibre(supabase: SupabaseClient, bodegas: string[], skus: string[]): Promise<StockPorBodegas> {
  const [stock, comprometido] = await Promise.all([cargarStock(supabase, bodegas, skus), cargarComprometido(supabase)]);
  return restarComprometido(stock, comprometido);
}

/** La foto de cada producto de los pedidos (23 nov 2026: se ve en la tabla y se agranda al pasar el cursor). */
export async function fotosDeProductos(supabase: SupabaseClient, ids: string[]): Promise<Record<string, string>> {
  const fuera: Record<string, string> = {};
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase.from("skus_maestros").select("id, foto_url").in("id", ids.slice(i, i + 200)).not("foto_url", "is", null);
    for (const s of data ?? []) if (s.foto_url) fuera[s.id as string] = s.foto_url as string;
  }
  return fuera;
}

/** Lo que la ficha de stock usa de cada producto de los pedidos (20 nov 2026: en Comunicación despacho se abre al tocar el producto). */
export async function fichasDeProductos(
  supabase: SupabaseClient,
  ids: string[],
): Promise<Record<string, { id: string; codigo: string; nombre: string; numero: number | null; barras: string | null; tipo: string; clase: string; manejaVencimiento: boolean }>> {
  const fuera: Awaited<ReturnType<typeof fichasDeProductos>> = {};
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase.from("skus_maestros").select("id, codigo, nombre, numero, codigo_barras, tipo, clase, maneja_vencimiento").in("id", ids.slice(i, i + 200));
    for (const s of data ?? [])
      fuera[s.id as string] = {
        id: s.id as string,
        codigo: s.codigo as string,
        nombre: s.nombre as string,
        numero: (s.numero as number | null) ?? null,
        barras: (s.codigo_barras as string | null) || null,
        tipo: (s.tipo as string) ?? "simple",
        clase: (s.clase as string) ?? "fisico",
        manejaVencimiento: s.maneja_vencimiento === true,
      };
  }
  return fuera;
}

const uno = <T,>(r: T | T[] | null): T | null => (Array.isArray(r) ? (r[0] ?? null) : r);

/** Cómo se llama hoy cada producto y su SKU. */
async function nombresDeProductos(supabase: SupabaseClient, ids: string[]): Promise<Record<string, { nombre: string; codigo: string | null }>> {
  const fuera: Record<string, { nombre: string; codigo: string | null }> = {};
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase.from("skus_maestros").select("id, nombre, codigo").in("id", ids.slice(i, i + 200));
    for (const s of data ?? []) fuera[s.id as string] = { nombre: s.nombre as string, codigo: (s.codigo as string | null) ?? null };
  }
  return fuera;
}

/**
 * Los pedidos: todos los abiertos (Solicitud, En proceso, Enviado) y los cerrados de los últimos 30 días, el más nuevo arriba.
 * Si falta la migración 0305, `faltaMigracion`; si falta la 0368, `sinConfirmacion`; si falta la 0371 (en proceso por producto), `sinEnProceso`.
 */
export async function cargarPedidos(
  supabase: SupabaseClient,
  opciones: { archivados?: boolean; novedades?: boolean } = {},
): Promise<{ pedidos: PedidoInventario[]; faltaMigracion: boolean; totalArchivados: number; sinArchivo: boolean; sinConfirmacion: boolean; sinEnProceso: boolean }> {
  const desde = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const campos =
    "id, numero, estado, pedido_por, pedido_por_nombre, creado_en, cancelado_en, responsable_nombre, enviado_en, en_proceso_en, recibido_por_nombre, recibido_en, origen:wms_bodegas!despacho_pedidos_inventario_bodega_origen_id_fkey(nombre), traslado:wms_traslados!despacho_pedidos_inventario_traslado_id_fkey(numero), despacho_pedidos_inventario_items(id, orden, sku_id, producto, codigo, cantidad_pedida, nota, cantidad_entregada, observacion__EN_PROCESO____NOVEDAD____SALIDA__)__TIPO__";
  // De qué bodega sale cada producto y lo confirmado (migración 0368).
  const conEnvios = "solicitud_grupo, bodega_asignada_id, asignada:wms_bodegas!despacho_pedidos_inventario_bodega_asignada_id_fkey(nombre), despacho_pedidos_inventario_envios(id, item_id, bodega_id, cantidad_enviada, cantidad_recibida, nota, confirmado_por_nombre, bodega:wms_bodegas(nombre), traslado:wms_traslados(numero))";
  let sinConfirmacion = false;
  let sinEnProceso = false;
  let sinNovedades = false;
  let sinSalida = false;
  let sinTipo = false;
  // Los archivados (migración 0354, 23 nov 2026) salen de la lista de siempre y se ven aparte, sin el límite de 30 días.
  const consulta = (conArchivo: boolean) => {
    const base = campos
      .replace("__EN_PROCESO__", sinEnProceso ? "" : ", en_proceso_en, en_proceso_por_nombre")
      .replace("__NOVEDAD__", sinNovedades ? "" : ", novedad_cero, novedad_gestion, novedad_gestionada_en, novedad_gestionada_por_nombre, novedad_huella")
      .replace("__SALIDA__", sinSalida ? "" : ", salida_elegida")
      .replace("__TIPO__", sinTipo ? "" : ", tipo");
    const pedir = sinConfirmacion ? base : `${base}, ${conEnvios}`;
    const q = supabase.from("despacho_pedidos_inventario").select(conArchivo ? `${pedir}, archivado_en` : pedir);
    // Las novedades miran más atrás y también lo archivado: archivar un pedido no da por atendido lo que llegó mal.
    if (opciones.novedades) return q.gte("creado_en", new Date(Date.now() - DIAS_NOVEDADES * 86_400_000).toISOString()).order("creado_en", { ascending: false }).limit(1000);
    if (!conArchivo) return q.or(`estado.in.(solicitud,en_proceso,enviado),creado_en.gte.${desde}`).order("creado_en", { ascending: false }).limit(500);
    return (opciones.archivados ? q.not("archivado_en", "is", null) : q.is("archivado_en", null).or(`estado.in.(solicitud,en_proceso,enviado),creado_en.gte.${desde}`))
      .order("creado_en", { ascending: false })
      .limit(500);
  };
  let sinArchivo = false;
  let { data, error } = await consulta(true);
  if (error && /despacho_pedidos_inventario\.tipo/.test(error.message)) {
    // Sin la migración 1243 todo carga como antes: todos son solicitudes.
    sinTipo = true;
    ({ data, error } = await consulta(true));
  }
  if (error && /salida_elegida/.test(error.message)) {
    // Sin la migración 1071 todo carga como antes: lo elegido no se guarda.
    sinSalida = true;
    ({ data, error } = await consulta(true));
  }
  if (error && /novedad_/.test(error.message)) {
    // Sin la migración 1015 todo carga como antes: se ven las novedades, pero no se pueden gestionar.
    sinNovedades = true;
    ({ data, error } = await consulta(true));
  }
  if (error && /en_proceso_por_nombre|items(_\d+)?\.en_proceso_en/.test(error.message)) {
    // Sin la migración 0371 todo carga como antes, sin «En proceso» por producto.
    sinEnProceso = true;
    ({ data, error } = await consulta(true));
  }
  if (error && /despacho_pedidos_inventario_envios|bodega_asignada|solicitud_grupo/.test(error.message)) {
    sinConfirmacion = true;
    ({ data, error } = await consulta(true));
  }
  if (error && /archivado_en/.test(error.message)) {
    // Sin la migración 0354 todo carga como antes, sin archivar.
    sinArchivo = true;
    ({ data, error } = await consulta(false));
  }
  if (error) return { pedidos: [], faltaMigracion: true, totalArchivados: 0, sinArchivo, sinConfirmacion, sinEnProceso };
  const { count } = sinArchivo ? { count: 0 } : await supabase.from("despacho_pedidos_inventario").select("id", { count: "exact", head: true }).not("archivado_en", "is", null);
  const guardados = ((data ?? []) as unknown as Record<string, unknown>[]).map((p) => {
    const items = ((p.despacho_pedidos_inventario_items as Record<string, unknown>[] | null) ?? []).sort((a, b) => Number(a.orden) - Number(b.orden));
    const traslado = uno(p.traslado as { numero: number } | { numero: number }[] | null);
    const envios = ((p.despacho_pedidos_inventario_envios as Record<string, unknown>[] | null | undefined) ?? [])
      .map((e) => {
        const tr = uno(e.traslado as { numero: number } | { numero: number }[] | null);
        return {
          id: e.id as string,
          itemId: e.item_id as string,
          bodegaId: e.bodega_id as string,
          bodega: uno(e.bodega as { nombre: string } | { nombre: string }[] | null)?.nombre ?? "Bodega",
          cantidadEnviada: Number(e.cantidad_enviada),
          cantidadRecibida: e.cantidad_recibida === null || e.cantidad_recibida === undefined ? null : Number(e.cantidad_recibida),
          nota: (e.nota as string | null) ?? null,
          confirmadoPorNombre: (e.confirmado_por_nombre as string | null) ?? null,
          traslado: tr ? numeroTraslado(tr.numero) : null,
        };
      })
      .sort((a, b) => a.bodega.localeCompare(b.bodega, "es"));
    const traslados = [...new Set(envios.map((e) => e.traslado).filter((x): x is string => !!x))].sort();
    return {
      id: p.id as string,
      tipo: p.tipo === "nuevos" ? "nuevos" : "solicitud",
      numero: Number(p.numero),
      estado: (esEstado(p.estado) ? p.estado : "solicitud") as EstadoPedido,
      pedidoPor: p.pedido_por as string,
      pedidoPorNombre: (p.pedido_por_nombre as string | null) ?? null,
      canceladoEn: (p.cancelado_en as string | null) ?? null,
      creadoEn: p.creado_en as string,
      responsableNombre: (p.responsable_nombre as string | null) ?? null,
      enviadoEn: (p.enviado_en as string | null) ?? null,
      enProcesoEn: (p.en_proceso_en as string | null) ?? null,
      recibidoPorNombre: (p.recibido_por_nombre as string | null) ?? null,
      recibidoEn: (p.recibido_en as string | null) ?? null,
      origen: uno(p.origen as { nombre: string } | { nombre: string }[] | null)?.nombre ?? null,
      traslado: traslado ? numeroTraslado(traslado.numero) : traslados.join(", ") || null,
      envios,
      bodegaAsignada: p.bodega_asignada_id ? { id: p.bodega_asignada_id as string, nombre: uno(p.asignada as { nombre: string } | { nombre: string }[] | null)?.nombre ?? "Bodega" } : null,
      grupo: (p.solicitud_grupo as string | null | undefined) ?? null,
      archivadoEn: (p.archivado_en as string | null | undefined) ?? null,
      items: items.map((it) => ({
        id: it.id as string,
        skuId: it.sku_id as string,
        producto: it.producto as string,
        codigo: (it.codigo as string | null) ?? null,
        cantidadPedida: Number(it.cantidad_pedida),
        nota: (it.nota as string | null) ?? null,
        cantidadEntregada: it.cantidad_entregada === null || it.cantidad_entregada === undefined ? null : Number(it.cantidad_entregada),
        observacion: (it.observacion as string | null) ?? null,
        enProcesoEn: (it.en_proceso_en as string | null | undefined) ?? null,
        enProcesoPorNombre: (it.en_proceso_por_nombre as string | null | undefined) ?? null,
        novedadCero: (it.novedad_cero as { bodega: string; nota: string | null } | null | undefined) ?? null,
        novedadGestion: (it.novedad_gestion as string | null | undefined) ?? null,
        novedadGestionadaEn: (it.novedad_gestionada_en as string | null | undefined) ?? null,
        novedadGestionadaPor: (it.novedad_gestionada_por_nombre as string | null | undefined) ?? null,
        novedadHuella: (it.novedad_huella as string | null | undefined) ?? null,
        salidaElegida: leerSalidaElegida(it.salida_elegida),
      })),
    } satisfies PedidoInventario;
  });
  const pedidos = conNombresDeHoy(guardados, await nombresDeProductos(supabase, [...new Set(guardados.flatMap((p) => p.items.map((it) => it.skuId)))]));
  // Las capturas de lo que se hizo con una novedad (migración 1079): aparte y sin frenar nada, para que sin la migración todo cargue igual.
  if (opciones.novedades) {
    const { data: conCapturas, error: errorCapturas } = await supabase.from("despacho_pedidos_inventario_items").select("id, novedad_adjuntos").not("novedad_adjuntos", "is", null).limit(2000);
    if (!errorCapturas) {
      const deItem = new Map((conCapturas ?? []).map((f) => [f.id as string, leerCapturas(f.novedad_adjuntos)]));
      for (const p of pedidos) for (const it of p.items as ItemPedido[]) if (deItem.has(it.id)) it.novedadAdjuntos = deItem.get(it.id);
    }
  }
  return { pedidos, faltaMigracion: false, totalArchivados: count ?? 0, sinArchivo, sinConfirmacion, sinEnProceso };
}

/** Los enlaces (de una hora) para ver las capturas de las novedades en la pantalla: el almacén es privado. */
export async function urlsDeCapturas(supabase: SupabaseClient, rutas: string[]): Promise<Record<string, string>> {
  const fuera: Record<string, string> = {};
  const unicas = [...new Set(rutas)];
  for (let i = 0; i < unicas.length; i += 100) {
    const { data } = await supabase.storage.from(BUCKET_CAPTURAS_NOVEDAD).createSignedUrls(unicas.slice(i, i + 100), 3600);
    for (const f of data ?? []) if (f.signedUrl && f.path) fuera[f.path] = f.signedUrl;
  }
  return fuera;
}
