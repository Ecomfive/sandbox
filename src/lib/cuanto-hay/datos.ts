// «¿Cuánto hay?» (16 nov 2026, migración 0302): lo que leen las dos pantallas. La tienda (Gestión de tienda › Preguntar cuánto hay)
// ve sus preguntas; Yiletsi (Despacho › Responder cuánto hay) ve las de todas las tiendas, agrupadas. Reglas puras: `reglas.ts`.

import type { SupabaseClient } from "@supabase/supabase-js";
import { puedeVerPais } from "@/lib/paises-permitidos";
import { mismaTiendaUnidad } from "@/lib/tienda/ordenes-finanzas";
import { BUCKET_FOTOS_CUANTO_HAY, descuadresDeConteo, leerTipo, nombreVariante, PROVEEDURIA, type FotoCuantoHay, type Descuadre, type MensajeCuantoHay, type PreguntaCuantoHay, type VarianteCuantoHay } from "./reglas";

export interface TiendaCuantoHay {
  id: string;
  nombre: string;
  /** La tienda de finanzas (`fin_unidades`) que le corresponde: es lo que guardan las tiendas asignadas de una persona. */
  unidadId: string | null;
}

/** Las tiendas creadas en el sistema, en su orden, con su tienda de finanzas. */
export async function cargarTiendasCuantoHay(supabase: SupabaseClient): Promise<TiendaCuantoHay[]> {
  const [{ data: tiendas }, { data: unidades }] = await Promise.all([
    supabase.from("tiendas").select("id, nombre, orden").order("orden", { ascending: true, nullsFirst: false }).order("nombre"),
    supabase.from("fin_unidades").select("id, nombre").eq("clase", "tienda"),
  ]);
  const us = (unidades ?? []) as { id: string; nombre: string }[];
  return ((tiendas ?? []) as { id: string; nombre: string }[]).map((t) => ({ id: t.id, nombre: t.nombre, unidadId: us.find((u) => mismaTiendaUnidad(t.nombre, u.nombre))?.id ?? null }));
}

const COLUMNAS = "id, tienda_id, producto, nota, pedido_por, pedido_por_nombre, creado_en, cantidad, respondido_por_nombre, respondido_en";
/** Con la migración 0342, además qué se pidió y de qué país. */
const COLUMNAS_CON_TIPO = `${COLUMNAS}, tipo, pais_id`;
/** Con la migración 0380 (1 dic 2026), además el producto y lo contado por variante. */
const COLUMNAS_CON_VARIANTES = `${COLUMNAS_CON_TIPO}, sku_id, cantidades`;

type Fila = {
  id: string;
  tienda_id: string | null;
  producto: string;
  nota: string | null;
  pedido_por: string;
  pedido_por_nombre: string | null;
  creado_en: string;
  cantidad: number | null;
  respondido_por_nombre: string | null;
  respondido_en: string | null;
  tipo?: string | null;
  pais_id?: string | null;
  sku_id?: string | null;
  cantidades?: { sku_id?: string; variante?: string; cantidad?: number }[] | null;
};

const aPregunta = (
  f: Fila,
  tiendas: TiendaCuantoHay[],
  paises: Map<string, string>,
  fotos: Map<string, FotoCuantoHay[]>,
  variantes: Map<string, VarianteCuantoHay[]>,
  mensajes: Map<string, MensajeCuantoHay[]>,
  descuadres: Map<string, Descuadre[]>,
): PreguntaCuantoHay => ({
  id: f.id,
  tiendaId: f.tienda_id ?? PROVEEDURIA.id,
  tienda: f.tienda_id ? (tiendas.find((t) => t.id === f.tienda_id)?.nombre ?? "Tienda") : PROVEEDURIA.nombre,
  producto: f.producto,
  nota: f.nota,
  pedidoPor: f.pedido_por,
  pedidoPorNombre: f.pedido_por_nombre,
  creadoEn: f.creado_en,
  cantidad: f.cantidad,
  respondidoPorNombre: f.respondido_por_nombre,
  respondidoEn: f.respondido_en,
  tipo: leerTipo(f.tipo),
  pais: f.pais_id ? (paises.get(f.pais_id) ?? null) : null,
  fotos: fotos.get(f.id) ?? [],
  // Las variantes del producto con lo contado de cada una (lo guardado manda: así se ve lo respondido aunque después cambien las variantes).
  variantes: f.cantidades?.length
    ? f.cantidades.map((c) => ({ skuId: String(c.sku_id ?? ""), variante: String(c.variante ?? ""), cantidad: typeof c.cantidad === "number" ? c.cantidad : null }))
    : leerTipo(f.tipo) === "cantidad" && f.sku_id
      ? (variantes.get(f.sku_id) ?? [])
      : [],
  mensajes: mensajes.get(f.id) ?? [],
  skuId: f.sku_id ?? null,
  descuadres: descuadres.get(f.id) ?? [],
});

