// «Sobre el producto» (1 dic 2026): la base y las llamadas de la ficha de producto con IA (la lógica pura está en `ficha-producto.ts`). Solo servidor.
// Fuentes de lo que dice el producto: la descripción y las imágenes de cada tienda de Shopify donde está unido a nuestro producto (Oferfy trabaja solo con imágenes: la IA las lee) y,
// si la tienda tiene conectado iComfly, lo que iComfly sabe del producto (solo lectura; si el conector no tiene una función de productos, se salta). Nunca se manda nada de clientes.

import type { SupabaseClient } from "@supabase/supabase-js";
import { pedirIA, modeloDeTexto } from "@/lib/publicaciones/ia/proveedor";
import { conexionesIcomfly, herramientaIcomfly, herramientasIcomfly } from "./icomfly";
import {
  conRespuestaDelEquipo,
  esDelEquipo,
  imagenesValidas,
  leerCandidatas,
  leerFichaProducto,
  leerRespuestaPregunta,
  pedidoFichaProducto,
  pedidoInvestigarPregunta,
  pedidoPreguntaProducto,
  textoPlano,
  type CandidataInvestigada,
  type FichaProducto,
  type FuenteTexto,
  type RespuestaPregunta,
} from "./ficha-producto";
import { accesoDeApp, appDeTienda } from "./shopify-app";

const VERSION_API = "2026-07";
/** De cuántas tiendas se lee el producto como máximo (las demás repiten lo mismo). */
const MAX_TIENDAS = 4;

export const SIN_MIGRACION_FICHA = "Falta correr en Supabase la migración 0383 (ficha de producto con IA).";

export interface ProductoDeOrden {
  skuId: string;
  nombre: string;
  codigo: string;
}

export interface PreguntaAbierta {
  id: string;
  pregunta: string;
  sugerencia: string | null;
  creadoPor: string | null;
  creadoEn: string;
}

export interface FichaGuardada {
  skuId: string;
  ficha: FichaProducto;
  fuentes: string[];
  generadoEn: string;
  confirmadaPor: string | null;
  confirmadaEn: string | null;
  abiertas: PreguntaAbierta[];
}

export interface Persona {
  id: string;
  nombre: string | null;
  email: string;
}

/**
 * Los productos de nuestro catálogo que lleva el pedido: cada línea con su producto (una variante cuenta como su producto principal; un pack o combo, como los
 * productos que lo forman). Sin duplicados y sin servicios.
 */
