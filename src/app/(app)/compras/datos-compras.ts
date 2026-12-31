import { cookies } from "next/headers";
import { createServiceClient } from "@/lib/supabase/server";
import { plazosTransitoDeRutas } from "@/lib/compras/plazos";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { getUsuarioActual } from "@/lib/auth";
import { filtrarPaises, puedeVerPais } from "@/lib/paises-permitidos";
import { productoDeCompra } from "@/lib/compras/foto-producto";
import { cargarFotosDeProductos, type FotosDeProductos } from "@/lib/compras/fotos-productos-datos";
import type { FilaCompra } from "./def-compras";
import { SIN_RESTRICCIONES, dentroDelAlcance, enmascarar, restriccionesDe, type RestriccionesCompras } from "./permisos-compras";
import type { DestinoCatalogo } from "./tiendas";
import { COLUMNAS_ESPECIFICACIONES, especificacionesDeFila, textoEspecificaciones, type Especificaciones } from "@/lib/proveedor/especificaciones";

/** La cookie con la última vista elegida (todos, un país o Importadora), para que se mantenga al cambiar de pestaña. */
export const COOKIE_VISTA_COMPRAS = "compras-vista";

const COLUMNAS =
  "id, tipo, codigo, nombre, foto_url, etapa, etapa_desde, prioridad, estado, proveedor, agente_envio, venta_importacion, tiendas, qty_total, monto_total, primer_pago, segundo_pago, pagado_a_proveedor, anulada_en, anulada_por, motivo_anulacion, factura, financiamiento, fecha_limite, fecha_llegada, fecha_llegada_puerto, fecha_pago_1, fecha_pago_2, fecha_envio, planificacion, via_envio, etiquetas, responsable_nombre, creador_nombre, asignado_a, creado_por, descripcion, url_producto, nota_proveedor, paises_destino, fecha_inicio, cerrado_en, creado_en, paises(codigo), perfiles(nombre, email), numero, wms_compra_items(cantidad_pedida, creado_en, sku_maestro_id, skus_maestros(codigo, nombre))";

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const uno = <T,>(r: unknown): T | null => (Array.isArray(r) ? ((r[0] as T) ?? null) : ((r as T) ?? null));
const txt = (v: unknown) => (v as string | null) ?? null;

/** Los productos vinculados a una compra, en el orden en que se agregaron. */
function lineasDe(items: unknown, categorias: Map<string, string>, fotos: Map<string, string>): Pick<FilaCompra, "productos" | "lineas"> {
  const filas = ((items as { cantidad_pedida: number; creado_en: string; sku_maestro_id: string; skus_maestros: unknown }[] | null) ?? [])
    .slice()
    .sort((a, b) => a.creado_en.localeCompare(b.creado_en));
  const lineas = filas.map((i) => {
    const sku = uno<{ codigo: string; nombre: string }>(i.skus_maestros);
    return {
      codigo: sku?.codigo ?? "",
      nombre: sku?.nombre ?? "",
      cantidad: Number(i.cantidad_pedida),
      categoria: categorias.get(sku?.codigo ?? "") ?? null,
      foto: fotos.get(i.sku_maestro_id) ?? null,
    };
  });
  return { productos: lineas.length, lineas };
}

/** La foto comercial de la compra (la de Producto): la de su primer producto con foto o, sin productos, la del producto con su
 * mismo nombre. La foto real del proveedor es otra (`fotoUrl`). */
function conFotoComercial(nombre: string, l: Pick<FilaCompra, "productos" | "lineas">, fotos: FotosDeProductos): Pick<FilaCompra, "productos" | "lineas" | "fotoComercial"> {
  const deLinea = l.lineas.find((x) => x.foto)?.foto ?? null;
  if (deLinea || l.lineas.length) return { ...l, fotoComercial: deLinea };
  const parecido = nombre ? productoDeCompra(nombre, null, fotos.indice) : null;
  return { ...l, fotoComercial: parecido ? (fotos.porId.get(parecido.id) ?? null) : null };
}

