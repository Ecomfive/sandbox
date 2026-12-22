// Generar cambio de producto (2 dic 2026, migración 0384): lo que lee el servidor. Las opciones por las que se puede cambiar cada línea (con el precio de
// Shopify y el stock de la bodega de la tienda), los cambios de un pedido con su estado (del reparto o de la guía) y los cambios por despachar.
// Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { mismaTiendaUnidad, zonaDeEtiquetas } from "./ordenes-finanzas";
import { NOMBRE_DE_DOS } from "./unidades-pack";
import {
  diasDesdeEntrega,
  estadoCambio,
  opcionesCambio,
  pedidoCambiable,
  textoMotivo,
  textoPlazo,
  zonaCambio,
  type MotivoCambio,
  type OpcionCambio,
  type RetiroEstado,
  type TipoCambio,
  type VarianteCambio,
  type ZonaCambio,
} from "./cambios-producto";

export interface Bodega {
  id: string;
  nombre: string;
}

/** La bodega de donde sale la tienda: la elegida en su conexión o, si no tiene, la bodega «Despacho» propia y activa de su país. */
export async function bodegaDeTienda(supabase: SupabaseClient, unidadId: string): Promise<Bodega | null> {
  // En dos pasos: `bodega_id` no tiene llave hacia `wms_bodegas` (0957), así que pedirla anidada da error y se perdería la elegida.
  const { data: con } = await supabase.from("ven_tiendas_conexion").select("bodega_id").eq("unidad_id", unidadId).maybeSingle();
  if (con?.bodega_id) {
    const { data: elegida } = await supabase.from("wms_bodegas").select("id, nombre").eq("id", con.bodega_id as string).maybeSingle();
    if (elegida) return { id: elegida.id as string, nombre: elegida.nombre as string };
  }
  const { data: u } = await supabase.from("fin_unidades").select("pais_id").eq("id", unidadId).maybeSingle();
  if (!u?.pais_id) return null;
  const { data } = await supabase.from("wms_bodegas").select("id, nombre").eq("codigo", "despacho").eq("tipo", "propia").eq("activa", true).eq("pais_id", u.pais_id as string).limit(1).maybeSingle();
  return data ? { id: data.id as string, nombre: data.nombre as string } : null;
}

/** Lo disponible de esos productos en la bodega (los que no tienen fila, 0). */
export async function disponibles(supabase: SupabaseClient, bodegaId: string, skuIds: string[]): Promise<Map<string, number>> {
  const ids = [...new Set(skuIds)];
  const salida = new Map<string, number>(ids.map((i) => [i, 0]));
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await supabase.from("wms_stock").select("sku_maestro_id, disponible").eq("bodega_id", bodegaId).in("sku_maestro_id", ids.slice(i, i + 200));
    for (const s of (data ?? []) as { sku_maestro_id: string; disponible: number | string }[]) salida.set(s.sku_maestro_id, Number(s.disponible) || 0);
  }
  return salida;
}

/** La tienda de Shopify (tabla `tiendas`) de una unidad de Finanzas. */
async function tiendaDeUnidad(supabase: SupabaseClient, unidadNombre: string): Promise<string | null> {
  const { data } = await supabase.from("tiendas").select("id, nombre");
  return ((data ?? []) as { id: string; nombre: string }[]).find((t) => mismaTiendaUnidad(t.nombre, unidadNombre))?.id ?? null;
}

export interface LineaCambiable {
  linea: number;
  producto: string;
  cantidad: number;
  /** Unidades físicas de la línea (un 2x1 son 2). */
  unidades: number;
  precio: number | null;
  /** El producto nuestro de la línea (para reingresar el retiro). */
  skuMaestroId: string | null;
  /** Si no se puede cambiar, por qué. */
  motivo: string | null;
  opciones: Record<TipoCambio, OpcionCambio[]>;
}

export interface DatosGenerarCambio {
  numeroSiguiente: string | null;
  zona: ZonaCambio | null;
  plazo: { dias: number | null; fuera: boolean; texto: string };
  bodega: string | null;
  lineas: LineaCambiable[];
  /** Cuántos cambios activos tiene: con 1, el siguiente solo por envío equivocado. */
  activos: number;
  error?: string;
}

interface VarianteFila {
  id: string;
  shopify_producto_id: number | null;
  producto_titulo: string;
  variante_titulo: string | null;
  sku: string | null;
  precio: number | string | null;
  sku_maestro_id: string | null;
  no_fisico: boolean | null;
  estado_shopify: string | null;
  en_shopify: boolean | null;
}

