// Lectura de la hoja de Costos de producto (migración 0992): sus filas con el producto, el resumen por producto y la alerta
// de productos con stock en Panamá y sin costo. También el catálogo para calcular el costo de un producto en una fecha
// (Pedidos Dropi, Inventario y Producto). Solo lectura; los permisos los decide quien llama.

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { estaCerrado } from "@/lib/nomina/al-libro";
import { hoyPanama } from "@/lib/af4/fecha";
import { leerNumerosPropios } from "@/lib/wms/codigos-producto";
import { COMISIONES_INFORMATIVAS, COSTOS_ASOCIADOS, PREFIJO_QUITADA, calcularFila, cerradaPorCierre, costoEn, esTiendaPrecio, type CompraCosto, productosSinCosto, resumirProductos, type CampoAsociado, esAprobacion, type CatalogoCostos, type FilaHoja, type ResumenProducto, type TiendaPrecio, type TipoFinanciamiento } from "./hoja-costos";
import { PAIS_HOJA_COSTOS } from "./sincronizar-costos-compras";
import { ordenarHistorial, type PrecioVigencia } from "./precios-tienda";

export const SIN_MIGRACION_HOJA = "Falta correr la migración 0992 (Costos de producto) en Supabase.";

const COLUMNAS: string =
  "id, sku_maestro_id, compra_id, linea, fecha_llegada, cantidad, costo_unitario, financiamiento, costo_total, costo_final_manual, costo_final_excel, cantidad_pedida, financiamiento_tipo, financiamiento_fijado_en, asoc_nota, origen, estatus, costos_por_nombre, costos_en, creado_en, " +
  [...COSTOS_ASOCIADOS, ...COMISIONES_INFORMATIVAS].map((c) => c.id).join(", ") +
  ", skus_maestros(numero, codigo, nombre)";

const num = (v: unknown) => Number(v ?? 0) || 0;
const uno = <T>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

export interface FilaHojaVista extends FilaHoja {
  asociadosUnidad: number;
  pctFinanciamiento: number | null;
  costoCalculado: number;
  costoTotal: number;
  estatus: string | null;
  /** Llegó en o antes del último mes cerrado: solo un administrador la cambia. */
  cerrada: boolean;
  /** Aprobado, pero el cálculo de hoy ya no es el que se aprobó. */
  aprobadoDesfasado: boolean;
  /** Desde cuándo está congelado el financiamiento estimado. */
  financiamientoFijadoEn: string | null;
}

export interface ProductoSinCosto {
  skuId: string;
  numero: number | null;
  sku: string;
  producto: string;
  stock: number;
  /** Viene de la pestaña «Sin compra vinculada» del Excel de la carga inicial. */
  sinCompra: boolean;
}

/** Un producto quitado de la hoja (0995). */
export interface ProductoQuitado {
  skuId: string;
  numero: number | null;
  sku: string;
  producto: string;
  motivo: string;
  por: string | null;
  en: string;
}

export interface CompraQuitada {
  id: string;
  numero: number | null;
  producto: string;
  linea: string;
  fecha: string | null;
  cantidad: number;
  motivo: string;
  en: string;
}

/** El historial de precios de cada producto a cada tienda (del más nuevo al más viejo). */
export type PreciosTienda = Record<string, Partial<Record<TiendaPrecio, PrecioVigencia[]>>>;

export interface DatosHojaCostos {
  filas: FilaHojaVista[];
  /** Productos quitados de la hoja (sin la 0995, ninguno). */
  quitados: ProductoQuitado[];
  /** Compras quitadas solas de la hoja, con su motivo. */
  comprasQuitadas: CompraQuitada[];
  /** Precio de venta a Kenku y ClickSi por producto (sin la 0995, vacío). */
  precios: PreciosTienda;
  resumen: Map<string, ResumenProducto>;
  sinCosto: ProductoSinCosto[];
  /** El último mes cerrado («AAAA-MM-01»), si hay. */
  ultimoCerrado: string | null;
}

