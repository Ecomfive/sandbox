// Pedidos Dropi › Costos (19 dic 2026, pedido de Hernán): el costo de producto de cada orden de Dropi.
//
// El «PRODUCTO ID» de cada línea de una orden de Dropi es el «ID» de la publicación en Gestión de IDs Dropi
// (`dropi_publicaciones.dropi_id`), y esa publicación ya está unida a su producto de Producto (`sku_maestro_id`). De ahí el costo:
// el de la última compra de ese producto que llegó en el mes de la orden o antes (hoja de Costos de producto, 0992). Un pack es
// N × el costo de su producto y un combo, la suma de los suyos (`sku_maestro_componentes`, lo resuelve `costoDetalleEn`); el «Envío
// prioritario» no es un producto: cuesta el valor de su línea. Solo cuentan las órdenes ENTREGADAS.
// Lógica pura (con prueba en `costos-pedidos.test.ts`) y, al final, los cargadores de Supabase. Solo Panamá tiene hoja de costos.

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasConError } from "@/lib/supabase/paginar";
import { agregarPadres, cargarCatalogoCostos } from "@/lib/finanzas/cargar-hoja-costos";
import { costoDetalleEn, type CatalogoCostos, type CompraUsada } from "@/lib/finanzas/hoja-costos";

/** Relacionado: la línea llegó a un producto con costo. Por revisar: falta o está mal el vínculo en Gestión de IDs. Sin costo: hay producto pero ninguna compra con costo. */
export type EstadoCosto = "relacionado" | "por_revisar" | "sin_costo";

export const ETIQUETA_ESTADO_COSTO: Record<EstadoCosto, string> = {
  relacionado: "Relacionado",
  por_revisar: "Por revisar",
  sin_costo: "Sin costo",
};

/** El peor estado de varios: sin costo y por revisar mandan sobre relacionado. */
export function peorEstado(estados: EstadoCosto[]): EstadoCosto {
  if (estados.includes("por_revisar")) return "por_revisar";
  if (estados.includes("sin_costo")) return "sin_costo";
  return "relacionado";
}

/** Una publicación de Gestión de IDs Dropi, lo mínimo para costear. */
export interface PublicacionCosto {
  id: string;
  numero: number | null;
  nombre: string;
  dropiId: string;
  skuId: string | null;
  estadoPublicacion: string | null;
  /** Cuántas unidades del producto vinculado lleva esta publicación (un pack de 2 = 2): el costo de una venta es N × el del producto. 1 si no se dice. */
  unidades: number;
}

/** Las unidades de una publicación: un entero de 1 en adelante (sin el dato o algo raro, 1). */
export const unidadesDe = (v: unknown): number => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isInteger(n) && n >= 1 ? n : 1;
};

/** Cada ID de Dropi con las publicaciones que lo tienen (un ID puede estar en dos: la repetida o un combo «7231-7679»). */
export type MapaPublicaciones = Map<number, PublicacionCosto[]>;

export function armarMapaPublicaciones(filas: { id: string; numero: number | null; nombre: string; dropi_id: string | null; sku_maestro_id: string | null; estado_publicacion: string | null; unidades_publicacion?: number | null }[]): MapaPublicaciones {
  const mapa: MapaPublicaciones = new Map();
  for (const f of filas) {
    const ids = [...new Set(String(f.dropi_id ?? "").split(/[^0-9]+/).filter(Boolean).map(Number))].filter((n) => Number.isSafeInteger(n));
    for (const id of ids) {
      mapa.set(id, [...(mapa.get(id) ?? []), { id: f.id, numero: f.numero, nombre: f.nombre, dropiId: String(f.dropi_id), skuId: f.sku_maestro_id, estadoPublicacion: f.estado_publicacion, unidades: unidadesDe(f.unidades_publicacion) }]);
    }
  }
  return mapa;
}

/** Con qué producto de Producto se relaciona un ID de Dropi, o por qué no se puede. */
export type VinculoProducto =
  | { ok: true; skuId: string; publicacion: PublicacionCosto }
  | { ok: false; motivo: string; publicacion: PublicacionCosto | null };

/**
 * El producto de un ID de Dropi según Gestión de IDs. Las publicaciones repetidas (mismo ID, mismo producto) cuentan una vez; si
 * apuntan a productos distintos, o ninguna tiene producto, o no hay publicación, queda por revisar y se dice por qué.
 */