/**
 * Lo que despacho contó contra lo que dice hoy el inventario de la bodega Despacho de Panamá (16 dic 2026). Solo de las respondidas con cantidad; si algo falla, sin alerta (nunca
 * rompe la lista). Si el producto tuvo movimientos en esa bodega después de la respuesta (sin contar el ajuste del propio conteo), no se avisa: el número cambió por otra cosa.
 */
async function descuadresDeLasRespondidas(supabase: SupabaseClient, filas: Fila[]): Promise<Map<string, Descuadre[]>> {
  const salida = new Map<string, Descuadre[]>();
  try {
    const respondidas = filas.filter((f) => leerTipo(f.tipo) === "cantidad" && f.respondido_en && f.cantidad !== null);
    if (!respondidas.length) return salida;
    const { data: bodega } = await supabase.from("wms_bodegas").select("id, nombre, paises!inner(codigo)").eq("codigo", "despacho").eq("tipo", "propia").eq("activa", true).eq("paises.codigo", "PA").maybeSingle();
    if (!bodega) return salida;
    // Lo contado, por producto o variante: lo guardado por variante manda; si no, el producto solo.
    type Linea = { fila: Fila; skuId: string; variante: string | null; contado: number };
    const lineas: Linea[] = [];
    for (const f of respondidas) {
      if (f.cantidades?.length) {
        for (const c of f.cantidades) if (c.sku_id && typeof c.cantidad === "number") lineas.push({ fila: f, skuId: c.sku_id, variante: c.variante ? String(c.variante) : null, contado: c.cantidad });
      } else if (f.sku_id) lineas.push({ fila: f, skuId: f.sku_id, variante: null, contado: f.cantidad as number });
    }
    if (!lineas.length) return salida;
    const skus = [...new Set(lineas.map((l) => l.skuId))];
    const desde = respondidas.reduce((m, f) => (String(f.respondido_en) < m ? String(f.respondido_en) : m), String(respondidas[0].respondido_en));
    const [{ data: stock }, { data: movs }, { data: maestros }] = await Promise.all([
      supabase.from("wms_stock").select("sku_maestro_id, fisico").eq("bodega_id", bodega.id as string).in("sku_maestro_id", skus),
      supabase.from("wms_movimientos").select("sku_maestro_id, creado_en, referencia").eq("bodega_id", bodega.id as string).in("sku_maestro_id", skus).gte("creado_en", desde).limit(5000),
      supabase.from("skus_maestros").select("id, maneja_vencimiento").in("id", skus),
    ]);
    const conVencimiento = new Set(((maestros ?? []) as { id: string; maneja_vencimiento: boolean | null }[]).filter((m) => m.maneja_vencimiento).map((m) => m.id));
    const fisico = new Map(((stock ?? []) as { sku_maestro_id: string; fisico: number }[]).map((s) => [s.sku_maestro_id, Number(s.fisico ?? 0)] as const));
    const movimientos = ((movs ?? []) as { sku_maestro_id: string; creado_en: string; referencia: string | null }[]).filter((m) => m.referencia !== "¿Cuánto hay?");
    const porFila = new Map<string, Parameters<typeof descuadresDeConteo>[0]>();
    for (const l of lineas) {
      const respondidoEn = String(l.fila.respondido_en);
      const movioDespues = movimientos.some((m) => m.sku_maestro_id === l.skuId && m.creado_en > respondidoEn);
      porFila.set(l.fila.id, [...(porFila.get(l.fila.id) ?? []), { variante: l.variante, contado: l.contado, inventario: fisico.get(l.skuId) ?? 0, skuId: l.skuId, bodegaId: bodega.id as string, bodegaNombre: String(bodega.nombre ?? "Despacho"), manejaVencimiento: conVencimiento.has(l.skuId), movioDespues }]);
    }
    for (const [id, items] of porFila) {
      const d = descuadresDeConteo(items);
      if (d.length) salida.set(id, d);
    }
  } catch {
    // Sin alerta: la lista sigue igual.
  }
  return salida;
}