/** La aprobación de cada fila (1032). Va en una consulta aparte: sin la migración, ninguna, y la hoja carga igual. */
export async function leerAprobaciones(supabase: SupabaseClient): Promise<Map<string, Record<string, unknown>>> {
  const r = await traerTodasConError<Record<string, unknown>>((d, h) =>
    supabase.from("fin_costos_lotes").select("id, aprobacion, costo_aprobado, aprobado_por_nombre, aprobado_en").eq("en_hoja_costos", true).not("aprobacion", "is", null).order("id").range(d, h),
  );
  return new Map((r.error ? [] : (r.data ?? [])).map((x) => [String(x.id), x]));
}

function aFila(r: Record<string, unknown>, ultimoCerrado: string | null, apr?: Record<string, unknown>): FilaHojaVista {
  const s = uno(r.skus_maestros as { numero: number | null; codigo: string; nombre: string } | null);
  const asociados = Object.fromEntries(COSTOS_ASOCIADOS.map((c) => [c.id, num(r[c.id])])) as Record<CampoAsociado, number>;
  const base: FilaHoja = {
    id: String(r.id),
    skuId: String(r.sku_maestro_id),
    numero: s?.numero === null || s?.numero === undefined ? null : Number(s.numero),
    sku: s?.codigo ?? "",
    producto: s?.nombre ?? "",
    compraId: (r.compra_id as string | null) ?? null,
    codigoCompra: String(r.linea ?? ""),
    llegada: typeof r.fecha_llegada === "string" ? r.fecha_llegada.slice(0, 10) : null,
    cantidad: num(r.cantidad),
    costoUnitario: num(r.costo_unitario),
    asociados,
    comisiones: Object.fromEntries(COMISIONES_INFORMATIVAS.map((c) => [c.id, num(r[c.id])])),
    nota: (r.asoc_nota as string | null) ?? null,
    financiamiento: num(r.financiamiento),
    costoFinalManual: r.costo_final_manual === null || r.costo_final_manual === undefined ? null : num(r.costo_final_manual),
    costoFinalExcel: r.costo_final_excel === true,
    cantidadPedida: r.cantidad_pedida === null || r.cantidad_pedida === undefined ? null : num(r.cantidad_pedida),
    financiamientoTipo: (r.financiamiento_tipo as TipoFinanciamiento | null) ?? null,
    aprobacion: esAprobacion(apr?.aprobacion) ? apr.aprobacion : null,
    costoAprobado: apr?.costo_aprobado === null || apr?.costo_aprobado === undefined ? null : num(apr.costo_aprobado),
    aprobadoPor: (apr?.aprobado_por_nombre as string | null | undefined) ?? null,
    aprobadoEn: (apr?.aprobado_en as string | null | undefined) ?? null,
    origen: String(r.origen ?? ""),
    editadoPor: (r.costos_por_nombre as string | null) ?? null,
    editadoEn: (r.costos_en as string | null) ?? (r.creado_en as string | null) ?? null,
  };
  return {
    ...base,
    ...calcularFila(base),
    estatus: (r.estatus as string | null) ?? null,
    cerrada: cerradaPorCierre(base.llegada, ultimoCerrado),
    financiamientoFijadoEn: typeof r.financiamiento_fijado_en === "string" ? r.financiamiento_fijado_en.slice(0, 10) : null,
  };
}

/** El último mes cerrado en el Cierre de mes (null si no hay o falta la tabla). */
export async function ultimoMesCerrado(supabase: SupabaseClient): Promise<string | null> {
  const { data, error } = await supabase.from("fin_cierres").select("*").order("periodo", { ascending: false }).limit(24);
  if (error) return null;
  const cerrado = (data ?? []).find((f) => estaCerrado(f as Record<string, unknown>));
  return cerrado ? String((cerrado as Record<string, unknown>).periodo).slice(0, 10) : null;
}