export function productoDeDropi(mapa: MapaPublicaciones, dropiId: number | null): VinculoProducto {
  if (dropiId === null) return { ok: false, motivo: "La línea no trae el ID del producto de Dropi", publicacion: null };
  const pubs = mapa.get(dropiId) ?? [];
  if (!pubs.length) return { ok: false, motivo: "El ID no está en Gestión de IDs Dropi", publicacion: null };
  const conSku = pubs.filter((p) => p.skuId);
  const skus = new Set(conSku.map((p) => p.skuId));
  // La que se muestra: una activa de las que tienen producto, si no la primera.
  const mostrar = conSku.find((p) => p.estadoPublicacion === "activo") ?? conSku[0] ?? pubs.find((p) => p.estadoPublicacion === "activo") ?? pubs[0];
  if (skus.size === 0) return { ok: false, motivo: "La publicación no tiene producto vinculado", publicacion: mostrar };
  if (skus.size > 1) return { ok: false, motivo: "Las publicaciones con este ID apuntan a productos distintos", publicacion: mostrar };
  return { ok: true, skuId: [...skus][0] as string, publicacion: mostrar };
}

/** El ID de Dropi del «ENVÍO PRIORITARIO» en Panamá (el único país con hoja de costos). */
export const ID_ENVIO_PRIORITARIO = 6980;

/**
 * «ENVÍO PRIORITARIO» no es un producto del inventario: su costo es el valor de su línea. Se reconoce por su ID, nunca por el nombre: con los nombres
 * cruzados de una orden, las Carillas (8295) pasaban por envío prioritario (22 dic 2026). El nombre solo decide si la línea no trae ID.
 */
