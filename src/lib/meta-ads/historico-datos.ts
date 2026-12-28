// Anuncios Meta › Hallazgos: lo que toca la base (24 nov 2026). Lee **todo el historial** de las cuentas del país (resultados por día de campañas y anuncios, análisis de los videos y los pedidos de las tiendas para saber qué se entrega)
// y arma la entrada de `historico.ts`. Es pesado (decenas de miles de filas), así que se guarda 10 minutos por país y cuenta: no es de nadie en particular. Solo lee; nunca toca Meta.

import type { SupabaseClient } from "@supabase/supabase-js";
import { familiaDeProducto } from "@/lib/publicaciones/ia/fotos-base";
import { conTtl } from "@/lib/cache-ttl";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { anguloDominante, composicionDeAngulos } from "./atributos-video";
import { sumarPedidos, tasasDe } from "./costos-operacion";
import { guiaDeTope, topeDeProducto, type TopeProducto } from "./limite";
import { analizarHistorico, sinVentanas, type AnalisisHistorico, type CampanaHist, type EntregaProducto, type MesHist, type ProductoHist, type VideoHist, type Ventanas } from "./historico";
import { CPA_TOPE_PREDETERMINADO, sinResultados, sumar, type Resultados } from "./metricas";
import { claveDeProducto } from "./nombre";
import { costosPuestos, economiaDeProductos, type LineaVenta } from "./rentabilidad-datos";
import { zonaDeEtiquetas } from "@/lib/tienda/ordenes-finanzas";
import { leerNumerosPropios } from "@/lib/wms/codigos-producto";
import { agruparVentas, grupoDeCampana, idPorNumero, paginaDeProducto, skuDeShopify, type GrupoDeVenta, type SkuSistema } from "./emparejar-venta";
import { DIAS_RECIENTES } from "./ventana";
import type { EconomiaProducto } from "./rentabilidad";
import { costosDeProductos } from "@/lib/tienda/costos";

/** Cuántos días hacia atrás se miran los pedidos para la tasa de entrega: lo de hace más de medio año ya no dice cómo está hoy el producto. */
export const DIAS_DE_ENTREGA = 180;

const restar = (fecha: string, n: number) => new Date(new Date(`${fecha}T00:00:00Z`).getTime() - n * 86_400_000).toISOString().slice(0, 10);
const num = (v: unknown) => Number(v ?? 0) || 0;
const zonaDe = (etiquetas: string | null): "ciudad" | "interior" | null => {
  const z = zonaDeEtiquetas(etiquetas);
  return z === "Ciudad" ? "ciudad" : z === "Interior" ? "interior" : null;
};
const sinTildes = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

interface FilaDia {
  anuncio_id: string;
  campana_id: string;
  fecha: string;
  gasto: unknown;
  impresiones: unknown;
  clics: unknown;
  video_3s: unknown;
  vio_landing: unknown;
  compras: unknown;
  valor: unknown;
}
const resultadosDe = (f: FilaDia): Resultados => ({ ...sinResultados(), gasto: num(f.gasto), impresiones: num(f.impresiones), clics: num(f.clics), video3s: num(f.video_3s), vioLanding: num(f.vio_landing), compras: num(f.compras), valor: num(f.valor) });

export interface HistoricoCargado {
  analisis: AnalisisHistorico;
  /** Las tiendas cuyos pedidos se usaron para la tasa de entrega (vacío = no se encontraron pedidos). */
  tiendas: string[];
  /** Los pedidos que se miraron para la tasa de entrega. */
  pedidos: number;
  /** Falta la migración de Anuncios Meta o no hay cuentas. */
  vacio: boolean;
}

/** Las unidades (tiendas) de Finanzas que son las de las cuentas publicitarias: por el nombre de la tienda de cada cuenta. Sin tiendas anotadas, todas. */
export function unidadesDeTiendas(unidades: { id: string; nombre: string }[], tiendas: string[]): { id: string; nombre: string }[] {
  const buscadas = tiendas.map((t) => sinTildes(t).trim()).filter(Boolean);
  if (!buscadas.length) return [];
  return unidades.filter((u) => buscadas.some((t) => sinTildes(u.nombre).includes(t)));
}

