import type { SupabaseClient } from "@supabase/supabase-js";
import type { UsuarioActual } from "@/lib/auth";
import { normalizarPrivatizaciones, normalizarVentasDropshippers, privatizacionesConVentas } from "@/lib/droplatam/lectura";
import { margenEffi } from "@/lib/effi/articulos";
import { tasasUsd } from "@/lib/moneda/tipo-cambio";
import { cargarEnCamino } from "@/lib/publicaciones/en-camino-datos";
import { fulfillmentEnMoneda, fulfillmentQueCuenta, leerFulfillmentPlataforma, type QuienPagaFulfillment } from "@/lib/publicaciones/fulfillment-pais";
import { monedaPublicaciones, type MonedaPublicaciones } from "@/lib/publicaciones/moneda";
import { cargarReglas } from "@/lib/publicaciones/reglas-datos";
import { restarDias } from "@/lib/publicaciones/ventas";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import type { FilaPublicacionDroplatam, ProductoDroplatam } from "./def-publicaciones-droplatam";

export interface DatosDroplatam {
  publicaciones: FilaPublicacionDroplatam[];
  moneda: MonedaPublicaciones;
  ultimaLectura: string | null;
  /** Cuándo se leyeron las ventas por última vez (null = todavía no). */
  ventasLeidas: string | null;
  fulfillment: number | null;
  fulfillmentPaga: QuienPagaFulfillment;
  faltaMigracion: boolean;
}

type SkuFila = { id: string; codigo: string; nombre: string; foto_url: string | null; tipo: string; numero: number | null; codigo_barras: string | null };
type Fila = {
  id: string;
  dropi_id: string;
  nombre: string;
  tipo: string | null;
  categoria: string | null;
  foto_url: string | null;
  precio: number | null;
  precio_sugerido: number | null;
  stock: number | null;
  stock_privado: number | null;
  privatizaciones: unknown;
  ventas_dropshippers: unknown;
  ventas_en: string | null;
  archivado: boolean;
  privado: boolean;
  en_droplatam: boolean;
  creado_en_dropi: string | null;
  ultima_vez: string;
  sugerencia: string | null;
  producto: SkuFila | SkuFila[] | null;
  sugerido: SkuFila | SkuFila[] | null;
};

const uno = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v);
const num = (v: number | null) => (v === null ? null : Number(v));
const aProducto = (s: SkuFila | null): ProductoDroplatam | null => (s ? { id: s.id, codigo: s.codigo, nombre: s.nombre, foto: s.foto_url, tipo: s.tipo, numero: s.numero ?? null, barras: s.codigo_barras || null } : null);

/** Hoy en México (centro). */
const hoyMexico = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });

/**
 * Los productos de Droplatam del país con su producto, la sugerencia, el margen, las ventas de 30 días, las privatizaciones y lo que viene en camino. Droplatam no sabe
 * nuestro costo: el margen es precio al dropshipper − costo del producto (el de su publicación de Gestión de IDs Dropi del país, la más reciente con costo, como en Drop y
 * Dunamixfy) − fulfillment de Droplatam (Configuración › Plataformas del país, fila «Droplatam»).
 */