export function esEnvioPrioritario(dropiId: number | null, nombre: string | null | undefined): boolean {
  if (dropiId !== null) return dropiId === ID_ENVIO_PRIORITARIO;
  return /\benvio\s+prioritario\b/.test(String(nombre ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase());
}

/** El último día del mes de una fecha: la hoja se mira «en el mes de la orden o antes». «2026-09-15» → «2026-09-30». */
export function finDeMes(fecha: string): string {
  const [a, m] = fecha.slice(0, 7).split("-").map(Number);
  const dia = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return `${String(a).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
}

/** Una línea de una orden (lo que guarda `dropi_orden_lineas`). */
export interface LineaCosto {
  dropiProductoId: number | null;
  nombre: string | null;
  cantidad: number;
  precio: number | null;
}

/** El resultado de costear un producto de Dropi para un mes. */
export interface CostoProducto {
  estado: EstadoCosto;
  /** Por qué no es «Relacionado» (o null). */
  motivo: string | null;
  publicacion: PublicacionCosto | null;
  skuId: string | null;
  /** El costo de UNA unidad vendida (null si no se pudo). */
  costoUnitario: number | null;
  /** De qué compra(s) salió. */
  usadas: CompraUsada[];
  /** El «Envío prioritario»: su costo es el valor de su línea. */
  esEnvio: boolean;
}

export interface ContextoCostos {
  mapa: MapaPublicaciones;
  cat: CatalogoCostos;
}

/**
 * El costo de una unidad de un producto de Dropi en un mes (`fecha` = cualquier día del mes de la orden). Para el envío prioritario
 * `precio` es el valor de su línea.
 */
export function costearProducto(ctx: ContextoCostos, dropiId: number | null, nombre: string | null, fecha: string, precio: number | null): CostoProducto {
  if (esEnvioPrioritario(dropiId, nombre)) {
    return precio === null
      ? { estado: "sin_costo", motivo: "El envío prioritario no trae el valor de su línea", publicacion: null, skuId: null, costoUnitario: null, usadas: [], esEnvio: true }
      : { estado: "relacionado", motivo: null, publicacion: null, skuId: null, costoUnitario: precio, usadas: [], esEnvio: true };
  }
  const vinculo = productoDeDropi(ctx.mapa, dropiId);
  if (!vinculo.ok) return { estado: "por_revisar", motivo: vinculo.motivo, publicacion: vinculo.publicacion, skuId: null, costoUnitario: null, usadas: [], esEnvio: false };
  const detalle = costoDetalleEn(ctx.cat, vinculo.skuId, finDeMes(fecha));
  if (!detalle || !(detalle.costo > 0))
    return { estado: "sin_costo", motivo: "El producto no tiene una compra con costo en la hoja de Costos de producto", publicacion: vinculo.publicacion, skuId: vinculo.skuId, costoUnitario: null, usadas: [], esEnvio: false };
  // Una publicación de N unidades (un pack) cuesta N veces el producto vinculado.
  return { estado: "relacionado", motivo: null, publicacion: vinculo.publicacion, skuId: vinculo.skuId, costoUnitario: r2(detalle.costo * vinculo.publicacion.unidades), usadas: detalle.usadas, esEnvio: false };
}

export interface CostoOrden {
  estado: EstadoCosto;
  /** El costo de la orden (suma de sus líneas) solo si todas están relacionadas; null si no. */
  costo: number | null;
  /** Lo que sí se pudo costear, aunque falten líneas. */
  costoParcial: number;
  motivo: string | null;
}

const r2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

/** El costo de una orden entregada: la suma de sus líneas (unidades × costo unitario). Sin líneas guardadas, por revisar. */
export function costearOrden(ctx: ContextoCostos, lineas: LineaCosto[], fecha: string): CostoOrden {
  if (!lineas.length) return { estado: "por_revisar", costo: null, costoParcial: 0, motivo: "Todavía no hay el detalle de productos de esta orden (falta leerla de Dropi)" };
  const partes = lineas.map((l) => ({ l, c: costearProducto(ctx, l.dropiProductoId, l.nombre, fecha, l.precio) }));
  const estado = peorEstado(partes.map((p) => p.c.estado));
  const parcial = partes.reduce((suma, p) => suma + (p.c.costoUnitario === null ? 0 : p.c.costoUnitario * p.l.cantidad), 0);
  const motivo = partes.find((p) => p.c.estado !== "relacionado")?.c.motivo ?? null;
  return { estado, costo: estado === "relacionado" ? r2(parcial) : null, costoParcial: r2(parcial), motivo };
}

// ---------------------------------------------------------------------------------------------
// Por mes y producto (Costos del mes y la fila del Resumen)
// ---------------------------------------------------------------------------------------------

/** Una fila de `dropi_costos_lineas_mes`: un mes y un producto de Dropi (null = órdenes entregadas sin el detalle de productos). */
export interface FilaLineasMes {
  periodo: string;
  dropiProductoId: number | null;
  nombre: string | null;
  ordenes: number;
  unidades: number;
  valorLineas: number;
}

export function leerFilasLineasMes(filas: Record<string, unknown>[]): FilaLineasMes[] {
  return filas.map((f) => ({
    periodo: String(f.periodo).slice(0, 10),
    dropiProductoId: f.dropi_producto_id === null || f.dropi_producto_id === undefined ? null : Number(f.dropi_producto_id),
    nombre: (f.nombre as string | null) ?? null,
    ordenes: Number(f.ordenes ?? 0) || 0,
    unidades: Number(f.unidades ?? 0) || 0,
    valorLineas: Number(f.valor_lineas ?? 0) || 0,
  }));
}

export interface ProductoMes extends CostoProducto {
  dropiId: number;
  nombre: string;
  ordenes: number;
  unidades: number;
  /** unidades × costo unitario (0 si no se pudo costear). */
  coste: number;
}

export interface MesCostos {
  periodo: string;
  productos: ProductoMes[];
  /** Coste de los productos entregados de las líneas relacionadas. */
  coste: number;
  /** Órdenes entregadas sin el detalle de sus productos (se cuentan aparte: faltan por leer de Dropi). */
  ordenesSinDetalle: number;
  /** Unidades de productos que no se pudieron costear (por revisar o sin costo). */
  unidadesSinCosto: number;
}

/** Arma los meses con el coste de cada producto de Dropi. */
export function costosPorMes(filas: FilaLineasMes[], ctx: ContextoCostos): MesCostos[] {
  const meses = new Map<string, MesCostos>();
  for (const f of filas) {
    const mes = meses.get(f.periodo) ?? { periodo: f.periodo, productos: [], coste: 0, ordenesSinDetalle: 0, unidadesSinCosto: 0 };
    meses.set(f.periodo, mes);
    if (f.dropiProductoId === null && !f.unidades) {
      mes.ordenesSinDetalle += f.ordenes;
      continue;
    }
    // El valor de las líneas dividido entre las unidades es el precio por unidad (para el envío prioritario).
    const precioUnidad = f.unidades > 0 ? f.valorLineas / f.unidades : null;
    const c = costearProducto(ctx, f.dropiProductoId, f.nombre, f.periodo, precioUnidad);
    const coste = c.costoUnitario === null ? 0 : r2(c.costoUnitario * f.unidades);
    mes.productos.push({ ...c, dropiId: f.dropiProductoId ?? 0, nombre: f.nombre ?? "", ordenes: f.ordenes, unidades: f.unidades, coste });
    if (c.estado === "relacionado") mes.coste = r2(mes.coste + coste);
    else mes.unidadesSinCosto += f.unidades;
  }
  for (const m of meses.values()) m.productos.sort((a, b) => b.coste - a.coste || b.unidades - a.unidades || a.nombre.localeCompare(b.nombre));
  return [...meses.values()].sort((a, b) => a.periodo.localeCompare(b.periodo));
}

// ---------------------------------------------------------------------------------------------
// Cargadores (solo servidor)
// ---------------------------------------------------------------------------------------------

/** Las publicaciones de Gestión de IDs Dropi de un país, listas para buscar por ID de Dropi. */
export async function cargarMapaPublicaciones(supabase: SupabaseClient, paisId: string): Promise<MapaPublicaciones> {
  type Fila = { id: string; numero: number | null; nombre: string; dropi_id: string | null; sku_maestro_id: string | null; estado_publicacion: string | null; unidades_publicacion?: number | null };
  // Sin la migración 1061 (unidades por publicación) la columna no existe: se pide sin ella y todas valen 1.
  for (const columnas of ["id, numero, nombre, dropi_id, sku_maestro_id, estado_publicacion, unidades_publicacion", "id, numero, nombre, dropi_id, sku_maestro_id, estado_publicacion"]) {
    const r = await traerTodasConError<Fila>(async (d, h) => (await supabase.from("dropi_publicaciones").select(columnas).eq("pais_id", paisId).not("dropi_id", "is", null).order("id").range(d, h)) as unknown as { data: Fila[] | null; error: unknown });
    if (!r.error) return armarMapaPublicaciones(r.data ?? []);
  }
  throw new Error("No se pudieron leer las publicaciones de Gestión de IDs Dropi.");
}

/** Todo lo que hace falta para costear: las publicaciones de Gestión de IDs y la hoja de Costos de producto (con los padres de las variantes). */
export async function cargarContextoCostos(supabase: SupabaseClient, paisId: string): Promise<ContextoCostos> {
  const [mapa, cat] = await Promise.all([cargarMapaPublicaciones(supabase, paisId), cargarCatalogoCostos(supabase)]);
  await agregarPadres(supabase, cat, [...mapa.values()].flatMap((pubs) => pubs.map((p) => p.skuId)).filter((x): x is string => !!x));
  return { mapa, cat };
}

/** Las líneas de varias órdenes, por referencia. */
export async function cargarLineasDeOrdenes(supabase: SupabaseClient, paisId: string, referencias: string[]): Promise<Map<string, LineaCosto[]>> {
  const por = new Map<string, LineaCosto[]>();
  const unicas = [...new Set(referencias)];
  for (let i = 0; i < unicas.length; i += 300) {
    const { data, error } = await supabase
      .from("dropi_orden_lineas")
      .select("orden_referencia, linea, dropi_producto_id, nombre, cantidad, precio")
      .eq("pais_id", paisId)
      .in("orden_referencia", unicas.slice(i, i + 300))
      .order("orden_referencia")
      .order("linea");
    // Sin la tabla (migración 1048 sin correr) no hay líneas: las órdenes quedan «por revisar» en vez de romper la página.
    if (error) return por;
    for (const l of data ?? []) {
      const ref = String(l.orden_referencia);
      por.set(ref, [...(por.get(ref) ?? []), { dropiProductoId: l.dropi_producto_id === null ? null : Number(l.dropi_producto_id), nombre: (l.nombre as string | null) ?? null, cantidad: Number(l.cantidad) || 1, precio: l.precio === null || l.precio === undefined ? null : Number(l.precio) }]);
    }
  }
  return por;
}

export const SIN_MIGRACION_LINEAS = "Falta correr la migración 1048 en Supabase (líneas de las órdenes de Dropi).";

/** Los meses con el coste de productos entregados, de `desde` a `hasta` (cualquier día de cada mes). */
export async function cargarCostosPorMes(supabase: SupabaseClient, paisId: string, desde: string, hasta: string, ctx: ContextoCostos): Promise<MesCostos[] | { error: string }> {
  const { data, error } = await supabase.rpc("dropi_costos_lineas_mes", { p_pais: paisId, p_desde: desde, p_hasta: hasta });
  if (error) return { error: /dropi_costos_lineas_mes|function/i.test(error.message) ? SIN_MIGRACION_LINEAS : error.message };
  return costosPorMes(leerFilasLineasMes((data ?? []) as Record<string, unknown>[]), ctx);
}