type Consulta = (columnas: string) => PromiseLike<{ data: unknown[] | null; error: unknown }>;

/** Lee las filas con las columnas de la 0342 y, si todavía no está, con las de antes. `error` solo si no se pudo ni así. */
async function leerFilas(consulta: Consulta): Promise<{ filas: Fila[]; error: boolean }> {
  let r = await consulta(COLUMNAS_CON_VARIANTES);
  if (r.error) r = await consulta(COLUMNAS_CON_TIPO);
  if (r.error) r = await consulta(COLUMNAS);
  return { filas: (r.data ?? []) as Fila[], error: !!r.error };
}

/** Las preguntas armadas: con el nombre del país y las fotos (con su enlace firmado de una hora) de las que pidieron fotos. */
async function armar(supabase: SupabaseClient, filas: Fila[], tiendas: TiendaCuantoHay[], paisesPermitidos: string[] | null): Promise<PreguntaCuantoHay[]> {
  const paises = new Map<string, string>();
  const fotos = new Map<string, FotoCuantoHay[]>();
  const ids = filas.filter((f) => f.tipo === "fotos").map((f) => f.id);
  if (ids.length) {
    const idsPais = [...new Set(filas.map((f) => f.pais_id).filter((x): x is string => !!x))];
    const [{ data: ps }, { data: fs }] = await Promise.all([
      idsPais.length ? supabase.from("paises").select("id, nombre").in("id", idsPais) : Promise.resolve({ data: [] as { id: string; nombre: string }[] }),
      // Con la 0375, si es video; sin ella, todo foto.
      supabase
        .from("tienda_cuanto_hay_fotos")
        .select("id, pregunta_id, ruta, es_video")
        .in("pregunta_id", ids)
        .order("subido_en")
        .then((r) => (r.error ? supabase.from("tienda_cuanto_hay_fotos").select("id, pregunta_id, ruta").in("pregunta_id", ids).order("subido_en") : r)),
    ]);
    for (const p of (ps ?? []) as { id: string; nombre: string }[]) paises.set(p.id, p.nombre);
    const filasFoto = (fs ?? []) as { id: string; pregunta_id: string; ruta: string; es_video?: boolean }[];
    if (filasFoto.length) {
      const { data: firmadas } = await supabase.storage.from(BUCKET_FOTOS_CUANTO_HAY).createSignedUrls(filasFoto.map((x) => x.ruta), 3600);
      const urlDe = new Map((firmadas ?? []).map((x) => [x.path, x.signedUrl] as const));
      for (const x of filasFoto) {
        const url = urlDe.get(x.ruta);
        if (url) fotos.set(x.pregunta_id, [...(fotos.get(x.pregunta_id) ?? []), { id: x.id, url, video: x.es_video === true }]);
      }
    }
  }
  // Las variantes de los productos por los que se pregunta cuánto hay (sus hijas en el catálogo) y las observaciones (sin la 0380, ninguna).
  const variantes = new Map<string, VarianteCuantoHay[]>();
  const skus = [...new Set(filas.filter((f) => leerTipo(f.tipo) === "cantidad" && f.sku_id && !f.cantidades?.length).map((f) => f.sku_id as string))];
  const mensajes = new Map<string, MensajeCuantoHay[]>();
  const todas = filas.map((f) => f.id);
  const [hijas, notas] = await Promise.all([
    skus.length ? supabase.from("skus_maestros").select("id, nombre, opciones, padre_id, codigo").in("padre_id", skus).order("codigo") : Promise.resolve({ data: [] as unknown[] }),
    todas.length ? supabase.from("tienda_cuanto_hay_mensajes").select("id, pregunta_id, autor_nombre, de_despacho, texto, creado_en").in("pregunta_id", todas).order("creado_en") : Promise.resolve({ data: [] as unknown[] }),
  ]);
  for (const h of (hijas.data ?? []) as { id: string; nombre: string; opciones: unknown; padre_id: string }[])
    variantes.set(h.padre_id, [...(variantes.get(h.padre_id) ?? []), { skuId: h.id, variante: nombreVariante(h.opciones, h.nombre), cantidad: null }]);
  for (const m of (notas.data ?? []) as { id: string; pregunta_id: string; autor_nombre: string | null; de_despacho: boolean; texto: string; creado_en: string }[])
    mensajes.set(m.pregunta_id, [...(mensajes.get(m.pregunta_id) ?? []), { id: m.id, autor: m.autor_nombre, deDespacho: m.de_despacho, texto: m.texto, creadoEn: m.creado_en }]);
  // El descuadre dice el físico de la bodega de Panamá: solo a quien ve Panamá (28 dic 2026).
  const descuadres = puedeVerPais(paisesPermitidos, "PA") ? await descuadresDeLasRespondidas(supabase, filas) : new Map<string, Descuadre[]>();
  return filas.map((f) => aPregunta(f, tiendas, paises, fotos, variantes, mensajes, descuadres));
}