async function idPais(supabase: SupabaseClient): Promise<string | null> {
  const { data } = await supabase.from("paises").select("id").eq("codigo", PAIS_HOJA_COSTOS).maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

/** Lo que Recepción anotó de cada fila de Compras, cuando no son las unidades compradas. Si no se puede leer, ninguna. */
async function ponerRecibidas(supabase: SupabaseClient, filas: FilaHojaVista[]): Promise<void> {
  const deCompra = filas.filter((f) => f.compraId);
  const ids = [...new Set(deCompra.map((f) => f.compraId as string))];
  const trozos: string[][] = [];
  for (let i = 0; i < ids.length; i += 200) trozos.push(ids.slice(i, i + 200));
  const partes = await Promise.all(
    trozos.map((t) => traerTodasConError<Record<string, unknown>>((d, h) => supabase.from("wms_compra_items").select("id, compra_id, sku_maestro_id, cantidad_recibida").in("compra_id", t).not("cantidad_recibida", "is", null).order("id").range(d, h))),
  );
  const recibida = new Map<string, number>();
  for (const p of partes)
    for (const r of p.error ? [] : (p.data ?? [])) {
      const k = `${String(r.compra_id)}|${String(r.sku_maestro_id)}`;
      recibida.set(k, (recibida.get(k) ?? 0) + num(r.cantidad_recibida));
    }
  for (const f of deCompra) {
    const v = recibida.get(`${f.compraId}|${f.skuId}`);
    if (v !== undefined && v !== f.cantidad) f.recibida = v;
  }
}

/** Los precios a las tiendas con todo su historial (1214). Sin la migración, el precio de hoy de la 0995. */
async function leerPrecios(supabase: SupabaseClient) {
  const conHistorial = await traerTodasConError<Record<string, unknown>>((d, h) =>
    supabase.from("fin_precios_tienda").select("sku_maestro_id, tienda, precio, por_nombre, actualizado_en, vigente_desde").order("sku_maestro_id").order("tienda").order("vigente_desde").range(d, h),
  );
  if (!conHistorial.error) return conHistorial;
  return traerTodasConError<Record<string, unknown>>((d, h) =>
    supabase.from("fin_precios_tienda").select("sku_maestro_id, tienda, precio, por_nombre, actualizado_en").order("sku_maestro_id").order("tienda").range(d, h),
  );
}

export async function cargarHojaCostos(supabase: SupabaseClient): Promise<DatosHojaCostos | { error: string }> {
  const ultimoCerrado = await ultimoMesCerrado(supabase);
  const filasR = await traerTodasConError<Record<string, unknown>>((d, h) =>
    supabase.from("fin_costos_lotes").select(COLUMNAS).eq("en_hoja_costos", true).order("id").range(d, h) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>,
  );
  if (filasR.error) return { error: SIN_MIGRACION_HOJA };
  const aprobaciones = await leerAprobaciones(supabase);
  const filas = (filasR.data ?? []).map((r) => aFila(r, ultimoCerrado, aprobaciones.get(String(r.id)))).filter((f) => f.skuId);
  await ponerRecibidas(supabase, filas);
  filas.sort((a, b) => (a.numero ?? 999999) - (b.numero ?? 999999) || (b.llegada ?? "").localeCompare(a.llegada ?? ""));

  // Stock físico en las bodegas propias de Panamá, y la lista de la carga inicial sin compra vinculada.
  const pais = await idPais(supabase);
  const [stockR, sinCompraR] = await Promise.all([
    pais
      ? traerTodasConError<Record<string, unknown>>((d, h) =>
          supabase.from("wms_stock").select("sku_maestro_id, fisico, wms_bodegas!inner(pais_id, tipo)").eq("wms_bodegas.pais_id", pais).eq("wms_bodegas.tipo", "propia").gt("fisico", 0).order("sku_maestro_id").range(d, h),
        )
      : Promise.resolve({ data: [], error: null }),
    supabase.from("fin_config").select("valor").eq("clave", "costos_sin_compra").maybeSingle(),
  ]);
  const stock = new Map<string, number>();
  for (const s of (stockR.data ?? []) as Record<string, unknown>[]) stock.set(String(s.sku_maestro_id), (stock.get(String(s.sku_maestro_id)) ?? 0) + num(s.fisico));
  const numerosSinCompra = Array.isArray(sinCompraR.data?.valor) ? (sinCompraR.data!.valor as unknown[]).map(Number).filter(Number.isFinite) : [];

  // El catálogo para saber si un producto tiene costo (propio, de su principal o de sus componentes).
  const cat = await cargarCatalogoCostos(supabase, filas);
  const idsSinCompra = new Map<string, number>();
  if (numerosSinCompra.length) {
    const [{ data }, propios] = await Promise.all([supabase.from("skus_maestros").select("id, numero").in("numero", numerosSinCompra.slice(0, 500)), leerNumerosPropios(supabase)]);
    // La lista se hizo con el N.º que cada variante tenía antes de llevar el de su principal (1247): se busca por ese, y el N.º compartido es solo del principal.
    const buscados = new Set(numerosSinCompra);
    for (const s of data ?? []) if (!propios.has(String(s.id))) idsSinCompra.set(String(s.id), Number(s.numero));
    for (const [id, n] of propios) if (buscados.has(n)) idsSinCompra.set(id, n);
  }
  // Los quitados de la hoja (0995) y los precios a las tiendas. Sin la migración, ninguno.
  const [excR, preR, quitR] = await Promise.all([
    supabase.from("fin_costos_excluidos").select("sku_maestro_id, motivo, por_nombre, creado_en, skus_maestros(numero, codigo, nombre)"),
    leerPrecios(supabase),
    supabase
      .from("fin_costos_lotes")
      .select("id, producto, linea, fecha_llegada, cantidad, estatus, excluido_en, skus_maestros(numero)")
      .eq("en_hoja_costos", false)
      .like("estatus", `${PREFIJO_QUITADA}%`)
      .order("excluido_en", { ascending: false })
      .limit(500),
  ]);
  const quitados: ProductoQuitado[] = ((excR.error ? [] : excR.data) ?? []).map((r) => {
    const x = uno(r.skus_maestros as unknown as { numero: number | null; codigo: string; nombre: string } | null);
    return {
      skuId: String(r.sku_maestro_id),
      numero: x?.numero === null || x?.numero === undefined ? null : Number(x.numero),
      sku: x?.codigo ?? "",
      producto: x?.nombre ?? "",
      motivo: String(r.motivo ?? ""),
      por: (r.por_nombre as string | null) ?? null,
      en: String(r.creado_en ?? ""),
    };
  });
  quitados.sort((a, b) => (a.numero ?? 999999) - (b.numero ?? 999999));
  const excluidos = new Set(quitados.map((q) => q.skuId));
  const comprasQuitadas: CompraQuitada[] = ((quitR.error ? [] : quitR.data) ?? []).map((r) => {
    const x = uno(r.skus_maestros as unknown as { numero: number | null } | null);
    return {
      id: String(r.id),
      numero: x?.numero === null || x?.numero === undefined ? null : Number(x.numero),
      producto: String(r.producto ?? ""),
      linea: String(r.linea ?? ""),
      fecha: typeof r.fecha_llegada === "string" ? r.fecha_llegada.slice(0, 10) : null,
      cantidad: num(r.cantidad),
      motivo: String(r.estatus ?? "").slice(PREFIJO_QUITADA.length),
      en: String(r.excluido_en ?? ""),
    };
  });
  const precios: PreciosTienda = {};
  for (const r of preR.error ? [] : (preR.data ?? [])) {
    if (!esTiendaPrecio(r.tienda)) continue;
    const de = (precios[String(r.sku_maestro_id)] ??= {});
    (de[r.tienda] ??= []).push({
      precio: r.precio === null ? null : num(r.precio),
      // Sin la migración 1214 no hay fecha de vigencia: se toma la del último cambio.
      desde: String(r.vigente_desde ?? r.actualizado_en ?? "").slice(0, 10),
      por: (r.por_nombre as string | null) ?? null,
    });
  }
  for (const de of Object.values(precios)) for (const t of Object.keys(de) as TiendaPrecio[]) de[t] = ordenarHistorial(de[t]!);

  const candidatos = productosSinCosto(new Set(stock.keys()), new Set(), new Set(idsSinCompra.keys())).filter((c) => !excluidos.has(c));
  const faltan: string[] = [];
  // El padre de cada candidato (una variante puede tomar el costo de su principal).
  for (let i = 0; i < candidatos.length; i += 200) {
    const { data } = await supabase.from("skus_maestros").select("id, padre_id").in("id", candidatos.slice(i, i + 200));
    for (const s of data ?? []) if (s.padre_id) cat.padre.set(String(s.id), String(s.padre_id));
  }
  const hoy = hoyPanama();
  for (const c of candidatos) if (costoEn(cat, c, hoy) === null) faltan.push(c);
  const sinCosto: ProductoSinCosto[] = [];
  for (let i = 0; i < faltan.length; i += 200) {
    const { data } = await supabase.from("skus_maestros").select("id, numero, codigo, nombre").in("id", faltan.slice(i, i + 200));
    for (const s of data ?? [])
      sinCosto.push({
        skuId: String(s.id),
        numero: s.numero === null ? null : Number(s.numero),
        sku: String(s.codigo ?? ""),
        producto: String(s.nombre ?? ""),
        stock: stock.get(String(s.id)) ?? 0,
        sinCompra: idsSinCompra.has(String(s.id)),
      });
  }
  sinCosto.sort((a, b) => (a.numero ?? 999999) - (b.numero ?? 999999));
  return { filas, quitados, comprasQuitadas, precios, resumen: resumirProductos(filas), sinCosto, ultimoCerrado };
}

/**
 * El catálogo para `costoEn`: las filas de la hoja por producto y los componentes de los packs. Con `filas` ya leídas no
 * vuelve a pedirlas. Los padres de las variantes se agregan después (solo los que hacen falta).
 */
export async function cargarCatalogoCostos(supabase: SupabaseClient, filas?: Pick<FilaHojaVista, "skuId" | "llegada" | "costoTotal" | "editadoEn" | "codigoCompra">[]): Promise<CatalogoCostos> {
  let lista = filas;
  if (!lista) {
    const r = await traerTodasConError<Record<string, unknown>>((d, h) =>
      supabase.from("fin_costos_lotes").select("sku_maestro_id, fecha_llegada, costo_total, creado_en, linea").eq("en_hoja_costos", true).order("id").range(d, h),
    );
    lista = (r.error ? [] : (r.data ?? [])).map((x) => ({
      skuId: String(x.sku_maestro_id),
      llegada: typeof x.fecha_llegada === "string" ? x.fecha_llegada.slice(0, 10) : null,
      costoTotal: num(x.costo_total),
      editadoEn: (x.creado_en as string | null) ?? null,
      codigoCompra: String(x.linea ?? ""),
    }));
  }
  const compras = new Map<string, CompraCosto[]>();
  for (const f of lista) compras.set(f.skuId, [...(compras.get(f.skuId) ?? []), { llegada: f.llegada, costo: f.costoTotal, creado: f.editadoEn ?? "", compra: f.codigoCompra || null }]);
  const comp = await traerTodasConError<Record<string, unknown>>((d, h) => supabase.from("sku_maestro_componentes").select("combo_id, componente_id, cantidad").order("id").range(d, h));
  const componentes = new Map<string, { componente: string; cantidad: number }[]>();
  for (const c of comp.error ? [] : (comp.data ?? []))
    componentes.set(String(c.combo_id), [...(componentes.get(String(c.combo_id)) ?? []), { componente: String(c.componente_id), cantidad: num(c.cantidad) || 1 }]);
  // Las variantes con compras, por su producto principal: un principal sin compras propias toma el costo de ellas.
  const deVariante = await traerTodasConError<Record<string, unknown>>((d, h) => supabase.from("skus_maestros").select("id, padre_id").not("padre_id", "is", null).order("id").range(d, h));
  const variantes = new Map<string, string[]>();
  for (const v of deVariante.error ? [] : (deVariante.data ?? []))
    if (compras.has(String(v.id))) variantes.set(String(v.padre_id), [...(variantes.get(String(v.padre_id)) ?? []), String(v.id)]);
  return { compras, componentes, padre: new Map(), variantes };
}

/** Suma al catálogo los productos principales de estas variantes (para que tomen su costo). */
export async function agregarPadres(supabase: SupabaseClient, cat: CatalogoCostos, skuIds: string[]): Promise<void> {
  const ids = [...new Set(skuIds)].filter((s) => !cat.compras.has(s) && !cat.componentes.has(s));
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase.from("skus_maestros").select("id, padre_id").in("id", ids.slice(i, i + 200));
    for (const s of data ?? []) if (s.padre_id) cat.padre.set(String(s.id), String(s.padre_id));
  }
}