export async function productosDeLaOrden(supabase: SupabaseClient, ordenId: string): Promise<ProductoDeOrden[]> {
  const { data: lineas } = await supabase.from("ven_orden_lineas").select("sku_maestro_id, es_servicio").eq("orden_id", ordenId);
  const ids = [...new Set((lineas ?? []).filter((l) => !l.es_servicio && l.sku_maestro_id).map((l) => l.sku_maestro_id as string))];
  if (!ids.length) return [];
  const { data: skus } = await supabase.from("skus_maestros").select("id, nombre, codigo, padre_id, tipo").in("id", ids);
  const finales = new Set<string>();
  const combos: string[] = [];
  for (const s of skus ?? []) {
    if (s.tipo === "combo") combos.push(s.id as string);
    else finales.add((s.padre_id as string | null) ?? (s.id as string));
  }
  if (combos.length) {
    const { data: partes } = await supabase.from("sku_maestro_componentes").select("combo_id, componente_id").in("combo_id", combos);
    const comp = [...new Set((partes ?? []).map((p) => p.componente_id as string))];
    if (comp.length) {
      const { data: hijos } = await supabase.from("skus_maestros").select("id, padre_id").in("id", comp);
      for (const h of hijos ?? []) finales.add((h.padre_id as string | null) ?? (h.id as string));
    }
  }
  if (!finales.size) return [];
  const { data } = await supabase.from("skus_maestros").select("id, nombre, codigo").in("id", [...finales]);
  return (data ?? []).map((s) => ({ skuId: s.id as string, nombre: String(s.nombre ?? s.codigo ?? ""), codigo: String(s.codigo ?? "") })).sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

const esTablaFaltante = (m: string) => /producto_fichas_ia|producto_preguntas|schema cache|does not exist/i.test(m);

/** Las fichas guardadas de esos productos, con sus preguntas abiertas. Sin la migración, null. */
export async function leerFichas(supabase: SupabaseClient, skuIds: string[]): Promise<Map<string, FichaGuardada> | null> {
  if (!skuIds.length) return new Map();
  const [f, p] = await Promise.all([
    supabase.from("producto_fichas_ia").select("sku_maestro_id, contenido, fuentes, generado_en, confirmada_por_nombre, confirmada_en").in("sku_maestro_id", skuIds),
    supabase.from("producto_preguntas").select("id, sku_maestro_id, pregunta, sugerencia, creado_por_nombre, creado_en").in("sku_maestro_id", skuIds).eq("estado", "abierta").order("creado_en", { ascending: false }).limit(200),
  ]);
  if (f.error) return esTablaFaltante(f.error.message) ? null : new Map();
  const mapa = new Map<string, FichaGuardada>();
  for (const x of f.data ?? []) {
    const c = (x.contenido ?? {}) as Partial<FichaProducto>;
    mapa.set(x.sku_maestro_id as string, {
      skuId: x.sku_maestro_id as string,
      ficha: { resumen: String(c.resumen ?? ""), preguntas: Array.isArray(c.preguntas) ? c.preguntas : [], faltan: Array.isArray(c.faltan) ? c.faltan : [] },
      fuentes: (x.fuentes as string[] | null) ?? [],
      generadoEn: x.generado_en as string,
      confirmadaPor: (x.confirmada_por_nombre as string | null) ?? null,
      confirmadaEn: (x.confirmada_en as string | null) ?? null,
      abiertas: [],
    });
  }
  for (const q of p.error ? [] : (p.data ?? [])) {
    const g = mapa.get(q.sku_maestro_id as string);
    // Una pregunta abierta de un producto sin ficha todavía se muestra igual.
    const abierta: PreguntaAbierta = { id: q.id as string, pregunta: q.pregunta as string, sugerencia: (q.sugerencia as string | null) ?? null, creadoPor: (q.creado_por_nombre as string | null) ?? null, creadoEn: q.creado_en as string };
    if (g) g.abiertas.push(abierta);
  }
  return mapa;
}

interface ProductoShopify {
  tienda: string;
  texto: string;
  imagenes: string[];
}

/** Lo que dice Shopify de un producto: su descripción en texto y sus imágenes. Nunca lanza. */
async function leerProductoShopify(nombreTienda: string, productoId: number): Promise<ProductoShopify | null> {
  const app = await appDeTienda(nombreTienda);
  if (!app) return null;
  try {
    const { token } = await accesoDeApp(app);
    const r = await fetch(`https://${app.dominio}/admin/api/${VERSION_API}/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token, Accept: "application/json" },
      body: JSON.stringify({ query: "query($id: ID!) { product(id: $id) { descriptionHtml images(first: 8) { nodes { url } } } }", variables: { id: `gid://shopify/Product/${productoId}` } }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { data?: { product: { descriptionHtml: string | null; images: { nodes: { url: string }[] } } | null } };
    const p = j.data?.product;
    if (!p) return null;
    return { tienda: nombreTienda, texto: textoPlano(p.descriptionHtml), imagenes: p.images.nodes.map((n) => n.url) };
  } catch {
    return null;
  }
}

const SOLO_LECTURA = /^(listar|buscar|ver|obtener|consultar|get|list|search)/i;
const NO_ES_LECTURA = /(crear|actualizar|editar|eliminar|borrar|enviar|modificar|pausar|marcar|agregar|quitar|delete|create|update|send)/i;
const CAMPO_BUSQUEDA = /^(busqueda|buscar|query|q|nombre|texto|termino|search|producto)$/i;
const CAMPO_LIMITE = /^(limite|limit|per_page|cantidad)$/i;

/**
 * Lo que iComfly sabe del producto (best effort, solo lectura): busca entre las funciones del conector una de lectura de productos y la llama con el nombre del
 * producto. No sabemos cómo se llama en cada conector, así que se elige por su nombre y su esquema; si no hay, o falla, se salta sin avisar. Nunca lanza.
 */
async function textoDeIcomfly(supabase: SupabaseClient, tiendaId: string, nombreProducto: string): Promise<string> {
  try {
    const lista = await herramientasIcomfly(supabase, tiendaId);
    if ("error" in lista) return "";
    const h = lista.herramientas
      .filter((x) => /producto/i.test(x.name) && SOLO_LECTURA.test(x.name) && !NO_ES_LECTURA.test(x.name))
      .sort((a, b) => Number(/buscar|search/i.test(b.name)) - Number(/buscar|search/i.test(a.name)))[0];
    if (!h) return "";
    const esquema = (h.inputSchema ?? {}) as { properties?: Record<string, unknown>; required?: string[] };
    const props = Object.keys(esquema.properties ?? {});
    const args: Record<string, unknown> = {};
    for (const p of props) {
      if (CAMPO_BUSQUEDA.test(p)) args[p] = nombreProducto.slice(0, 80);
      else if (CAMPO_LIMITE.test(p)) args[p] = 5;
    }
    // Si pide algo que no sabemos dar, no se llama.
    if ((esquema.required ?? []).some((r) => !(r in args))) return "";
    const r = await herramientaIcomfly(supabase, tiendaId, h.name, args);
    if ("error" in r) return "";
    const crudo = typeof r.datos === "string" ? r.datos : JSON.stringify(r.datos);
    return textoPlano(crudo.replace(/[{}[\]"]/g, " ")).slice(0, 3500);
  } catch {
    return "";
  }
}

async function productoPrincipalYVariantes(supabase: SupabaseClient, skuId: string): Promise<string[]> {
  const { data } = await supabase.from("skus_maestros").select("id").eq("padre_id", skuId);
  return [skuId, ...(data ?? []).map((x) => x.id as string)];
}

/** Arma la ficha de un producto leyendo sus fuentes y la guarda. Conserva lo que el equipo ya contestó. */
export async function generarFicha(supabase: SupabaseClient, skuId: string, paisNombre: string, quien: Persona): Promise<{ ficha: FichaGuardada } | { error: string }> {
  const { data: sku } = await supabase.from("skus_maestros").select("nombre, codigo").eq("id", skuId).maybeSingle();
  if (!sku) return { error: "No se encontró el producto." };
  const nombre = String(sku.nombre ?? sku.codigo);

  const ids = await productoPrincipalYVariantes(supabase, skuId);
  const { data: variantes } = await supabase
    .from("tienda_variantes")
    .select("tienda_id, shopify_producto_id, estado_shopify")
    .in("sku_maestro_id", ids)
    .eq("en_shopify", true)
    .order("estado_shopify", { ascending: true });
  // Un producto de Shopify por tienda (el activo primero).
  const porTienda = new Map<string, number>();
  for (const v of variantes ?? []) if (!porTienda.has(v.tienda_id as string)) porTienda.set(v.tienda_id as string, Number(v.shopify_producto_id));
  const tiendaIds = [...porTienda.keys()].slice(0, MAX_TIENDAS);
  if (!tiendaIds.length) return { error: "El producto no está unido a ninguna tienda de Shopify: únelo en Tiendas Shopify › Productos para que la IA pueda leerlo." };
  const { data: tiendas } = await supabase.from("tiendas").select("id, nombre, estado").in("id", tiendaIds);
  const conectadas = (tiendas ?? []).filter((t) => t.estado === "conectada");
  const conexiones = await conexionesIcomfly(supabase, conectadas.map((t) => t.id as string)).catch(() => null);

  const resultados = await Promise.all(
    conectadas.map(async (t) => ({
      tienda: t.nombre as string,
      shopify: await leerProductoShopify(t.nombre as string, porTienda.get(t.id as string)!),
      icomfly: conexiones?.has(t.id as string) ? await textoDeIcomfly(supabase, t.id as string, nombre) : "",
    })),
  );
  const fuentes: FuenteTexto[] = [];
  const etiquetasFuentes: string[] = [];
  const imagenes: string[] = [];
  for (const r of resultados) {
    if (r.shopify && r.shopify.texto.length >= 20) {
      fuentes.push({ etiqueta: `Shopify · ${r.tienda}`, texto: r.shopify.texto, origen: "tienda" });
      etiquetasFuentes.push(`Shopify · ${r.tienda}`);
    }
    if (r.icomfly.length >= 20) {
      fuentes.push({ etiqueta: `iComfly · ${r.tienda}`, texto: r.icomfly, origen: "icomfly" });
      etiquetasFuentes.push(`iComfly · ${r.tienda}`);
    }
    // Las imágenes de las tiendas que trabajan solo con imágenes van primero (ahí está la información).
    const delante = !r.shopify || r.shopify.texto.length < 20;
    if (r.shopify?.imagenes.length) {
      imagenes.splice(delante ? 0 : imagenes.length, 0, ...r.shopify.imagenes.slice(0, delante ? 5 : 3));
      etiquetasFuentes.push(`Imágenes · ${r.tienda}`);
    }
  }
  const validas = imagenesValidas(imagenes);
  if (!fuentes.length && !validas.length) return { error: "Las tiendas no traen ni descripción ni imágenes de este producto (o Shopify no respondió). Vuelve a intentarlo." };

  const r = await pedirIA(
    pedidoFichaProducto({ nombre, paisNombre, fuentes, imagenes: validas }),
    false,
    { operacion: "ficha_producto", modulo: "tienda-pedidos", usuario: { id: quien.id, nombre: quien.nombre, email: quien.email }, referencia: String(sku.codigo ?? "") },
    "general",
  );
  if ("error" in r) return { error: r.error };
  const nueva = leerFichaProducto(r.texto);
  if (!nueva) return { error: "La IA no devolvió una ficha que se pueda usar. Inténtalo otra vez." };

  // Lo que el equipo ya contestó se conserva, arriba.
  const { data: previa } = await supabase.from("producto_fichas_ia").select("contenido").eq("sku_maestro_id", skuId).maybeSingle();
  let ficha = nueva;
  for (const p of ((previa?.contenido as Partial<FichaProducto> | undefined)?.preguntas ?? []).filter(esDelEquipo).reverse()) ficha = conRespuestaDelEquipo(ficha, p.pregunta, p.respuesta, { origen: p.origen === "internet" ? "internet" : "equipo", por: p.por });

  const ahora = new Date().toISOString();
  const { error } = await supabase.from("producto_fichas_ia").upsert(
    { sku_maestro_id: skuId, contenido: ficha, fuentes: etiquetasFuentes, modelo: (await modeloDeTexto("general")), generado_en: ahora, generado_por: quien.id, confirmada_por: null, confirmada_por_nombre: null, confirmada_en: null, actualizado_en: ahora },
    { onConflict: "sku_maestro_id" },
  );
  if (error) return { error: esTablaFaltante(error.message) ? SIN_MIGRACION_FICHA : "No se pudo guardar la ficha: " + error.message };
  const leida = await leerFichas(supabase, [skuId]);
  const guardada = leida?.get(skuId);
  return guardada ? { ficha: guardada } : { error: "No se pudo leer la ficha guardada." };
}

/** Contesta la pregunta de una asesora con la ficha. Lo que la ficha no dice queda como pregunta abierta, con la sugerencia de la IA. */
export async function preguntarProducto(
  supabase: SupabaseClient,
  d: { skuId: string; ordenId: string; pregunta: string; nombre: string; ficha: FichaProducto },
  quien: Persona,
): Promise<(RespuestaPregunta & { guardada: boolean }) | { error: string }> {
  const r = await pedirIA(
    pedidoPreguntaProducto({ nombre: d.nombre, ficha: d.ficha, pregunta: d.pregunta }),
    false,
    { operacion: "pregunta_producto", modulo: "tienda-pedidos", usuario: { id: quien.id, nombre: quien.nombre, email: quien.email }, referencia: d.nombre.slice(0, 60) },
    "crm",
  );
  if ("error" in r) return { error: r.error };
  const leida = leerRespuestaPregunta(r.texto);
  if (!leida) return { error: "La IA no devolvió una respuesta que se pueda usar. Inténtalo otra vez." };
  if (leida.origen === "ficha") return { ...leida, guardada: false };
  // Sugerida: queda abierta (una igual no se repite).
  const { data: ya } = await supabase.from("producto_preguntas").select("id, pregunta").eq("sku_maestro_id", d.skuId).eq("estado", "abierta").limit(100);
  const repetida = (ya ?? []).some((x) => String(x.pregunta).trim().toLowerCase() === d.pregunta.trim().toLowerCase());
  if (!repetida) {
    const { error } = await supabase.from("producto_preguntas").insert({ sku_maestro_id: d.skuId, orden_id: d.ordenId, pregunta: d.pregunta, sugerencia: leida.respuesta, creado_por: quien.id, creado_por_nombre: (quien.nombre || quien.email).slice(0, 120) });
    if (error) return { error: esTablaFaltante(error.message) ? SIN_MIGRACION_FICHA : "No se pudo guardar la pregunta: " + error.message };
  }
  return { ...leida, guardada: true };
}

/** Investiga en internet una pregunta que la ficha no contesta y devuelve posibles respuestas (con las páginas que consultó). La persona elige o escribe la suya. */
export async function investigarPregunta(
  d: { nombre: string; paisNombre: string; resumen: string; pregunta: string },
  quien: Persona,
): Promise<{ candidatas: CandidataInvestigada[]; fuentes: { url: string; titulo: string }[] } | { error: string }> {
  const r = await pedirIA(pedidoInvestigarPregunta(d), true, { operacion: "investigar_producto", modulo: "tienda-pedidos", usuario: { id: quien.id, nombre: quien.nombre, email: quien.email }, referencia: d.nombre.slice(0, 60) }, "general");
  if ("error" in r) return { error: r.error };
  return { candidatas: leerCandidatas(r.texto), fuentes: r.fuentes.filter((f) => /^https:\/\//i.test(f.url)).slice(0, 5) };
}
