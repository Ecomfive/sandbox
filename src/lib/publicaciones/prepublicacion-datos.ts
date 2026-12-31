import type { SupabaseClient } from "@supabase/supabase-js";
import { hoyPanama } from "@/lib/af4/fecha";
import { conTtl } from "@/lib/cache-ttl";
import { enlaceCompetencia } from "@/lib/competencia/enlace-competencia";
import { ETAPAS_EN_MARCHA, llegadaDeCompra } from "@/lib/compras/en-camino";
import { cargarTiempos, claveTransito } from "@/lib/compras/tiempos-datos";
import { monedaDePais, tasasUsd } from "@/lib/moneda/tipo-cambio";
import { plataformaDe, type PlataformaId } from "@/lib/plataformas";
import { formatearNombreProducto } from "@/lib/producto/nombre-producto";
import { COLUMNAS_ESPECIFICACIONES, especificacionesDeFila, SIN_ESPECIFICACIONES, textoEspecificaciones, type Especificaciones } from "@/lib/proveedor/especificaciones";
import { traerTodasConError, traerTodasLasFilas } from "@/lib/supabase/paginar";
import type { OpcionesCrear } from "./crear-dropi";
import { fulfillmentDePais, fulfillmentEnMoneda, leerFulfillmentPlataforma } from "./fulfillment-pais";
import { opcionesParaCrear } from "./opciones-crear";
import { CLASE_ACTIVA, esArticuloDeOficina } from "./por-publicar";
import {
  costoMercancia,
  datosQueFaltan,
  destinoEntra,
  DIAS_EN_BODEGA,
  DIAS_PUBLICADO,
  estadoDe,
  faltantesDe,
  lugarDeCompra,
  medidaEnCm,
  pesoEnGramos,
  sugerirPrecio,
  type DatosPrepublicacion,
  type EstadoPrepublicacion,
  type Falta,
  type Lugar,
  type PrecioSugerido,
} from "./prepublicacion";
import { competidoresDe, competidorMasBarato, indexarCatalogo, type CatalogoIndexado, type Competidor } from "./prepublicacion-competencia";
import { cargarProductosProveedor } from "./proveedor-datos";
import { leerPublicacionesPais } from "./publicaciones-pais";
import { cargarReglas } from "./reglas-datos";

export interface CompraPrepublicacion {
  id: string;
  numero: number;
  codigo: string | null;
  etapa: string;
  lugar: Lugar;
  unidades: number;
  /** Costo real por unidad, en dólares. */
  costoUsd: number | null;
  llegada: string | null;
  destinos: string[];
  /** La «Foto real» de la compra, si es de un solo producto. */
  foto: string | null;
}

/** La ficha que dejó el proveedor en su portal: la foto real y las especificaciones de una unidad. */
export interface FichaProveedor {
  /** N.º de la orden de compra de donde sale. */
  numero: number;
  especificaciones: Especificaciones;
  foto: string | null;
}

export interface FilaPrepublicacion {
  /** El producto (`skus_maestros`), siempre el principal. */
  id: string;
  codigo: string;
  producto: string;
  numero: number | null;
  barras: string | null;
  estado: EstadoPrepublicacion;
  lugar: Lugar;
  compras: CompraPrepublicacion[];
  unidades: number;
  llegada: string | null;
  datos: DatosPrepublicacion;
  bodegaId: number | null;
  /** Lo que mandó el proveedor desde su portal; null si no mandó nada. */
  proveedor: FichaProveedor | null;
  /** Las direcciones de las fotos, la principal primero. */
  fotos: string[];
  costoRealUsd: number | null;
  costo: number | null;
  precio: number | null;
  precioSugerido: number | null;
  sugerencia: PrecioSugerido | null;
  aprobado: { por: string; en: string; costo: number | null } | null;
  competidores: Competidor[];
  masBarato: Competidor | null;
  faltanDatos: string[];
  falta: Falta[];
  /** Lo que se mandó a crear a Dropi y todavía no tiene ID. */
  envio: { estado: "pendiente" | "error" | "borrador"; error: string | null } | null;
  /** Los IDs que ya tuvo en esta plataforma y hoy no están activos. */
  anteriores: string[];
  publicadoId: string | null;
}