/** Si falta la migración 0302, `faltaMigracion`. */
type Resultado = { preguntas: PreguntaCuantoHay[]; faltaMigracion: boolean };

/**
 * Las preguntas que ve quien pregunta (los últimos 60 días): **solo las suyas** (19 nov 2026, pedido de Hernán: «salir solo lo que pregunta al que
 * pregunta»; antes, con tiendas asignadas, veía también las de sus compañeros).
 */
export async function cargarPreguntasDeTienda(supabase: SupabaseClient, usuarioId: string, tiendas: TiendaCuantoHay[], paisesPermitidos: string[] | null): Promise<Resultado> {
  const desde = new Date(Date.now() - 60 * 86_400_000).toISOString();
  const { filas, error } = await leerFilas((c) => supabase.from("tienda_cuanto_hay").select(c).gte("creado_en", desde).eq("pedido_por", usuarioId).order("creado_en", { ascending: false }).limit(300));
  if (error) return { preguntas: [], faltaMigracion: true };
  return { preguntas: await armar(supabase, filas, tiendas, paisesPermitidos), faltaMigracion: false };
}

/** Lo que ve Yiletsi: las abiertas (todas) o las respondidas de los últimos 7 días. */
export async function cargarPreguntasDespacho(supabase: SupabaseClient, respondidas: boolean, tiendas: TiendaCuantoHay[], paisesPermitidos: string[] | null): Promise<Resultado> {
  const { filas, error } = await leerFilas((c) => {
    const q = supabase.from("tienda_cuanto_hay").select(c);
    return respondidas ? q.not("respondido_en", "is", null).gte("respondido_en", new Date(Date.now() - 7 * 86_400_000).toISOString()).order("respondido_en", { ascending: false }).limit(500) : q.is("respondido_en", null).order("creado_en").limit(500);
  });
  if (error) return { preguntas: [], faltaMigracion: true };
  return { preguntas: await armar(supabase, filas, tiendas, paisesPermitidos), faltaMigracion: false };
}

/** Cuántas preguntas siguen sin respuesta, por tienda (para los botones de arriba del panel de Yiletsi). */
export async function contarAbiertas(supabase: SupabaseClient): Promise<Record<string, number>> {
  const { data, error } = await supabase.from("tienda_cuanto_hay").select("tienda_id").is("respondido_en", null).limit(2000);
  if (error) return {};
  const c: Record<string, number> = {};
  for (const f of (data ?? []) as { tienda_id: string | null }[]) {
    const k = f.tienda_id ?? PROVEEDURIA.id;
    c[k] = (c[k] ?? 0) + 1;
  }
  return c;
}