export interface DatosCompras {
  compras: FilaCompra[];
  paises: { id: string; codigo: string; nombre: string }[];
  /** 'todos', el código de un país o 'importacion'. */
  vista: string;
  error: boolean;
  /** Si la persona puede ver Compras Importadora (sus países permitidos, migración 0087). */
  verImportadora: boolean;
  /** Lo que su rol (o ella misma) tiene limitado dentro de Compras (Usuarios y roles › Afinar). Los datos que no ve ya no vienen en `compras`. */
  restricciones: RestriccionesCompras;
}

/** Las fallas: el último comentario «Inconveniente: …» de cada compra. */
async function cargarInconvenientes(): Promise<Map<string, string>> {
  const inconvenientes = new Map<string, string>();
  const { data: marcados } = await createServiceClient()
    .from("wms_compra_comentarios")
    .select("compra_id, texto, creado_en")
    .ilike("texto", "inconveniente%")
    .order("creado_en", { ascending: false });
  for (const m of marcados ?? []) {
    const texto = String(m.texto).replace(/^inconveniente\s*:?\s*/i, "").trim();
    if (!inconvenientes.has(m.compra_id) && texto) inconvenientes.set(m.compra_id, texto);
  }
  return inconvenientes;
}

/** La categoría de cada producto (taxonomía de Shopify, migración 0113), por su SKU. Sin la migración, ninguna. */
async function cargarCategoriasPorSku(): Promise<Map<string, string>> {
  const categorias = new Map<string, string>();
  try {
    const supabase = createServiceClient();
    const conCategoria = await traerTodasLasFilas<{ codigo: string; categorias_productos: unknown }>((desde, hasta) =>
      supabase.from("skus_maestros").select("codigo, categorias_productos(ruta)").not("categoria_id", "is", null).order("id").range(desde, hasta),
    );
    for (const p of conCategoria) {
      const ruta = uno<{ ruta: string }>(p.categorias_productos)?.ruta;
      if (ruta) categorias.set(p.codigo, ruta);
    }
  } catch {
    // Sin la migración 0113: sin categorías.
  }
  return categorias;
}

/**
 * Las compras de la vista pedida (`?ver=`, o la última elegida): todos los países, uno solo o Importadora (que nunca se
 * mezcla con las de un país). La usan Informe, Compras y Tiempos y fallas.
 */