/** Las entregas por producto de los pedidos: unidades entregadas, devueltas, canceladas y en camino de cada producto (por el nombre de la línea). Los servicios (envío, seguro) no cuentan. */
export function entregasPorProducto(lineas: { producto: string; cantidad: number; estado: string | null; servicio: boolean }[]): Map<string, EntregaProducto> {
  const mapa = new Map<string, EntregaProducto>();
  for (const l of lineas) {
    if (l.servicio || !l.producto) continue;
    const e = mapa.get(l.producto) ?? { nombre: l.producto, entregadas: 0, devueltas: 0, canceladas: 0, enCamino: 0, sinEnviar: 0 };
    const n = Math.max(1, num(l.cantidad));
    if (l.estado === "entregada") e.entregadas += n;
    else if (l.estado === "devuelta") e.devueltas += n;
    else if (l.estado === "cancelada" || l.estado === "no_gestionada") e.canceladas += n;
    else if (l.estado === "en_transito" || l.estado === "pendiente") {
      e.enCamino += n;
      if (l.estado === "pendiente") e.sinEnviar = (e.sinEnviar ?? 0) + n;
    }
    mapa.set(l.producto, e);
  }
  return mapa;
}

/** Lo que se sabe, por el catálogo de la tienda, de un producto de las campañas sin pedidos: su costo (Compras) y su precio publicado. */
async function economiaDeCatalogo(supabase: SupabaseClient, paisId: string, tiendas: string[], productos: [string, string][], paginas: ReadonlyMap<string, ReadonlyMap<string, number>>, sistema: ReadonlyMap<string, SkuSistema>): Promise<EconomiaProducto[]> {
  const buscadas = tiendas.map((t) => sinTildes(t.trim())).filter(Boolean);
  const filas = await traerTodasLasFilas<Record<string, unknown>>((a, b) => supabase.from("tienda_variantes").select("producto_titulo, sku, sku_maestro_id, precio, tiendas!inner(nombre)").order("id").range(a, b));
  const porNumero = idPorNumero(sistema.values());
  const porCodigo = new Map([...sistema.values()].flatMap((x) => (x.codigo ? [[sinTildes(x.codigo), x.id] as const] : [])));
  const variantes = filas
    .filter((f) => {
      const t = (Array.isArray(f.tiendas) ? (f.tiendas as { nombre?: string }[])[0] : (f.tiendas as { nombre?: string } | null))?.nombre ?? "";
      return !buscadas.length || buscadas.some((x) => sinTildes(t).includes(x));
    })
    .map((f) => {
      const skuTienda = (f.sku as string | null) ?? null;
      return { producto: String(f.producto_titulo ?? ""), skuTienda, base: (f.sku_maestro_id as string | null) ?? skuDeShopify(skuTienda, porNumero, porCodigo), precio: f.precio === null || f.precio === undefined ? null : num(f.precio) };
    });
  const { grupos, claveDe } = agruparVentas(variantes, sistema);
  const hallados = productos.flatMap(([clave, nombre]) => {
    const pagina = [...(paginas.get(clave) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const g = grupoDeCampana(nombre, pagina, grupos);
    return g ? [{ clave, g }] : [];
  });
  const conProducto = hallados.map((x) => x.g.clave).filter((id) => sistema.has(id));
  const costos = new Map<string, { costo: number; fuente: string }>(await costosDeProductos(supabase, conProducto, paisId));
  for (const [id, costo] of await costosPuestos(supabase, conProducto, paisId)) costos.set(id, { costo, fuente: "hoja" });
  return hallados.map(({ clave, g }) => {
    const costo = costos.get(g.clave);
    const precios = variantes.filter((v) => claveDe(v) === g.clave && v.precio !== null && v.precio > 0).map((v) => v.precio as number);
    return {
      clave, pedidos: 0, venta: null, unidades: null, costoProducto: null, costeados: 0,
      costoUnitario: costo ? Math.round(costo.costo * 100) / 100 : null,
      fuente: costo ? (costo.fuente === "hoja" ? "hoja" : costo.fuente === "promedio_todos" ? "compras_todos" : "compras_pais") : null,
      entregados: 0, desde: null, hasta: null, conPendientes: false, precioCatalogo: precios.length ? Math.min(...precios) : null,
    };
  });
}

export async function calcularHistorico(o: { paisId: string; cuentaId: string | null; hoy: string }, supabase: SupabaseClient): Promise<HistoricoCargado> {
  const vacio: HistoricoCargado = { analisis: analizarHistorico({ campanas: [], videos: [], productos: [], desde: null, hasta: null }), tiendas: [], pedidos: 0, vacio: true };
  const { data: filasCuentas, error } = await supabase.from("meta_cuentas").select("id, tienda, activa").eq("pais_id", o.paisId);
  if (error) return vacio;
  const cuentas = (filasCuentas ?? []).filter((c) => (o.cuentaId ? c.id === o.cuentaId : c.activa !== false));
  const ids = cuentas.map((c) => c.id as string);
  if (!ids.length) return vacio;

  const [camp, anun, dia, analisis, topesF] = await Promise.all([
    traerTodasLasFilas<Record<string, unknown>>((a, b) => supabase.from("meta_campanas").select("id, nombre, estado, estructura, puja, producto, etapa").in("cuenta_id", ids).order("id").range(a, b)),
    traerTodasLasFilas<Record<string, unknown>>((a, b) => supabase.from("meta_anuncios").select("id, campana_id, video_id, nombre, titulo, landing").in("cuenta_id", ids).order("id").range(a, b)),
    traerTodasLasFilas<FilaDia>((a, b) => supabase.from("meta_resultados_dia").select("anuncio_id, campana_id, fecha, gasto, impresiones, clics, video_3s, vio_landing, compras, valor").in("cuenta_id", ids).order("fecha").order("anuncio_id").range(a, b)),
    // Sin la migración 0338 no hay tipo de gancho, sin la 0326 no hay tipo de llamado: cada una cae a lo de antes.
    // Sin la migración 0357 no hay detalle del ángulo; sin la 0338, ni gancho: cada una cae a lo de antes.
    traerTodasLasFilas<Record<string, unknown>>((a, b) => supabase.from("meta_video_analisis").select("video_id, angulo, angulo_detalle, gancho_tipo, formato, cta_tipo").order("video_id").range(a, b)).catch(() =>
      traerTodasLasFilas<Record<string, unknown>>((a, b) => supabase.from("meta_video_analisis").select("video_id, angulo, gancho_tipo, formato, cta_tipo").order("video_id").range(a, b)).catch(() =>
        traerTodasLasFilas<Record<string, unknown>>((a, b) => supabase.from("meta_video_analisis").select("video_id, angulo, formato").order("video_id").range(a, b)).catch((): Record<string, unknown>[] => []),
      ),
    ),
    supabase.from("meta_topes").select("producto_clave, cpa_tope"),
  ]);
  const topePorClave = new Map((topesF.data ?? []).map((t) => [t.producto_clave as string, num(t.cpa_tope)]));
  const hoy = o.hoy;

  // Los pedidos de las tiendas de las cuentas: qué se entrega de cada producto.
  const { data: unidadesF } = await supabase.from("fin_unidades").select("id, nombre");
  const unidades = unidadesDeTiendas((unidadesF ?? []).map((u) => ({ id: u.id as string, nombre: String(u.nombre ?? "") })), cuentas.map((c) => String(c.tienda ?? "")));
  let entregas = new Map<string, EntregaProducto>();
  let lineasVenta: LineaVenta[] = [];
  let grupos: GrupoDeVenta[] = [];
  const sistema = new Map<string, SkuSistema>();
  let pedidos = 0;
  if (unidades.length) {
    const lineas = await traerTodasLasFilas<Record<string, unknown>>((a, b) =>
      supabase
        .from("ven_orden_lineas")
        .select("orden_id, producto, cantidad, es_servicio, sku, sku_maestro_id, costo_excel, ven_ordenes!inner(estado_entrega, fecha, unidad_id, total, etiquetas)")
        .in("ven_ordenes.unidad_id", unidades.map((u) => u.id))
        .gte("ven_ordenes.fecha", restar(hoy, DIAS_DE_ENTREGA))
        .order("orden_id")
        .order("linea")
        .range(a, b),
    ).catch((): Record<string, unknown>[] => []);
    pedidos = lineas.length;
    // Cada línea va al producto del sistema (por su unión o por el SKU de Shopify, que trae el correlativo y el código), y los packs de un solo producto, al suelto: así un producto vendido con varios nombres se cuenta entero.
    const [skusF, componentesF, propios] = lineas.length
      ? await Promise.all([
          traerTodasLasFilas<Record<string, unknown>>((a, b) => supabase.from("skus_maestros").select("id, nombre, codigo, numero, padre_id").order("id").range(a, b)).catch((): Record<string, unknown>[] => []),
          traerTodasLasFilas<Record<string, unknown>>((a, b) => supabase.from("sku_maestro_componentes").select("combo_id, componente_id").order("combo_id").order("componente_id").range(a, b)).catch((): Record<string, unknown>[] => []),
          leerNumerosPropios(supabase),
        ])
      : [[], [], new Map<string, number>()];
    for (const x of skusF) sistema.set(String(x.id), { id: String(x.id), nombre: String(x.nombre ?? ""), codigo: (x.codigo as string | null) ?? null, numero: x.numero === null || x.numero === undefined ? null : num(x.numero), padreId: (x.padre_id as string | null) ?? null, numeroPropio: propios.get(String(x.id)) ?? null });
    const porNumero = idPorNumero(sistema.values());
    const porCodigo = new Map([...sistema.values()].flatMap((x) => (x.codigo ? [[sinTildes(x.codigo), x.id] as const] : [])));
    const componentes = new Map<string, string[]>();
    for (const c of componentesF) componentes.set(String(c.combo_id), [...(componentes.get(String(c.combo_id)) ?? []), String(c.componente_id)]);
    const leidas = lineas.map((l) => {
      const o2 = Array.isArray(l.ven_ordenes) ? (l.ven_ordenes as Record<string, unknown>[])[0] : (l.ven_ordenes as Record<string, unknown> | null);
      const skuTienda = (l.sku as string | null) ?? null;
      const sku = (l.sku_maestro_id as string | null) ?? skuDeShopify(skuTienda, porNumero, porCodigo);
      const partes = sku ? componentes.get(sku) : undefined;
      return {
        orden: String(l.orden_id ?? ""),
        producto: String(l.producto ?? ""),
        cantidad: num(l.cantidad),
        servicio: l.es_servicio === true,
        estado: (o2?.estado_entrega as string | null) ?? null,
        fecha: (o2?.fecha as string | null) ?? null,
        total: o2?.total === null || o2?.total === undefined ? null : num(o2.total),
        zona: zonaDe((o2?.etiquetas as string | null) ?? null),
        costo: l.costo_excel === null || l.costo_excel === undefined ? null : num(l.costo_excel),
        skuTienda,
        sku,
        base: partes?.length === 1 ? partes[0] : sku,
      };
    });
    const agrupadas = agruparVentas(leidas.filter((l) => !l.servicio && l.producto), sistema);
    grupos = agrupadas.grupos;
    entregas = entregasPorProducto(leidas.map((l) => ({ producto: l.producto ? agrupadas.claveDe(l) : "", cantidad: l.cantidad, estado: l.estado, servicio: l.servicio })));
    for (const g of grupos) {
      const e = entregas.get(g.clave);
      if (e) e.nombre = g.nombre;
    }
    // Para la rentabilidad (27 nov 2026): lo que pagó el cliente por pedido, el producto de cada línea y su costo de la Matriz.
    lineasVenta = leidas.map((l) => ({ orden: l.orden, producto: l.producto, grupo: l.producto ? agrupadas.claveDe(l) : "", cantidad: Math.max(1, l.cantidad), servicio: l.servicio, sku: l.sku, costoMatriz: l.costo, total: l.total, fecha: l.fecha, zona: l.zona, entregado: l.estado === "entregada", anulado: l.estado === "cancelada" || l.estado === "no_gestionada" }));
  }
  // El tope de cada producto: el general ($10) baja si envía o entrega peor que la tienda; uno escrito a mano se respeta.
  const pedidosDeLaTienda = entregas.size ? sumarPedidos([...entregas.values()]) : null;
  const tienda = tasasDe(pedidosDeLaTienda);
  const nombreDeClave = new Map(camp.map((c) => [claveDeProducto(((c.producto as string | null) ?? "").trim() || null), ((c.producto as string | null) ?? "").trim()]));
  const topes = new Map<string, TopeProducto>();
  // La página a la que más mandan los anuncios de cada producto de las campañas: ayuda a saber cuál es en la tienda.
  const claveDeCampana = new Map(camp.map((c) => [c.id as string, claveDeProducto(((c.producto as string | null) ?? "").trim() || null)]));
  const paginas = new Map<string, Map<string, number>>();
  for (const a of anun) {
    const clave = claveDeCampana.get(a.campana_id as string);
    const pagina = paginaDeProducto(a.landing as string | null);
    if (!clave || !pagina) continue;
    const m = paginas.get(clave) ?? new Map<string, number>();
    m.set(pagina, (m.get(pagina) ?? 0) + 1);
    paginas.set(clave, m);
  }
  // Cada producto de las campañas con su grupo de ventas; varias campañas pueden ser del mismo.
  const grupoDe = new Map<string, GrupoDeVenta>();
  for (const [clave, nombre] of nombreDeClave) {
    const pagina = [...(paginas.get(clave) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const g = clave && nombre ? grupoDeCampana(nombre, pagina, grupos) : null;
    if (g) grupoDe.set(clave, g);
    topes.set(clave, topeDeProducto(topePorClave.get(clave), g ? entregas.get(g.clave) : null, tienda));
  }
  // La venta y el costo del producto (Compras o la Matriz): solo informa, no mueve el tope.
  const porGrupo = lineasVenta.length ? await economiaDeProductos(supabase, o.paisId, lineasVenta, new Set([...grupoDe.values()].map((g) => g.clave))).catch(() => new Map()) : new Map();
  const economia = [...grupoDe].flatMap(([clave, g]) => {
    const e = porGrupo.get(g.clave);
    return e ? [{ ...e, clave }] : [];
  });
  // Un producto que todavía no tiene pedidos (campaña recién montada) se busca en el catálogo de la tienda: así se ven al menos su costo y su precio.
  const sinPedidos = [...nombreDeClave].filter(([clave, nombre]) => clave && nombre && !grupoDe.has(clave));
  if (sinPedidos.length && sistema.size) economia.push(...(await economiaDeCatalogo(supabase, o.paisId, cuentas.map((c) => String(c.tienda ?? "")), sinPedidos, paginas, sistema).catch(() => [])));
  const topeDe = (clave: string) => topes.get(clave)?.tope ?? topePorClave.get(clave) ?? CPA_TOPE_PREDETERMINADO;
  const guiaDe = (clave: string) => {
    const t = topes.get(clave);
    const g = t ? guiaDeTope(t) : null;
    return g ? { guia: g } : {};
  };
  const f = { mesDesde: restar(hoy, 29), mesPrevDesde: restar(hoy, 59), semDesde: restar(hoy, DIAS_RECIENTES - 1), semPrevDesde: restar(hoy, DIAS_RECIENTES * 4 - 1) };

  const anuncioDe = new Map(anun.map((a) => [a.id as string, a]));
  const analisisDe = new Map(analisis.map((h) => [h.video_id as string, h]));
  const totalCampana = new Map<string, Resultados>();
  const ventCampana = new Map<string, Ventanas>();
  const totalAnuncio = new Map<string, Resultados>();
  const totalVideo = new Map<string, Resultados>();
  const ventVideo = new Map<string, Ventanas>();
  const mesDeCampana = new Map<string, Map<string, Resultados>>();
  const mesGlobal = new Map<string, Resultados>();
  let desde: string | null = null;
  let hasta: string | null = null;
  for (const fila of dia) {
    const r = resultadosDe(fila);
    if (!desde || fila.fecha < desde) desde = fila.fecha;
    if (!hasta || fila.fecha > hasta) hasta = fila.fecha;
    totalCampana.set(fila.campana_id, sumar(totalCampana.get(fila.campana_id) ?? sinResultados(), r));
    totalAnuncio.set(fila.anuncio_id, sumar(totalAnuncio.get(fila.anuncio_id) ?? sinResultados(), r));
    const mes = String(fila.fecha).slice(0, 7);
    mesGlobal.set(mes, sumar(mesGlobal.get(mes) ?? sinResultados(), r));
    const porMes = mesDeCampana.get(fila.campana_id) ?? new Map<string, Resultados>();
    porMes.set(mes, sumar(porMes.get(mes) ?? sinResultados(), r));
    mesDeCampana.set(fila.campana_id, porMes);
    const vid = anuncioDe.get(fila.anuncio_id)?.video_id as string | undefined;
    if (vid) {
      totalVideo.set(vid, sumar(totalVideo.get(vid) ?? sinResultados(), r));
      const w = ventVideo.get(vid) ?? sinVentanas();
      if (fila.fecha >= f.mesDesde) w.mes.rec = sumar(w.mes.rec, r);
      else if (fila.fecha >= f.mesPrevDesde) w.mes.prev = sumar(w.mes.prev, r);
      if (fila.fecha >= f.semDesde) w.semana.rec = sumar(w.semana.rec, r);
      else if (fila.fecha >= f.semPrevDesde) w.semana.prev = sumar(w.semana.prev, r);
      ventVideo.set(vid, w);
    }
    const v = ventCampana.get(fila.campana_id) ?? sinVentanas();
    if (fila.fecha >= f.mesDesde) v.mes.rec = sumar(v.mes.rec, r);
    else if (fila.fecha >= f.mesPrevDesde) v.mes.prev = sumar(v.mes.prev, r);
    if (fila.fecha >= f.semDesde) v.semana.rec = sumar(v.semana.rec, r);
    else if (fila.fecha >= f.semPrevDesde) v.semana.prev = sumar(v.semana.prev, r);
    ventCampana.set(fila.campana_id, v);
  }

  // El ángulo de una campaña es el de sus videos (el que domina); el producto, el que dice su nombre.
  const videosDeCampana = new Map<string, { videoId: string; angulo: string | null; gasto: number }[]>();
  for (const a of anun) {
    const vid = (a.video_id as string | null) ?? "";
    if (!vid) continue;
    const l = videosDeCampana.get(a.campana_id as string) ?? [];
    l.push({ videoId: vid, angulo: (analisisDe.get(vid)?.angulo as string | null) ?? null, gasto: totalAnuncio.get(a.id as string)?.gasto ?? 0 });
    videosDeCampana.set(a.campana_id as string, l);
  }
  const productoDe = new Map<string, { nombre: string | null; clave: string }>();
  const campanas: CampanaHist[] = camp.map((c) => {
    const nombreProducto = ((c.producto as string | null) ?? "").trim() || null;
    const clave = claveDeProducto(nombreProducto);
    productoDe.set(c.id as string, { nombre: nombreProducto, clave });
    return {
      id: c.id as string,
      nombre: c.nombre as string,
      producto: nombreProducto,
      clave,
      familia: familiaDeProducto(nombreProducto ?? "", null),
      activa: c.estado === "ACTIVE",
      etapa: (c.etapa as string | null) ?? null,
      estructura: (c.estructura as string | null) ?? null,
      puja: (c.puja as string | null) ?? null,
      angulo: anguloDominante(composicionDeAngulos(videosDeCampana.get(c.id as string) ?? []).angulos),
      tope: topeDe(clave),
      ...guiaDe(clave),
      total: totalCampana.get(c.id as string) ?? sinResultados(),
      v: ventCampana.get(c.id as string) ?? sinVentanas(),
    };
  });

  // Los videos: lo que cada uno gastó y vendió en todo el historial, con lo que la IA vio en él y el producto de su campaña más frecuente.
  const productoDeVideo = new Map<string, { nombre: string | null; clave: string; n: number }>();
  const nombreDeVideo = new Map<string, string>();
  const campanasDeVideo = new Map<string, Set<string>>();
  for (const a of anun) {
    const vid = (a.video_id as string | null) ?? "";
    if (!vid) continue;
    campanasDeVideo.set(vid, (campanasDeVideo.get(vid) ?? new Set<string>()).add(a.campana_id as string));
    const p = productoDe.get(a.campana_id as string);
    if (p?.nombre && !productoDeVideo.has(vid)) productoDeVideo.set(vid, { ...p, n: 1 });
    if (!nombreDeVideo.has(vid)) nombreDeVideo.set(vid, String((a.titulo as string | null) || (a.nombre as string | null) || `Video …${vid.slice(-5)}`).slice(0, 80));
  }
  const videos: VideoHist[] = [...totalVideo].map(([id, total]) => {
    const h = analisisDe.get(id);
    const p = productoDeVideo.get(id);
    const clave = p?.clave ?? "";
    return {
      id,
      nombre: nombreDeVideo.get(id) ?? `Video …${id.slice(-5)}`,
      producto: p?.nombre ?? null,
      clave,
      familia: familiaDeProducto(p?.nombre ?? "", null),
      angulo: (h?.angulo as string | null) || null,
      detalle: (h?.angulo_detalle as string | null) || null,
      v: ventVideo.get(id) ?? sinVentanas(),
      campanas: [...(campanasDeVideo.get(id) ?? [])],
      ganchoTipo: (h?.gancho_tipo as string | null) || null,
      formato: (h?.formato as string | null) || null,
      ctaTipo: (h?.cta_tipo as string | null) || null,
      tope: topeDe(clave),
      total,
    };
  });

  // Los productos de las campañas, cada uno con lo que sumaron y la entrega de su producto en la tienda (el que mejor lo nombra).
  const porClave = new Map<string, { nombre: string; campanas: CampanaHist[] }>();
  for (const c of campanas) {
    if (!c.producto) continue;
    const g = porClave.get(c.clave) ?? { nombre: c.producto, campanas: [] };
    g.campanas.push(c);
    porClave.set(c.clave, g);
  }
  const productos: ProductoHist[] = [...porClave].map(([clave, g]) => {
    const suyo = grupoDe.get(clave);
    const v = g.campanas.reduce<Ventanas>(
      (t, c) => ({ mes: { rec: sumar(t.mes.rec, c.v.mes.rec), prev: sumar(t.mes.prev, c.v.mes.prev) }, semana: { rec: sumar(t.semana.rec, c.v.semana.rec), prev: sumar(t.semana.prev, c.v.semana.prev) } }),
      sinVentanas(),
    );
    return {
      clave,
      nombre: g.nombre,
      familia: familiaDeProducto(g.nombre, null),
      tope: topeDe(clave),
      topeBase: topes.get(clave)?.base ?? topeDe(clave),
      ...guiaDe(clave),
      campanas: g.campanas.length,
      total: g.campanas.reduce((t, c) => sumar(t, c.total), sinResultados()),
      v,
      entrega: suyo ? (entregas.get(suyo.clave) ?? null) : null,
    };
  });

  // El mes a mes: de todo y de cada producto (sumando sus campañas).
  const mensual: MesHist[] = [...mesGlobal].map(([mes, r]) => ({ mes, r }));
  const mensualPorProducto = [...porClave].map(([clave, g]) => {
    const meses = new Map<string, Resultados>();
    for (const c of g.campanas) for (const [mes, r] of mesDeCampana.get(c.id) ?? []) meses.set(mes, sumar(meses.get(mes) ?? sinResultados(), r));
    return { clave, nombre: g.nombre, meses: [...meses].map(([mes, r]) => ({ mes, r })) };
  });
  return { analisis: { ...analizarHistorico({ campanas, videos, productos, desde, hasta, mensual, mensualPorProducto, pedidosDeLaTienda }), economia }, tiendas: unidades.map((u) => u.nombre), pedidos, vacio: false };
}

/** Todo el historial analizado para un país (y una cuenta, o todas), guardado 10 minutos. */
export const cargarHistorico = conTtl(10 * 60_000, (o: { paisId: string; cuentaId: string | null; hoy: string }) => `${o.paisId}|${o.cuentaId ?? "todas"}|${o.hoy}`, calcularHistorico, { esValido: (r) => !r.vacio });