/** Lo que necesita el formulario «Generar cambio» de un pedido (se pide al abrirlo). */
export async function datosGenerarCambio(supabase: SupabaseClient, orden: { id: string; numero: string; unidad_id: string; unidadNombre: string; etiquetas: string | null; estado_entrega: string | null; fase: string | null; entregada_en: string | null; shopify_entregado_en: string | null }): Promise<DatosGenerarCambio> {
  const zona = zonaCambio(zonaDeEtiquetas(orden.etiquetas));
  const dias = diasDesdeEntrega(orden.entregada_en ?? orden.shopify_entregado_en);
  const plazo = { dias, ...textoPlazo(dias) };
  const vacio: DatosGenerarCambio = { numeroSiguiente: null, zona, plazo, bodega: null, lineas: [], activos: 0 };
  const noCambiable = pedidoCambiable(orden);
  if (noCambiable) return { ...vacio, error: noCambiable };
  const [{ data: lineas }, { data: existentes }, bodega, tiendaId] = await Promise.all([
    supabase.from("ven_orden_lineas").select("linea, producto, cantidad, sku, sku_maestro_id, es_servicio").eq("orden_id", orden.id).order("linea"),
    supabase.from("ven_cambios").select("secuencia, estado").eq("orden_id", orden.id),
    bodegaDeTienda(supabase, orden.unidad_id),
    tiendaDeUnidad(supabase, orden.unidadNombre),
  ]);
  const activos = ((existentes ?? []) as { secuencia: number; estado: string }[]).filter((c) => c.estado !== "cancelado");
  const usados = new Set(activos.map((c) => c.secuencia));
  const numeroSiguiente = activos.length >= 2 ? null : `${orden.numero.toUpperCase().replace(/^#?/, "#")}-C${usados.has(1) ? 2 : 1}`;
  if (!tiendaId) return { ...vacio, numeroSiguiente, activos: activos.length, error: "No se encontró la tienda de Shopify de este pedido." };
  const { data: vs } = await supabase
    .from("tienda_variantes")
    .select("id, shopify_producto_id, producto_titulo, variante_titulo, sku, precio, sku_maestro_id, no_fisico, estado_shopify, en_shopify")
    .eq("tienda_id", tiendaId)
    .limit(5000);
  const todas = (vs ?? []) as VarianteFila[];
  const stock = bodega ? await disponibles(supabase, bodega.id, todas.map((v) => v.sku_maestro_id).filter((x): x is string => !!x)) : new Map<string, number>();
  const aVariante = (v: VarianteFila): VarianteCambio => ({
    id: v.id,
    productoId: v.shopify_producto_id !== null ? String(v.shopify_producto_id) : null,
    producto: v.producto_titulo,
    variante: v.variante_titulo,
    precio: v.precio === null ? null : Number(v.precio),
    skuMaestroId: v.sku_maestro_id,
    noFisico: !!v.no_fisico,
    disponible: bodega && v.sku_maestro_id ? (stock.get(v.sku_maestro_id) ?? 0) : null,
  });
  // Para elegir: las que están activas en Shopify. Para reconocer la línea del pedido, todas (el producto pudo pasar a borrador).
  const activas = todas.filter((v) => v.en_shopify !== false && (v.estado_shopify ?? "active") === "active").map(aVariante);
  const porSku = new Map(todas.filter((v) => v.sku).map((v) => [String(v.sku).trim().toLowerCase(), v]));
  const porMaestro = new Map(todas.filter((v) => v.sku_maestro_id).map((v) => [v.sku_maestro_id as string, v]));
  const salida: LineaCambiable[] = ((lineas ?? []) as { linea: number; producto: string | null; cantidad: number | string; sku: string | null; sku_maestro_id: string | null; es_servicio: boolean }[])
    .filter((l) => !l.es_servicio)
    .map((l) => {
      const cantidad = Math.max(1, Math.round(Number(l.cantidad) || 1));
      const producto = l.producto ?? "(sin nombre)";
      const unidades = NOMBRE_DE_DOS.test(producto) && cantidad === 1 ? 2 : cantidad;
      const fila = (l.sku ? porSku.get(l.sku.trim().toLowerCase()) : undefined) ?? (l.sku_maestro_id ? porMaestro.get(l.sku_maestro_id) : undefined);
      const vacias = { mismo: [], variante: [], otro: [] };
      if (!fila) return { linea: l.linea, producto, cantidad, unidades, precio: null, skuMaestroId: l.sku_maestro_id, motivo: "Esta línea no está vinculada a un producto de la tienda en Shopify: no se puede cambiar desde aquí.", opciones: vacias };
      const original = aVariante(fila);
      const opciones = { mismo: opcionesCambio("mismo", original, activas, cantidad), variante: opcionesCambio("variante", original, activas, cantidad), otro: opcionesCambio("otro", original, activas, cantidad) };
      return { linea: l.linea, producto, cantidad, unidades, precio: original.precio, skuMaestroId: l.sku_maestro_id ?? original.skuMaestroId, motivo: null, opciones };
    });
  return { numeroSiguiente, zona, plazo, bodega: bodega?.nombre ?? null, lineas: salida, activos: activos.length };
}