export async function cargarCompras(ver: string | string[] | undefined): Promise<DatosCompras> {
  const supabase = createServiceClient();
  // Lo que no depende de la vista arranca ya y se espera al final, en paralelo con las compras (antes iba una consulta tras
  // otra: compras → comentarios → categorías).
  const inconvenientesP = cargarInconvenientes();
  const categoriasP = cargarCategoriasPorSku();
  const fotosP = cargarFotosDeProductos(supabase);
  const paisesP = supabase.from("paises").select("id, codigo, nombre").order("nombre");
  // Solo los países que la persona puede ver (y Importadora si la tiene): lo demás no se pide a la base.
  const usuario = await getUsuarioActual();
  const permitidos = usuario?.paisesPermitidos ?? null;
  const restricciones = restriccionesDe(usuario?.afinado.compras);
  const verImportadora = puedeVerPais(permitidos, null);
  const { data: paisesBd } = await paisesP;
  const paises = filtrarPaises(permitidos, (paisesBd ?? []) as DatosCompras["paises"]);
  const guardada = (await cookies()).get(COOKIE_VISTA_COMPRAS)?.value;
  const pedido = typeof ver === "string" ? ver : (guardada ?? "todos");
  const vista = paises.some((p) => p.codigo === pedido) ? pedido : "todos";
  const paisVista = paises.find((p) => p.codigo === vista) ?? null;

  let filas: Record<string, unknown>[] = [];
  let error = false;
  try {
    // «Todos» con países limitados: solo los suyos (sin ninguno, nada).
    if (vista === "todos" && permitidos !== null && paises.length === 0) filas = [];
    else {
      const leer = (columnas: string) =>
        traerTodasLasFilas<Record<string, unknown>>((desde, hasta) => {
          let q = supabase.from("wms_compras").select(columnas);
          if (vista === "importacion") q = q.eq("tipo", "importacion");
          else if (paisVista) q = q.eq("tipo", "pais").eq("pais_id", paisVista.id);
          else if (permitidos !== null) q = q.eq("tipo", "pais").in("pais_id", paises.map((p) => p.id));
          else q = q.eq("tipo", "pais");
          return q.order("creado_en", { ascending: false }).range(desde, hasta) as unknown as PromiseLike<{ data: Record<string, unknown>[] | null; error: unknown }>;
        });
      // Sin la migración 0270 (`etapa_desde`) la lista se ve igual, sin el plazo de cada etapa.
      // Quién paga cada pago (migración 1005): sin ella la lista carga igual, sin esas dos columnas.
      filas = await leer(`${COLUMNAS}, pago1_quien, pago2_quien`).catch(() =>
        leer(COLUMNAS).catch(() =>
          // Sin las migraciones recientes (la fecha de llegada a puerto o `etapa_desde`) la lista carga igual, sin esas columnas.
          leer(COLUMNAS.replace(" fecha_llegada_puerto,", "")).catch(() => leer(COLUMNAS.replace(" fecha_llegada_puerto,", "").replace(" etapa_desde,", ""))),
        ),
      );
    }
  } catch {
    error = true;
  }

  const [inconvenientes, categorias, fotos, cajasDeProveedor, recepciones] = await Promise.all([
    error ? new Map<string, string>() : inconvenientesP,
    error ? new Map<string, string>() : categoriasP,
    fotosP,
    error ? new Map<string, DelProveedor>() : cargarCajasDeProveedor(supabase),
    error ? new Map<string, string>() : cargarRecepciones(supabase),
  ]);

  // Qué compras alcanza: todas, o solo las asignadas o creadas por la persona (lo decide su rol en Usuarios y roles › Afinar).
  const alcanzadas = usuario
    ? filas.filter((c) =>
        dentroDelAlcance(
          restricciones.alcance,
          { asignadoId: txt(c.asignado_a), creadoPorId: txt(c.creado_por), responsableNombre: txt(c.responsable_nombre), creadorNombre: txt(c.creador_nombre) },
          usuario,
        ),
      )
    : filas;

  const compras: FilaCompra[] = alcanzadas.map((c) => {
    const asignado = uno<{ nombre: string | null; email: string }>(c.perfiles);
    return enmascarar({
      id: String(c.id),
      tipo: String(c.tipo),
      paisCodigo: uno<{ codigo: string }>(c.paises)?.codigo ?? null,
      codigo: txt(c.codigo),
      nombre: String(c.nombre),
      fotoUrl: txt(c.foto_url),
      etapa: String(c.etapa),
      etapaDesde: txt(c.etapa_desde),
      prioridad: txt(c.prioridad),
      estado: String(c.estado),
      proveedor: txt(c.proveedor),
      agenteEnvio: txt(c.agente_envio),
      ventaImportacion: c.venta_importacion === true,
      anulada: c.anulada_en ? { en: String(c.anulada_en), por: txt(c.anulada_por), motivo: txt(c.motivo_anulacion) } : null,
      tiendas: (c.tiendas as string[] | null) ?? [],
      qtyTotal: num(c.qty_total),
      cajasProveedor: cajasDeProveedor.get(String(c.id))?.cajas ?? null,
      etiquetasCajas: cajasDeProveedor.get(String(c.id))?.etiquetas ?? 0,
      especificaciones: cajasDeProveedor.get(String(c.id))?.especificaciones ?? null,
      conPortal: cajasDeProveedor.has(String(c.id)),
      montoTotal: num(c.monto_total),
      primerPago: num(c.primer_pago),
      segundoPago: num(c.segundo_pago),
      pago1Quien: txt(c.pago1_quien),
      pago2Quien: txt(c.pago2_quien),
      pagadoAProveedor: num(c.pagado_a_proveedor),
      factura: c.factura === true,
      financiamiento: c.financiamiento === true,
      fechaLimite: txt(c.fecha_limite),
      fechaLlegada: txt(c.fecha_llegada),
      fechaLlegadaPuerto: txt(c.fecha_llegada_puerto),
      recepcionadoEl: recepciones.get(String(c.id)) ?? null,
      fechaPago1: txt(c.fecha_pago_1),
      fechaPago2: txt(c.fecha_pago_2),
      fechaEnvio: txt(c.fecha_envio),
      inconveniente: inconvenientes.get(String(c.id)) ?? null,
      planificacion: txt(c.planificacion),
      asignadoNombre: asignado ? asignado.nombre || asignado.email : txt(c.responsable_nombre),
      viaEnvio: (c.via_envio as string[] | null) ?? [],
      etiquetas: (c.etiquetas as string[] | null) ?? [],
      creadorNombre: txt(c.creador_nombre),
      descripcion: txt(c.descripcion),
      urlProducto: txt(c.url_producto),
      notaProveedor: txt(c.nota_proveedor),
      paisesDestino: (c.paises_destino as string[] | null) ?? [],
      fechaInicio: txt(c.fecha_inicio),
      cerradoEn: txt(c.cerrado_en),
      creadoEn: String(c.creado_en),
      numero: Number(c.numero),
      ...conFotoComercial(String(c.nombre ?? ""), lineasDe(c.wms_compra_items, categorias, fotos.porId), fotos),
    }, restricciones);
  });

  return { compras, paises, vista, error, verImportadora, restricciones: usuario ? restricciones : SIN_RESTRICCIONES };
}