export interface DatosPagina {
  filas: FilaPrepublicacion[];
  moneda: string;
  fulfillment: { monto: number | null; cuenta: number; paga: "nosotros" | "dropshipper" };
  margenMinimo: number;
  opciones: OpcionesCrear;
  /** Cuándo se leyó por última vez el catálogo de la competencia; null si nunca. */
  competenciaLeida: string | null;
  faltaMigracion: boolean;
}

const BUCKET = "wms-productos";
export const urlDeFoto = (ruta: string) => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${ruta}`;
/** La ruta en nuestro Storage de una dirección pública; null si no es de ahí. */
export function rutaDeFoto(url: string | null): string | null {
  const base = urlDeFoto("");
  return url && url.startsWith(base) ? decodeURIComponent(url.slice(base.length).split("?")[0]) : null;
}

const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number(v));

const TABLA_COMPETENCIA: Record<PlataformaId, { tabla: string; ids: string }> = {
  dropi: { tabla: "competencia_productos", ids: "proveedor_dropi_id" },
  drop: { tabla: "drop_competencia_productos", ids: "drop_producto_id" },
  effi: { tabla: "effi_competencia_productos", ids: "proveedor_effi_id" },
  dunamixfy: { tabla: "dunamixfy_competencia_productos", ids: "dunamixfy_producto_id" },
  droplatam: { tabla: "droplatam_competencia_productos", ids: "proveedor_dropi_id" },
};

/** El catálogo de la competencia de una plataforma del país, ya indexado. Se guarda unos minutos: es el mismo para todos y solo cambia al leer la plataforma. */
const cargarCatalogo = conTtl(
  300_000,
  (clave: string) => clave,
  async (_clave: string, supabase: SupabaseClient, pais: { id: string; codigo: string }, plataforma: PlataformaId): Promise<{ indice: CatalogoIndexado; leido: string | null }> => {
    const { tabla, ids } = TABLA_COMPETENCIA[plataforma];
    const filas = await traerTodasLasFilas<Record<string, unknown>>(
      (d, h) =>
        supabase.from(tabla).select(`id, proveedor_nombre, nombre, foto_url, foto_huella, precio, stock, ultima_vez, ${ids}`).eq("pais_id", pais.id).eq("estado", "activo").eq("es_nuestro", false).order("id").range(d, h) as unknown as PromiseLike<{
          data: Record<string, unknown>[] | null;
          error: unknown;
        }>,
    );
    const leido = filas.reduce<string | null>((m, f) => (f.ultima_vez && (m === null || (f.ultima_vez as string) > m) ? (f.ultima_vez as string) : m), null);
    const indice = indexarCatalogo(
      filas.map((f) => ({
        id: f.id as string,
        proveedor: (f.proveedor_nombre as string | null) ?? "—",
        nombre: String(f.nombre ?? ""),
        foto: (f.foto_url as string | null) ?? null,
        huella: (f.foto_huella as string | null) ?? null,
        precio: num(f.precio),
        stock: num(f.stock),
        url:
          enlaceCompetencia({
            plataforma,
            pais: pais.codigo,
            proveedor: (f.proveedor_nombre as string | null) ?? "",
            productoId: (f.drop_producto_id ?? f.dunamixfy_producto_id ?? null) as string | null,
            proveedorId: (f.proveedor_dropi_id ?? f.proveedor_effi_id ?? null) as number | null,
          })?.url ?? null,
      })),
    );
    return { indice, leido };
  },
);

interface FilaCompra {
  id: string;
  numero: number;
  codigo: string | null;
  etapa: string;
  etapa_desde: string | null;
  tiendas: string[] | null;
  foto_url: string | null;
  fecha_limite: string | null;
  fecha_envio: string | null;
  fecha_llegada: string | null;
  via_envio: string[] | null;
  wms_compra_items: { sku_maestro_id: string | null; cantidad_pedida: number | null; costo_unitario: number | string | null }[] | null;
}

interface FilaSku {
  id: string;
  codigo: string;
  nombre: string;
  clase: string;
  padre_id: string | null;
  numero: number | null;
  codigo_barras: string | null;
  foto_url: string | null;
  foto_huella: string | null;
  categoria_id: string | null;
  peso: number | string | null;
  unidad_peso: string | null;
  largo: number | string | null;
  ancho: number | string | null;
  alto: number | string | null;
  unidad_medida: string | null;
  palabras_clave: string | null;
}

/**
 * Todo lo que muestra Prepublicación en una plataforma del país: los productos de las compras vivas (en camino, en bodega o completadas hace poco) cuyo destino va a plataformas y que no
 * tienen una publicación activa ahí, con su costo, su competencia, el precio que se sugiere y lo que ya se preparó. Con `soloSku`, solo ese producto (para las acciones).
 */
export async function cargarPrepublicacion(supabase: SupabaseClient, pais: { id: string; codigo: string }, plataforma: PlataformaId, soloSku?: string): Promise<DatosPagina> {
  const hoy = hoyPanama();
  const moneda = monedaDePais(pais.codigo);
  const corte = new Date(Date.now() - (DIAS_EN_BODEGA + 1) * 864e5).toISOString();
  const [compras, skus, publicaciones, guardadas, tasas, tiempos, reglas, fulfDropi, fulfOtra, proveedor, catalogo, fichas] = await Promise.all([
    traerTodasLasFilas<FilaCompra>(
      (d, h) =>
        supabase
          .from("wms_compras")
          .select("id, numero, codigo, etapa, etapa_desde, tiendas, foto_url, fecha_limite, fecha_envio, fecha_llegada, via_envio, wms_compra_items(sku_maestro_id, cantidad_pedida, costo_unitario)")
          .eq("pais_id", pais.id)
          .eq("tipo", "pais")
          .is("anulada_en", null)
          .or(`etapa.in.(${[...ETAPAS_EN_MARCHA, "en_bodega"].join(",")}),and(etapa.eq.completado,etapa_desde.gte.${corte})`)
          .order("id")
          .range(d, h) as unknown as PromiseLike<{ data: FilaCompra[] | null; error: unknown }>,
    ),
    traerTodasLasFilas<FilaSku>((d, h) =>
      supabase.from("skus_maestros").select("id, codigo, nombre, clase, padre_id, numero, codigo_barras, foto_url, foto_huella, categoria_id, peso, unidad_peso, largo, ancho, alto, unidad_medida, palabras_clave").order("id").range(d, h),
    ),
    leerPublicacionesPais(supabase, pais),
    traerTodasConError<Record<string, unknown>>(
      (d, h) =>
        supabase.from("prepublicaciones").select("*, prepublicaciones_precios(*, dropi_publicaciones(estado, estado_publicacion, dropi_id))").eq("pais_id", pais.id).order("id").range(d, h) as unknown as PromiseLike<{
          data: Record<string, unknown>[] | null;
          error: unknown;
        }>,
    ),
    tasasUsd(supabase),
    cargarTiempos(),
    cargarReglas(supabase),
    plataforma === "dropi" ? fulfillmentDePais(supabase, pais.id) : Promise.resolve(null),
    plataforma === "dropi" ? Promise.resolve(null) : leerFulfillmentPlataforma(supabase, pais.id, plataformaDe(plataforma).nombre),
    cargarProductosProveedor(supabase, pais.id),
    // Sin el catálogo de la competencia la lista sale igual, sin comparar.
    cargarCatalogo(`${pais.id}|${plataforma}`, supabase, pais, plataforma).catch(() => null),
    leerFichasProveedor(supabase, pais.codigo),
  ]);

  const paga = fulfOtra?.paga ?? "nosotros";
  const monto = plataforma === "dropi" ? fulfDropi : fulfOtra?.monto != null ? fulfillmentEnMoneda(fulfOtra.monto, fulfOtra.moneda, pais.codigo, tasas.porUsd) : null;
  const fulfillment = { monto, paga, cuenta: paga === "dropshipper" ? 0 : (monto ?? 0) };
  const margenMinimo = reglas.reglas.margen_minimo;

  const porId = new Map(skus.map((s) => [s.id, s]));
  const raiz = (id: string): string => porId.get(id)?.padre_id ?? id;

  // Las compras de cada producto principal: cada línea cuenta para el suyo.
  const porProducto = new Map<string, { compras: Map<string, CompraPrepublicacion> }>();
  const deUnProducto = new Set<string>();
  for (const c of compras) {
    if (!destinoEntra(c.tiendas, plataforma)) continue;
    const lugar = lugarDeCompra(c.etapa, c.etapa_desde, hoy, ETAPAS_EN_MARCHA);
    if (!lugar) continue;
    const items = (c.wms_compra_items ?? []).filter((i) => i.sku_maestro_id);
    const productos = new Set(items.map((i) => raiz(i.sku_maestro_id!)));
    const llegada = lugar === "en_camino" ? (llegadaDeCompra(tiempos, { fechaLimite: c.fecha_limite, fechaEnvio: c.fecha_envio, vias: c.via_envio ?? [], clave: claveTransito("pais", pais.id) })?.fecha ?? null) : c.fecha_llegada;
    for (const i of items) {
      const id = raiz(i.sku_maestro_id!);
      if (soloSku && id !== soloSku) continue;
      const g = porProducto.get(id) ?? { compras: new Map() };
      const costo = num(i.costo_unitario);
      const previa = g.compras.get(c.id);
      if (previa) {
        previa.unidades += Number(i.cantidad_pedida ?? 0);
        // Las variantes de una misma compra pueden costar distinto: manda la más cara, para no quedar corto de margen.
        if (costo !== null && costo > (previa.costoUsd ?? 0)) previa.costoUsd = costo;
      } else {
        g.compras.set(c.id, { id: c.id, numero: Number(c.numero), codigo: c.codigo, etapa: c.etapa, lugar, unidades: Number(i.cantidad_pedida ?? 0), costoUsd: costo !== null && costo > 0 ? costo : null, llegada, destinos: c.tiendas ?? [], foto: productos.size === 1 ? c.foto_url : null });
      }
      // La foto y las especificaciones de la compra solo sirven si es de un solo producto.
      if (productos.size === 1 && fichas.has(c.id)) deUnProducto.add(c.id);
      porProducto.set(id, g);
    }
  }

  const aqui = new Map<string, { activas: string[]; otras: string[] }>();
  for (const p of publicaciones) {
    if (p.plataforma !== plataforma) continue;
    const id = raiz(p.skuId);
    const x = aqui.get(id) ?? { activas: [], otras: [] };
    if (p.activa) x.activas.push(p.id);
    else if (!p.borrador) x.otras.push(p.id);
    aqui.set(id, x);
  }

  type Precio = Record<string, unknown> & { plataforma: string; dropi_publicaciones?: { estado: string | null; estado_publicacion: string | null; dropi_id: string | null } | null };
  const prep = new Map((guardadas.data ?? []).map((g) => [g.sku_id as string, g]));
  const precioDe = (g: Record<string, unknown> | undefined) => ((g?.prepublicaciones_precios as Precio[] | undefined) ?? []).find((x) => x.plataforma === plataforma);

  const candidatos = [...porProducto].flatMap(([id, g]) => {
    const s = porId.get(id);
    if (!s || s.clase !== CLASE_ACTIVA || esArticuloDeOficina(s.categoria_id)) return [];
    const activas = aqui.get(id)?.activas ?? [];
    const guardada = prep.get(id);
    const precio = precioDe(guardada);
    // Lo ya publicado se va a Gestión de IDs; aquí solo se recuerda, unos días, lo que pasó por Prepublicación.
    if (activas.length) {
      const cuando = (precio?.enviado_en ?? precio?.aprobado_en) as string | null | undefined;
      if (!cuando || Date.now() - Date.parse(cuando) > DIAS_PUBLICADO * 864e5) return [];
    }
    return [{ s, g, guardada, precio, activas }];
  });

  const conPublicacion = candidatos.map((c) => c.precio?.publicacion_id as string | null | undefined).filter((x): x is string => !!x);
  const [cola, veredictos] = await Promise.all([
    conPublicacion.length
      ? supabase.from("dropi_cambios_pendientes").select("publicacion_id, estado, error").eq("tipo", "crear").in("estado", ["pendiente", "error"]).in("publicacion_id", conPublicacion)
      : Promise.resolve({ data: [] as { publicacion_id: string; estado: string; error: string | null }[] }),
    leerVeredictos(supabase, plataforma, candidatos.map((c) => c.s.id)),
  ]);
  const enCola = new Map((cola.data ?? []).map((c) => [c.publicacion_id as string, { estado: c.estado as "pendiente" | "error", error: (c.error as string | null) ?? null }]));

  const filas = candidatos.map(({ s, g, guardada, precio, activas }): FilaPrepublicacion => {
    const lista = [...g.compras.values()].sort((a, b) => Number(b.lugar === "en_bodega") - Number(a.lugar === "en_bodega") || (a.llegada ?? "9").localeCompare(b.llegada ?? "9") || b.numero - a.numero);
    const lugar = lista[0].lugar;
    const costoRealUsd = lista.find((c) => c.costoUsd !== null)?.costoUsd ?? null;
    const costo = costoMercancia(costoRealUsd, moneda, tasas.porUsd);
    // Lo que mandó el proveedor: lo de la compra más próxima que lo tenga. Lo que ya se guardó aquí manda, y después la ficha de Producto.
    const conEspecificaciones = lista.find((c) => deUnProducto.has(c.id) && textoEspecificaciones(fichas.get(c.id)!.especificaciones));
    const conFoto = lista.find((c) => deUnProducto.has(c.id) && fichas.get(c.id)!.conFoto && c.foto);
    const origen = conEspecificaciones ?? conFoto;
    const ficha: FichaProveedor | null = origen ? { numero: origen.numero, especificaciones: conEspecificaciones ? fichas.get(conEspecificaciones.id)!.especificaciones : SIN_ESPECIFICACIONES, foto: conFoto?.foto ?? null } : null;
    const nombre = ((guardada?.nombre as string | null) ?? "").trim() || formatearNombreProducto(s.nombre);
    const datos: DatosPrepublicacion = {
      nombre,
      descripcion: (guardada?.descripcion as string | null) ?? "",
      categorias: (guardada?.categorias as string[] | null) ?? [],
      peso: num(guardada?.peso) ?? ficha?.especificaciones.peso ?? pesoEnGramos(num(s.peso), s.unidad_peso),
      largo: num(guardada?.largo) ?? ficha?.especificaciones.largo ?? medidaEnCm(num(s.largo), s.unidad_medida),
      ancho: num(guardada?.ancho) ?? ficha?.especificaciones.ancho ?? medidaEnCm(num(s.ancho), s.unidad_medida),
      alto: num(guardada?.alto) ?? ficha?.especificaciones.alto ?? medidaEnCm(num(s.alto), s.unidad_medida),
    };
    const base = ficha?.foto ?? lista.find((c) => c.foto)?.foto ?? s.foto_url;
    const fotos = Array.isArray(guardada?.fotos) ? (guardada.fotos as string[]).map(urlDeFoto) : base ? [base] : [];
    const competidores = catalogo ? competidoresDe({ nombres: [...new Set([s.nombre, nombre])], huella: s.foto_huella, palabrasClave: s.palabras_clave }, catalogo.indice, veredictos.get(s.id) ?? new Map(), moneda) : [];
    const masBarato = competidorMasBarato(competidores);
    const sugerencia = sugerirPrecio({ costo, fulfillment: fulfillment.cuenta, competidor: masBarato?.equivalente ?? null, margenMinimo, moneda });
    const aprobado = precio?.aprobado_en ? { por: (precio.aprobado_por_nombre as string | null) ?? "—", en: precio.aprobado_en as string, costo: num(precio.aprobado_costo) } : null;
    const faltanDatos = datosQueFaltan(datos, plataforma);
    const pub = precio?.dropi_publicaciones ?? null;
    const publicacionId = (precio?.publicacion_id as string | null | undefined) ?? null;
    const envio = publicacionId && !activas.length && pub?.estado !== "archivado" ? (enCola.get(publicacionId) ?? (pub?.estado_publicacion === "borrador" ? { estado: "borrador" as const, error: null } : null)) : null;
    return {
      id: s.id,
      codigo: s.codigo,
      producto: s.nombre,
      numero: s.numero,
      barras: s.codigo_barras,
      estado: estadoDe({ lugar, aprobado: !!aprobado, publicado: activas.length > 0 }),
      lugar,
      compras: lista,
      unidades: lista.reduce((t, c) => t + c.unidades, 0),
      llegada: lugar === "en_camino" ? (lista.find((c) => c.llegada)?.llegada ?? null) : null,
      datos,
      bodegaId: num(guardada?.bodega_id),
      proveedor: ficha,
      fotos,
      costoRealUsd,
      costo,
      precio: num(precio?.precio_venta),
      precioSugerido: num(precio?.precio_sugerido),
      sugerencia,
      aprobado,
      competidores,
      masBarato,
      faltanDatos,
      falta: faltantesDe({ lugar, aprobado: !!aprobado, fotos: fotos.length, faltanDatos: faltanDatos.length }),
      envio,
      anteriores: [...new Set(aqui.get(s.id)?.otras ?? [])],
      publicadoId: activas[0] ?? null,
    };
  });

  const orden: Record<EstadoPrepublicacion, number> = { bodega: 0, por_aprobar: 1, aprobado: 2, publicado: 3 };
  filas.sort((a, b) => orden[a.estado] - orden[b.estado] || a.falta.length - b.falta.length || (a.llegada ?? "9").localeCompare(b.llegada ?? "9") || a.datos.nombre.localeCompare(b.datos.nombre, "es"));
  return {
    filas,
    moneda,
    fulfillment,
    margenMinimo,
    opciones: opcionesParaCrear(proveedor?.productos.values() ?? [], pais.codigo),
    competenciaLeida: catalogo?.leido ?? null,
    faltaMigracion: !!guardadas.error,
  };
}

/** Lo que el proveedor anotó en su portal, por compra. Sin la migración 1266 (o si falla), nada: la lista sale igual con lo de Producto. */
async function leerFichasProveedor(supabase: SupabaseClient, paisCodigo: string): Promise<Map<string, { especificaciones: Especificaciones; conFoto: boolean }>> {
  const { data } = await traerTodasConError<Record<string, unknown>>(
    (d, h) =>
      supabase
        .from("proveedor_pedidos")
        .select(`compra_id, foto_real_ruta, ${COLUMNAS_ESPECIFICACIONES}`)
        .eq("visible", true)
        .eq("pais_codigo", paisCodigo)
        .or("foto_real_ruta.not.is.null,contenido_cantidad.not.is.null,peso_g.not.is.null,largo_cm.not.is.null,ancho_cm.not.is.null,alto_cm.not.is.null")
        .order("compra_id")
        .range(d, h) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>,
  );
  return new Map((data ?? []).map((f) => [f.compra_id as string, { especificaciones: especificacionesDeFila(f), conFoto: !!f.foto_real_ruta }]));
}

/** Lo que ya se decidió a mano en Análisis de competencia sobre cada producto nuestro: por producto, el veredicto de cada competidor. */
async function leerVeredictos(supabase: SupabaseClient, plataforma: PlataformaId, ids: string[]): Promise<Map<string, Map<string, string>>> {
  const salida = new Map<string, Map<string, string>>();
  const tandas = Array.from({ length: Math.ceil(ids.length / 100) }, (_, i) => ids.slice(i * 100, i * 100 + 100));
  const respuestas = await Promise.all(tandas.map((t) => supabase.from("competencia_verificaciones").select("producto_id, nuestro_id, veredicto").eq("plataforma", plataforma).in("nuestro_id", t).limit(1000)));
  for (const v of respuestas.flatMap((r) => r.data ?? [])) {
    const m = salida.get(v.nuestro_id as string) ?? new Map<string, string>();
    m.set(v.producto_id as string, v.veredicto as string);
    salida.set(v.nuestro_id as string, m);
  }
  return salida;
}