export interface CambioVista {
  id: string;
  numero: string;
  secuencia: number;
  tipo: TipoCambio;
  motivo: MotivoCambio;
  motivoTexto: string;
  linea: number;
  original: string;
  originalCantidad: number;
  nuevo: string;
  nuevoCantidad: number;
  precio: number | null;
  retira: boolean;
  abierto: boolean;
  zona: ZonaCambio | null;
  cobroEnvio: number;
  cobroAbierto: number;
  cobroTotal: number;
  nota: string | null;
  fueraDePlazo: boolean;
  guia: string | null;
  retiroEstado: RetiroEstado | null;
  estado: ReturnType<typeof estadoCambio>;
  estadoBase: string;
  creadoPor: string | null;
  creadoEn: string;
  postventaItemId: string | null;
  /** Para Despacho: el pedido original y su tienda, cliente y zona. */
  ordenId: string;
  ordenNumero?: string | null;
  tienda?: string | null;
  cliente?: { nombre: string | null; telefono: string | null; direccion: string | null; corregimiento: string | null } | null;
}

const COLUMNAS =
  "id, orden_id, unidad_id, secuencia, numero, tipo, motivo, linea, original_producto, original_cantidad, nuevo_producto, nuevo_cantidad, precio, retira, abierto, zona, cobro_envio, cobro_abierto, fuera_de_plazo, nota, estado, guia, retiro_estado, postventa_item_id, creado_por_nombre, creado_en";

async function vistas(supabase: SupabaseClient, filas: Record<string, unknown>[]): Promise<CambioVista[]> {
  if (!filas.length) return [];
  const items = filas.map((f) => f.postventa_item_id as string | null).filter((x): x is string => !!x);
  const guias = filas.map((f) => f.guia as string | null).filter((x): x is string => !!x);
  const [{ data: casos }, { data: gs }] = await Promise.all([
    items.length ? supabase.from("mon_postventa").select("item_id, estado, despacho_item_id").in("item_id", items) : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    guias.length ? supabase.from("tienda_guias").select("guia, estado_grupo").in("guia", guias) : Promise.resolve({ data: [] as Record<string, unknown>[] }),
  ]);
  const despachos = ((casos ?? []) as Record<string, unknown>[]).map((c) => c.despacho_item_id as string | null).filter((x): x is string => !!x);
  const { data: ds } = despachos.length ? await supabase.from("mon_despachos").select("item_id, estado_grupo, archivado_en").in("item_id", despachos) : { data: [] as Record<string, unknown>[] };
  const caso = new Map(((casos ?? []) as Record<string, unknown>[]).map((c) => [String(c.item_id), c]));
  const reparto = new Map(((ds ?? []) as Record<string, unknown>[]).filter((d) => !d.archivado_en).map((d) => [String(d.item_id), String(d.estado_grupo ?? "")]));
  const guia = new Map(((gs ?? []) as Record<string, unknown>[]).map((g) => [String(g.guia), String(g.estado_grupo ?? "")]));
  return filas.map((f) => {
    const c = f.postventa_item_id ? caso.get(String(f.postventa_item_id)) : undefined;
    const despachoId = (c?.despacho_item_id as string | null | undefined) ?? null;
    const grupoReparto = despachoId ? reparto.get(despachoId) : undefined;
    const entregado = grupoReparto === "entregado" || (f.guia ? guia.get(String(f.guia)) === "entregado" : false);
    const retira = !!f.retira;
    const retiroEstado = (f.retiro_estado as RetiroEstado | null) ?? null;
    const envio = Number(f.cobro_envio) || 0;
    const abierto = Number(f.cobro_abierto) || 0;
    return {
      id: String(f.id),
      numero: String(f.numero),
      secuencia: Number(f.secuencia),
      tipo: f.tipo as TipoCambio,
      motivo: f.motivo as MotivoCambio,
      motivoTexto: textoMotivo(f.motivo as MotivoCambio),
      linea: Number(f.linea),
      original: String(f.original_producto),
      originalCantidad: Number(f.original_cantidad),
      nuevo: String(f.nuevo_producto),
      nuevoCantidad: Number(f.nuevo_cantidad),
      precio: f.precio === null ? null : Number(f.precio),
      retira,
      abierto: !!f.abierto,
      zona: (f.zona as ZonaCambio | null) ?? null,
      cobroEnvio: envio,
      cobroAbierto: abierto,
      cobroTotal: envio + abierto,
      nota: (f.nota as string | null) ?? null,
      fueraDePlazo: !!f.fuera_de_plazo,
      guia: (f.guia as string | null) ?? null,
      retiroEstado,
      estado: estadoCambio({ estado: String(f.estado), retira, retiroEstado, entregado, programado: grupoReparto !== undefined && grupoReparto !== "cancelado" }),
      estadoBase: String(f.estado),
      creadoPor: (f.creado_por_nombre as string | null) ?? null,
      creadoEn: String(f.creado_en),
      postventaItemId: (f.postventa_item_id as string | null) ?? null,
      ordenId: String(f.orden_id),
    };
  });
}