/** Lo que el proveedor anotó de una compra en su portal. */
interface DelProveedor {
  cajas: number | null;
  etiquetas: number;
  especificaciones: Especificaciones | null;
}

/**
 * Las cajas («Cartons»), las especificaciones del producto y las imágenes de etiqueta de cada compra que está en el portal de un proveedor (16 nov 2026, pedido de Hernán para Francis): las que anotó el proveedor o el equipo, que es lo
 * mismo. Una compra que está en el portal sale aunque todavía no tenga cajas (`cajas` null): es la que se puede anotar. Sin la migración 1266 no salen las especificaciones, y sin la 0299 (o si falla) la lista se ve igual, sin esas columnas.
 */
async function cargarCajasDeProveedor(supabase: ReturnType<typeof createServiceClient>): Promise<Map<string, DelProveedor>> {
  const mapa = new Map<string, DelProveedor>();
  const leer = (columnas: string) =>
    traerTodasLasFilas<Record<string, unknown> & { compra_id: string; cajas: number | null; etiquetas_rutas: string[] | null }>(
      (desde, hasta) =>
        supabase.from("proveedor_pedidos").select(columnas).eq("visible", true).order("compra_id").range(desde, hasta) as unknown as PromiseLike<{
          data: (Record<string, unknown> & { compra_id: string; cajas: number | null; etiquetas_rutas: string[] | null })[] | null;
          error: unknown;
        }>,
    );
  try {
    const base = "compra_id, cajas, etiquetas_rutas";
    const filas = await leer(`${base}, ${COLUMNAS_ESPECIFICACIONES}`).catch(() => leer(base));
    for (const f of filas) {
      const e = especificacionesDeFila(f);
      mapa.set(f.compra_id, { cajas: f.cajas == null ? null : Number(f.cajas), etiquetas: (f.etiquetas_rutas ?? []).length, especificaciones: textoEspecificaciones(e) ? e : null });
    }
  } catch {
    // Sin la migración: la lista sigue igual.
  }
  return mapa;
}

/**
 * El día en que Despacho recibió cada compra (26 dic 2026): el de su llegada a puerto más reciente, si ya lo confirmó. Si volvió a llegar y sigue por recibir, no cuenta el de la llegada anterior.
 * Sin la migración 1225 (o si falla) la lista se ve igual, sin ese dato.
 */
async function cargarRecepciones(supabase: ReturnType<typeof createServiceClient>): Promise<Map<string, string>> {
  const mapa = new Map<string, string>();
  try {
    const filas = await traerTodasLasFilas<{ compra_id: string; recepcionado_el: string | null }>((desde, hasta) =>
      supabase.from("compras_llegada_items").select("compra_id, recepcionado_el, compras_llegadas!inner(tipo)").eq("compras_llegadas.tipo", "puerto").order("creado_en", { ascending: false }).order("id").range(desde, hasta),
    );
    const vistas = new Set<string>();
    for (const f of filas) {
      if (vistas.has(f.compra_id)) continue;
      vistas.add(f.compra_id);
      if (f.recepcionado_el) mapa.set(f.compra_id, f.recepcionado_el);
    }
  } catch {
    // Sin la migración: la lista sigue igual.
  }
  return mapa;
}