export async function cargarDatosDroplatam(supabase: SupabaseClient, pais: { id: string; codigo: string }, usuario: UsuarioActual): Promise<DatosDroplatam> {
  const porUsd = (await tasasUsd(supabase)).porUsd;
  const moneda = monedaPublicaciones(pais.codigo, porUsd);
  let filas: Fila[];
  try {
    filas = await traerTodasLasFilas<Fila>((d, h) =>
      supabase
        .from("droplatam_publicaciones")
        .select(
          "id, dropi_id, nombre, tipo, categoria, foto_url, precio, precio_sugerido, stock, stock_privado, privatizaciones, ventas_dropshippers, ventas_en, archivado, privado, en_droplatam, creado_en_dropi, ultima_vez, sugerencia, producto:skus_maestros!droplatam_publicaciones_sku_maestro_id_fkey(id, codigo, nombre, foto_url, tipo, numero, codigo_barras), sugerido:skus_maestros!droplatam_publicaciones_sugerido_sku_id_fkey(id, codigo, nombre, foto_url, tipo, numero, codigo_barras)",
        )
        .eq("pais_id", pais.id)
        .order("nombre")
        .order("id")
        .range(d, h),
    );
  } catch (e) {
    if (/droplatam_publicaciones|schema cache|does not exist/i.test(String((e as { message?: string })?.message ?? e)))
      return { publicaciones: [], moneda, ultimaLectura: null, ventasLeidas: null, fulfillment: null, fulfillmentPaga: "nosotros", faltaMigracion: true };
    throw e;
  }

  const plataforma = await leerFulfillmentPlataforma(supabase, pais.id, "droplatam");
  const fulfillmentPaga = plataforma?.paga ?? "nosotros";
  const fulfillment = fulfillmentQueCuenta(plataforma?.monto == null ? null : fulfillmentEnMoneda(plataforma.monto, plataforma.moneda, pais.codigo, porUsd), fulfillmentPaga);

  // El costo de cada producto vinculado: el de su publicación de Dropi del país (la más reciente con costo).
  const vinculados = [...new Set(filas.map((f) => uno(f.producto)?.id).filter((x): x is string => !!x))];
  const costos = new Map<string, number>();
  if (vinculados.length) {
    const { data } = await supabase
      .from("dropi_publicaciones")
      .select("sku_maestro_id, costo_mercancia, actualizado_en")
      .eq("pais_id", pais.id)
      .in("sku_maestro_id", vinculados)
      .not("costo_mercancia", "is", null)
      .order("actualizado_en", { ascending: false });
    for (const p of data ?? []) if (!costos.has(p.sku_maestro_id as string)) costos.set(p.sku_maestro_id as string, Number(p.costo_mercancia));
  }

  // Las ventas netas de 30 días de cada producto (de `plataforma_ventas_diarias`).
  const hoy = hoyMexico();
  const ventasLeidas = filas.reduce<string | null>((max, f) => (f.ventas_en && (!max || f.ventas_en > max) ? f.ventas_en : max), null);
  const ventas30 = new Map<string, number>();
  if (ventasLeidas) {
    const dias = await traerTodasLasFilas<{ producto_id: string; salidas: number; devueltas: number }>((d, h) =>
      supabase
        .from("plataforma_ventas_diarias")
        .select("producto_id, salidas, devueltas")
        .eq("pais_id", pais.id)
        .eq("plataforma", "droplatam")
        .gte("dia", restarDias(hoy, 29))
        .order("producto_id")
        .order("dia")
        .range(d, h),
    ).catch(() => []);
    for (const v of dias) ventas30.set(v.producto_id, (ventas30.get(v.producto_id) ?? 0) + Number(v.salidas) - Number(v.devueltas));
  }

  const [{ camino, cotizando, etapasCotizando }, { reglas }] = await Promise.all([
    vinculados.length ? cargarEnCamino(supabase, pais.id, usuario) : { camino: new Map(), cotizando: new Map(), etapasCotizando: new Map() },
    cargarReglas(supabase),
  ]);

  const publicaciones = filas.map((f): FilaPublicacionDroplatam => {
    const producto = aProducto(uno(f.producto));
    const precio = num(f.precio);
    const costo = producto ? (costos.get(producto.id) ?? null) : null;
    const m = margenEffi(precio, costo, fulfillment);
    const viene = producto ? camino.get(producto.id) : undefined;
    const privatizaciones = privatizacionesConVentas(
      normalizarPrivatizaciones(f.privatizaciones),
      f.ventas_en ? normalizarVentasDropshippers(f.ventas_dropshippers) : null,
      f.creado_en_dropi,
      hoy,
      reglas,
    );
    const activo = f.en_droplatam && !f.archivado;
    return {
      id: f.id,
      idDroplatam: f.dropi_id,
      nombre: f.nombre,
      tipoDropi: f.tipo ?? "",
      categoria: f.categoria ?? "",
      fotoUrl: f.foto_url,
      precio,
      precioSugerido: num(f.precio_sugerido),
      costo,
      fulfillment,
      fulfillmentPaga,
      utilidad: m?.utilidad ?? null,
      margen: m?.margen ?? null,
      stock: f.stock,
      stockPrivado: f.stock_privado,
      archivado: f.archivado,
      privado: f.privado,
      conectado: f.en_droplatam,
      ultimaVez: f.ultima_vez,
      ventas30: ventasLeidas ? (ventas30.get(f.dropi_id) ?? 0) : null,
      privatizaciones,
      verificarDropshipper: activo && privatizaciones.some((x) => x.verificar),
      producto,
      sugerido: producto ? null : aProducto(uno(f.sugerido)),
      sugerencia: producto ? null : f.sugerencia,
      enCamino: viene?.unidades ?? 0,
      llegadaCamino: viene?.llegada ?? null,
      sinFechaCamino: viene?.sinFecha ?? 0,
      sinEnvioCamino: viene?.sinEnvio ?? 0,
      enCotizacion: producto ? (cotizando.get(producto.id) ?? 0) : 0,
      etapaCotizacion: producto ? (etapasCotizando.get(producto.id) ?? null) : null,
    };
  });
  const ultimaLectura = filas.filter((f) => f.en_droplatam).reduce<string | null>((max, f) => (!max || f.ultima_vez > max ? f.ultima_vez : max), null);
  return { publicaciones, moneda, ultimaLectura, ventasLeidas, fulfillment, fulfillmentPaga, faltaMigracion: false };
}