/** Los cambios de un pedido (también los cancelados, al final). Sin la migración 0384, ninguno. */
export async function cambiosDeOrden(supabase: SupabaseClient, ordenId: string): Promise<CambioVista[]> {
  const { data, error } = await supabase.from("ven_cambios").select(COLUMNAS).eq("orden_id", ordenId).order("secuencia");
  if (error) return [];
  const v = await vistas(supabase, (data ?? []) as Record<string, unknown>[]);
  return v.sort((a, b) => Number(a.estadoBase === "cancelado") - Number(b.estadoBase === "cancelado") || a.secuencia - b.secuencia);
}

/** Para Despacho: los cambios que faltan (por despachar, en ruta o con el retiro pendiente) de esas tiendas (null = todas). */
export async function cambiosPendientes(supabase: SupabaseClient, unidades: string[] | null): Promise<{ cambios: CambioVista[]; faltaMigracion: boolean }> {
  let q = supabase.from("ven_cambios").select(`${COLUMNAS}, ven_ordenes(numero, fin_unidades(nombre))`).neq("estado", "cancelado").is("retiro_estado", null).gte("creado_en", new Date(Date.now() - 90 * 86_400_000).toISOString()).order("creado_en", { ascending: false }).limit(300);
  if (unidades) q = q.in("unidad_id", unidades.length ? unidades : ["00000000-0000-0000-0000-000000000000"]);
  const { data, error } = await q;
  if (error) return { cambios: [], faltaMigracion: /relation|does not exist|schema cache/i.test(error.message) };
  const filas = (data ?? []) as Record<string, unknown>[];
  const ordenIds = [...new Set(filas.map((f) => String(f.orden_id)))];
  const { data: clientes } = ordenIds.length ? await supabase.from("ven_ordenes_clientes").select("orden_id, nombre, telefono, direccion, corregimiento").in("orden_id", ordenIds) : { data: [] };
  const cli = new Map(((clientes ?? []) as Record<string, unknown>[]).map((c) => [String(c.orden_id), c]));
  const v = await vistas(supabase, filas);
  const cambios = v
    .map((c, i) => {
      const o = filas[i].ven_ordenes as { numero?: string; fin_unidades?: { nombre?: string } | { nombre?: string }[] } | null;
      const u = o?.fin_unidades;
      const cl = cli.get(c.ordenId);
      return {
        ...c,
        ordenNumero: o?.numero ?? null,
        tienda: (Array.isArray(u) ? u[0]?.nombre : u?.nombre) ?? null,
        cliente: cl ? { nombre: (cl.nombre as string | null) ?? null, telefono: (cl.telefono as string | null) ?? null, direccion: (cl.direccion as string | null) ?? null, corregimiento: (cl.corregimiento as string | null) ?? null } : null,
      };
    })
    // Sin retiro, terminado al entregarse: ya no falta nada.
    .filter((c) => c.estado.clave !== "terminado");
  return { cambios, faltaMigracion: false };
}

/** El texto de lo que se entrega y lo que se retira, como lo lee despacho. */
export const textoEntregar = (c: Pick<CambioVista, "nuevo" | "nuevoCantidad">) => `${c.nuevoCantidad} × ${c.nuevo}`;
export const textoRetirar = (c: Pick<CambioVista, "original" | "originalCantidad" | "retira">) => (c.retira ? `${c.originalCantidad} × ${c.original}` : "Nada (no se retira)");

