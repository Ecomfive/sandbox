import type { SupabaseClient } from "@supabase/supabase-js";
import type { UsuarioActual } from "@/lib/auth";
import { margenEffi, sinTildes } from "@/lib/effi/articulos";
import { bodegasConVentas, normalizarBodegas, normalizarVentasBodegas } from "@/lib/effi/dropshippers";
import { ventanaVentas } from "@/lib/effi/ventas";
import { cargarReglas } from "@/lib/publicaciones/reglas-datos";
import { tasasUsd } from "@/lib/moneda/tipo-cambio";
import { cargarEnCamino } from "@/lib/publicaciones/en-camino-datos";
import { fulfillmentEnMoneda, fulfillmentQueCuenta, leerFulfillmentPlataforma, type QuienPagaFulfillment } from "@/lib/publicaciones/fulfillment-pais";
import { monedaPublicaciones, type MonedaPublicaciones } from "@/lib/publicaciones/moneda";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import type { FilaPublicacionEffi, ProductoEffi } from "./def-publicaciones-effi";

export interface DatosEffi {
  publicaciones: FilaPublicacionEffi[];
  moneda: MonedaPublicaciones;
  ultimaLectura: string | null;
  /** El fulfillment de Effi que cuenta en el margen; null si no está en Configuración o si lo paga el dropshipper. */
  fulfillment: number | null;
  /** Quién paga el fulfillment de Effi (Configuración, migración 0247). */
  fulfillmentPaga: QuienPagaFulfillment;
  faltaMigracion: boolean;
}

type SkuFila = { id: string; codigo: string; nombre: string; foto_url: string | null; tipo: string; numero: number | null; codigo_barras: string | null };
type Fila = {
  id: string;
  effi_id: string;
  nombre: string;
  referencia: string | null;
  gtin: string | null;
  categoria: string | null;
  foto_url: string | null;
  precio_dropshipping: number | null;
  precio_sugerido: number | null;
  precio_minimo: number | null;
  costo: number | null;
  stock_principal: number | null;
  stock_garantias: number | null;
  compartido: boolean;
  en_effi: boolean;
  ultima_vez: string;
  sugerencia: string | null;
  producto: SkuFila | SkuFila[] | null;
  sugerido: SkuFila | SkuFila[] | null;
  bodegas_dropshippers?: unknown;
  ventas_dropshippers?: unknown;
  ventas_dropshippers_en?: string | null;
};

const uno = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
const num = (v: number | null) => (v === null ? null : Number(v));
const aProducto = (s: SkuFila | null): ProductoEffi | null => (s ? { id: s.id, codigo: s.codigo, nombre: s.nombre, foto: s.foto_url, tipo: s.tipo, numero: s.numero ?? null, barras: s.codigo_barras || null } : null);