/** Eventos de etapa y estado de las compras de la vista (para los tiempos por estado). */
export async function cargarEventos(ids?: Set<string>): Promise<{ compraId: string; campo: string; valor: string | null; ocurridoEn: string }[]> {
  const supabase = createServiceClient();
  try {
    const filas = await traerTodasLasFilas<{ compra_id: string; campo: string; valor_despues: string | null; ocurrido_en: string }>((desde, hasta) =>
      // Solo etapa y estado, que es lo que usan el tablero y los tiempos (rendimiento, 27 oct 2026: ~25 % menos filas).
      supabase.from("wms_compra_eventos").select("compra_id, campo, valor_despues, ocurrido_en").in("campo", ["etapa", "estado"]).order("ocurrido_en").order("id").range(desde, hasta),
    );
    return filas.filter((e) => !ids || ids.has(e.compra_id)).map((e) => ({ compraId: e.compra_id, campo: e.campo, valor: e.valor_despues, ocurridoEn: e.ocurrido_en }));
  } catch {
    return [];
  }
}

/** El color elegido de cada destino —antes «tienda»— (migración 0091; sin color, el automático). */
export async function cargarColoresTiendas(): Promise<Record<string, string>> {
  const { data, error } = await createServiceClient().from("wms_compras_tiendas").select("nombre, color");
  if (error) return {};
  return Object.fromEntries((data ?? []).filter((e) => e.color).map((e) => [e.nombre as string, e.color as string]));
}

/** El color elegido para cada etiqueta de Compras (por su nombre). Sin la tabla todavía (migración 0082), ninguno. */
export async function cargarColoresEtiquetas(): Promise<Record<string, string>> {
  const { data, error } = await createServiceClient().from("wms_compras_etiquetas").select("nombre, color");
  if (error) return {};
  return Object.fromEntries((data ?? []).filter((e) => e.color).map((e) => [e.nombre as string, e.color as string]));
}

/**
 * El catálogo de Destino y de Etiquetas (migración 1021): las opciones que se ofrecen aunque ninguna compra las tenga. Sin
 * la migración todavía, los destinos van sin países ni lugar (todos «Generales», por nombre).
 */
export async function cargarCatalogoCompras(): Promise<{ destinos: DestinoCatalogo[]; etiquetas: string[] }> {
  const supabase = createServiceClient();
  const [conPaises, etiquetas] = await Promise.all([supabase.from("wms_compras_tiendas").select("nombre, color, paises, orden"), supabase.from("wms_compras_etiquetas").select("nombre")]);
  const filas = conPaises.error ? ((await supabase.from("wms_compras_tiendas").select("nombre, color")).data ?? []) : (conPaises.data ?? []);
  return {
    destinos: (filas as Record<string, unknown>[]).map((d) => ({
      nombre: String(d.nombre),
      color: (d.color as string | null) ?? null,
      paises: (d.paises as string[] | undefined) ?? [],
      orden: d.orden == null ? 1000 : Number(d.orden),
    })),
    etiquetas: (etiquetas.data ?? []).map((e) => String(e.nombre)),
  };
}

/** El plazo de tránsito prometido por agente, país y vía (Compras › Envíos), para el plazo de las compras en Tracking. */
export async function cargarPlazosTransito(): Promise<Record<string, number>> {
  const { data } = await createServiceClient().from("wms_rutas_envio").select("agente, pais_codigo, via, dias_min, dias_max").eq("activo", true);
  return plazosTransitoDeRutas(
    (data ?? []).map((r) => ({
      agente: (r.agente as string | null) ?? null,
      pais: (r.pais_codigo as string | null) ?? null,
      via: String(r.via),
      diasMin: r.dias_min == null ? null : Number(r.dias_min),
      diasMax: r.dias_max == null ? null : Number(r.dias_max),
    })),
  );
}