/** Los artículos de Effi del país con su producto, la sugerencia, el margen (precio de dropshipping − costo en Effi − fulfillment de la fila «Effi» de Configuración) y lo que viene en camino. */
export async function cargarDatosEffi(supabase: SupabaseClient, pais: { id: string; codigo: string }, usuario: UsuarioActual): Promise<DatosEffi> {
  const porUsd = (await tasasUsd(supabase)).porUsd;
  const moneda = monedaPublicaciones(pais.codigo, porUsd);
  let filas: Fila[];
  const columnas =
    "id, effi_id, nombre, referencia, gtin, categoria, foto_url, precio_dropshipping, precio_sugerido, precio_minimo, costo, stock_principal, stock_garantias, compartido, en_effi, ultima_vez, sugerencia, producto:skus_maestros!effi_publicaciones_sku_maestro_id_fkey(id, codigo, nombre, foto_url, tipo, numero, codigo_barras), sugerido:skus_maestros!effi_publicaciones_sugerido_sku_id_fkey(id, codigo, nombre, foto_url, tipo, numero, codigo_barras)";
  const leer = (cols: string) =>
    traerTodasLasFilas<Fila>((d, h) => supabase.from("effi_publicaciones").select(cols).eq("pais_id", pais.id).order("nombre").order("id").range(d, h) as unknown as PromiseLike<{ data: Fila[] | null; error: unknown }>);
  try {
    // Las bodegas de los dropshippers (migración 1000); sin ella, como antes.
    filas = await leer(`${columnas}, bodegas_dropshippers, ventas_dropshippers, ventas_dropshippers_en`).catch((e: unknown) => {
      if (/dropshippers/i.test(String((e as { message?: string })?.message ?? e))) return leer(columnas);
      throw e;
    });
  } catch (e) {
    if (/effi_publicaciones|schema cache|does not exist/i.test(String((e as { message?: string })?.message ?? e))) return { publicaciones: [], moneda, ultimaLectura: null, fulfillment: null, fulfillmentPaga: "nosotros", faltaMigracion: true };
    throw e;
  }

  const plataforma = await leerFulfillmentPlataforma(supabase, pais.id, "effi");
  const fulfillmentPaga = plataforma?.paga ?? "nosotros";
  // Si lo paga el dropshipper, no se toma en cuenta en el margen.
  const fulfillment = fulfillmentQueCuenta(plataforma?.monto == null ? null : fulfillmentEnMoneda(plataforma.monto, plataforma.moneda, pais.codigo, porUsd), fulfillmentPaga);

  const hayProductos = filas.some((f) => uno(f.producto));
  const { reglas } = await cargarReglas(supabase);
  const hoy = ventanaVentas(new Date(), 0).hasta;
  const { camino, cotizando, etapasCotizando } = hayProductos ? await cargarEnCamino(supabase, pais.id, usuario) : { camino: new Map(), cotizando: new Map(), etapasCotizando: new Map() };

  const publicaciones = filas.map((f): FilaPublicacionEffi => {
    const producto = aProducto(uno(f.producto));
    const precio = num(f.precio_dropshipping);
    const costo = num(f.costo);
    const m = margenEffi(precio, costo, fulfillment);
    const viene = producto ? camino.get(producto.id) : undefined;
    // Las bodegas de los dropshippers con stock y, aparte, las que vendieron en 30 días aunque ya no tengan stock.
    const ventasBodegas = f.ventas_dropshippers_en ? normalizarVentasBodegas(f.ventas_dropshippers) : null;
    const conStock = bodegasConVentas(normalizarBodegas(f.bodegas_dropshippers), ventasBodegas, hoy, reglas);
    const agotadas = (ventasBodegas ?? [])
      .filter((v) => !conStock.some((b) => sinTildes(b.nombre) === sinTildes(v.nombre)))
      .map((v) => ({ bodega: v.nombre, nombre: v.nombre, stock: 0, desde: null, netas30: v.salidas - v.devueltas, verificar: false }));
    const bodegasDropshippers = [...conStock, ...agotadas];
    return {
      id: f.id,
      idEffi: f.effi_id,
      nombre: f.nombre,
      referencia: f.referencia ?? "",
      gtin: f.gtin ?? "",
      categoria: f.categoria ?? "",
      fotoUrl: f.foto_url,
      precio,
      precioSugerido: num(f.precio_sugerido),
      precioMinimo: num(f.precio_minimo),
      costo,
      fulfillment,
      fulfillmentPaga,
      utilidad: m?.utilidad ?? null,
      margen: m?.margen ?? null,
      stock: f.stock_principal,
      stockGarantias: f.stock_garantias,
      compartido: f.compartido,
      conectado: f.en_effi,
      ultimaVez: f.ultima_vez,
      producto,
      sugerido: producto ? null : aProducto(uno(f.sugerido)),
      sugerencia: producto ? null : f.sugerencia,
      enCamino: viene?.unidades ?? 0,
      llegadaCamino: viene?.llegada ?? null,
      sinFechaCamino: viene?.sinFecha ?? 0,
      sinEnvioCamino: viene?.sinEnvio ?? 0,
      enCotizacion: producto ? (cotizando.get(producto.id) ?? 0) : 0,
      etapaCotizacion: producto ? (etapasCotizando.get(producto.id) ?? null) : null,
      bodegasDropshippers,
      ventasDropshippersLeidas: !!f.ventas_dropshippers_en,
      verificarDropshipper: f.en_effi && bodegasDropshippers.some((b) => b.verificar),
    };
  });
  const ultimaLectura = filas.filter((f) => f.en_effi).reduce<string | null>((max, f) => (!max || f.ultima_vez > max ? f.ultima_vez : max), null);
  return { publicaciones, moneda, ultimaLectura, fulfillment, fulfillmentPaga, faltaMigracion: false };
}
