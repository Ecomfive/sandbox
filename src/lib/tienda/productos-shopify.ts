// Gestión de tienda › Productos de Shopify (12 nov 2026, punto 2 de la comparación con Mi Reto Digital): los productos y variantes de una tienda conectada
// se traen de Shopify (solo lectura, GraphQL) a `tienda_variantes` y se unen con nuestros productos: solas las que traen nuestro «N.º/SKU» (30 nov 2026) y las
// demás las confirma una persona. Las líneas de los pedidos (`ven_orden_lineas.sku_maestro_id`) saben así qué producto nuestro salió: por la unión del SKU de
// Shopify, por nuestro «N.º/SKU» y, en las del Excel de Finanzas (que no traen SKU), por el nombre exacto del producto. Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { leerNumerosPropios } from "@/lib/wms/codigos-producto";
import { huellaFoto } from "@/lib/wms/huella-foto";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { descargarPublico } from "@/lib/seguridad/url-externa";
import { mismaTiendaUnidad, nombreComparable } from "./ordenes-finanzas";
import { accesoDeApp, appDeTienda } from "./shopify-app";
import { packsDeDos, productoSegunUnidades, type PacksDeDos } from "./unidades-pack";
import { destinoDeSku } from "./sku-shopify";
import { buscadorPorSku, esVarianteDeServicio, unionesPorSku } from "./vincular-variante";

const VERSION_API = "2026-07";
/** Cuántas fotos nuevas se miran por vez para la huella (la sugerencia por foto); las demás, en la próxima. */
const HUELLAS_POR_VEZ = 40;

const idDe = (gid: string) => Number(String(gid).split("/").pop());
const skuLimpio = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

interface VarianteGql {
  id: string;
  title: string;
  sku: string | null;
  price: string | null;
  image: { url: string } | null;
}
interface ProductoGql {
  id: string;
  title: string;
  status: string;
  featuredImage: { url: string } | null;
  variants: { nodes: VarianteGql[] };
}

const CONSULTA = `query($despues: String) {
  products(first: 50, after: $despues) {
    pageInfo { hasNextPage endCursor }
    nodes { id title status featuredImage { url } variants(first: 100) { nodes { id title sku price image { url } } } }
  }
}`;

/** Una foto de Shopify más chica (para la huella): su CDN acepta `width`. */
const fotoChica = (url: string) => `${url}${url.includes("?") ? "&" : "?"}width=300`;

export interface ResultadoProductos {
  productos: number;
  variantes: number;
  nuevas: number;
  yaNoEstan: number;
  huellas: number;
  /** Variantes que se unieron solas por traer nuestro SKU. */
  unidas: number;
}

/** Nuestros productos, para buscar por el SKU de Shopify. */
async function catalogoPorSku(supabase: SupabaseClient): Promise<(sku: string | null | undefined) => string | null> {
  const [filas, propios] = await Promise.all([
    traerTodasLasFilas<{ id: string; codigo: string; numero: number | null; padre_id: string | null }>((d, h) => supabase.from("skus_maestros").select("id, codigo, numero, padre_id").order("id").range(d, h)),
    leerNumerosPropios(supabase),
  ]);
  return buscadorPorSku(filas.map((f) => ({ id: f.id, codigo: f.codigo, numero: f.numero, padreId: f.padre_id, numeroPropio: propios.get(f.id) ?? null })));
}

/** Los packs de 2 del catálogo (ver `unidades-pack.ts`). */
async function leerPacks(supabase: SupabaseClient): Promise<PacksDeDos> {
  const filas = await traerTodasLasFilas<{ combo_id: string; componente_id: string; cantidad: number }>((d, h) => supabase.from("sku_maestro_componentes").select("combo_id, componente_id, cantidad").order("id").range(d, h));
  return packsDeDos(filas.map((f) => ({ comboId: f.combo_id, componenteId: f.componente_id, cantidad: Number(f.cantidad) })));
}

/**
 * Lo que la base completa sola (`ven_completar_lineas`, migraciones 0378 y 0379): las líneas sin producto cuyo nombre exacto ya está unido a un único producto (3 líneas o más, nunca una variante) y las unidades de los 2x1. Sin `ordenes`, todo.
 * Nunca lanza (sin la migración no hace nada). Devuelve cuántas líneas cambiaron.
 */
export async function completarLineas(supabase: SupabaseClient, ordenes: string[] | null): Promise<number> {
  try {
    const { data, error } = await supabase.rpc("ven_completar_lineas", { p_ordenes: ordenes });
    if (error || !data || typeof data !== "object") return 0;
    return Object.values(data as Record<string, unknown>).reduce<number>((t, n) => t + (Number(n) || 0), 0);
  } catch {
    return 0;
  }
}

/** Une las variantes de la tienda que traen nuestro SKU y sobre las que nadie había decidido (`unionesPorSku`). `vinculado_por` queda vacío: lo hizo el sistema. */
async function unirVariantesPorSku(supabase: SupabaseClient, tiendaId: string): Promise<number> {
  const vs = await traerTodasLasFilas<{ id: string; sku: string | null; sku_maestro_id: string | null; no_fisico: boolean; vinculado_por: string | null; producto_titulo: string | null; variante_titulo: string | null }>((d, h) =>
    supabase.from("tienda_variantes").select("id, sku, sku_maestro_id, no_fisico, vinculado_por, producto_titulo, variante_titulo").eq("tienda_id", tiendaId).order("id").range(d, h),
  );
  // Un servicio (envío prioritario, garantía) sin unir ni decidir se marca «No sale de bodega» solo; nunca se toca lo que una persona decidió.
  const servicios = vs.filter((v) => !v.sku_maestro_id && !v.no_fisico && !v.vinculado_por && esVarianteDeServicio(v.sku, v.producto_titulo)).map((v) => v.id);
  for (let i = 0; i < servicios.length; i += 200) {
    await supabase.from("tienda_variantes").update({ no_fisico: true, vinculado_en: new Date().toISOString() }).in("id", servicios.slice(i, i + 200)).is("sku_maestro_id", null).is("vinculado_por", null).eq("no_fisico", false);
  }
  if (!vs.some((v) => !v.sku_maestro_id && v.sku)) return 0;
  const uniones = unionesPorSku(
    vs.map((v) => ({ id: v.id, sku: v.sku, skuMaestroId: v.sku_maestro_id, decidida: v.no_fisico || !!v.vinculado_por })),
    await catalogoPorSku(supabase),
  );
  const porProducto = new Map<string, string[]>();
  for (const u of uniones) porProducto.set(u.skuId, [...(porProducto.get(u.skuId) ?? []), u.id]);
  const ahora = new Date().toISOString();
  let total = 0;
  for (const [skuId, ids] of porProducto) {
    for (let i = 0; i < ids.length; i += 200) {
      const { error, count } = await supabase
        .from("tienda_variantes")
        .update({ sku_maestro_id: skuId, vinculado_en: ahora }, { count: "exact" })
        .in("id", ids.slice(i, i + 200))
        .is("sku_maestro_id", null)
        .is("vinculado_por", null)
        .eq("no_fisico", false);
      if (!error) total += count ?? 0;
    }
  }
  return total;
}

/** Trae todos los productos y variantes de la tienda desde Shopify a `tienda_variantes`. Las uniones que ya hay no se tocan; las que traen nuestro SKU se unen solas. */
export async function traerProductosTienda(supabase: SupabaseClient, tienda: { id: string; nombre: string }): Promise<ResultadoProductos> {
  const app = await appDeTienda(tienda.nombre);
  if (!app) throw new Error(`Faltan las claves de ${tienda.nombre} en Vercel.`);
  const { token } = await accesoDeApp(app);
  const productos: ProductoGql[] = [];
  let despues: string | null = null;
  for (let pagina = 0; pagina < 40; pagina++) {
    const r = await fetch(`https://${app.dominio}/admin/api/${VERSION_API}/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token, Accept: "application/json" },
      body: JSON.stringify({ query: CONSULTA, variables: { despues } }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Error(`Shopify respondió ${r.status} al leer los productos de ${tienda.nombre}.`);
    const cuerpo = (await r.json()) as { data?: { products: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: ProductoGql[] } }; errors?: { message: string }[] };
    if (cuerpo.errors?.length) throw new Error(`Shopify no dio los productos de ${tienda.nombre}: ${cuerpo.errors.map((e) => e.message).join("; ")}`);
    const p = cuerpo.data?.products;
    if (!p) break;
    productos.push(...p.nodes);
    if (!p.pageInfo.hasNextPage) break;
    despues = p.pageInfo.endCursor;
  }

  const { data: antes } = await supabase.from("tienda_variantes").select("shopify_variante_id, foto_url").eq("tienda_id", tienda.id);
  const previas = new Map((antes ?? []).map((v) => [Number(v.shopify_variante_id), (v.foto_url as string | null) ?? null]));
  const ahora = new Date().toISOString();
  const filas = productos.flatMap((p) =>
    p.variants.nodes.map((v) => ({
      tienda_id: tienda.id,
      shopify_variante_id: idDe(v.id),
      shopify_producto_id: idDe(p.id),
      producto_titulo: p.title.slice(0, 500),
      variante_titulo: v.title?.slice(0, 300) ?? null,
      sku: v.sku?.trim() || null,
      precio: v.price !== null && v.price !== undefined && Number.isFinite(Number(v.price)) ? Number(v.price) : null,
      foto_url: v.image?.url ?? p.featuredImage?.url ?? null,
      estado_shopify: p.status?.toLowerCase() ?? null,
      en_shopify: true,
      actualizado_en: ahora,
    })),
  );
  for (let i = 0; i < filas.length; i += 500) {
    const { error } = await supabase.from("tienda_variantes").upsert(filas.slice(i, i + 500), { onConflict: "tienda_id,shopify_variante_id" });
    if (error) throw new Error(`tienda_variantes: ${error.message}`);
  }
  // Lo que ya no está en Shopify queda marcado (no se borra: su unión y sus pedidos siguen).
  const vigentes = new Set(filas.map((f) => f.shopify_variante_id));
  const yaNo = [...previas.keys()].filter((id) => !vigentes.has(id));
  for (let i = 0; i < yaNo.length; i += 200) await supabase.from("tienda_variantes").update({ en_shopify: false }).eq("tienda_id", tienda.id).in("shopify_variante_id", yaNo.slice(i, i + 200));
  // Si cambió la foto, la huella vieja ya no sirve.
  const fotoCambio = filas.filter((f) => previas.has(f.shopify_variante_id) && previas.get(f.shopify_variante_id) !== f.foto_url).map((f) => f.shopify_variante_id);
  for (let i = 0; i < fotoCambio.length; i += 200)
    await supabase.from("tienda_variantes").update({ foto_huella: null }).eq("tienda_id", tienda.id).in("shopify_variante_id", fotoCambio.slice(i, i + 200));
  const unidas = await unirVariantesPorSku(supabase, tienda.id);
  const huellas = await completarHuellas(supabase, tienda.id);
  return { productos: productos.length, variantes: filas.length, nuevas: filas.filter((f) => !previas.has(f.shopify_variante_id)).length, yaNoEstan: yaNo.length, huellas, unidas };
}

/** La huella de las fotos que todavía no la tienen (para sugerir por foto), unas pocas por vez. Nunca lanza. */
async function completarHuellas(supabase: SupabaseClient, tiendaId: string): Promise<number> {
  const { data } = await supabase.from("tienda_variantes").select("id, foto_url").eq("tienda_id", tiendaId).is("foto_huella", null).not("foto_url", "is", null).limit(HUELLAS_POR_VEZ);
  let hechas = 0;
  for (const v of data ?? []) {
    try {
      const d = await descargarPublico(fotoChica(v.foto_url as string), 3 * 1024 * 1024);
      if ("error" in d) continue;
      const h = await huellaFoto(d.bytes);
      if (!h) continue;
      await supabase.from("tienda_variantes").update({ foto_huella: h }).eq("id", v.id);
      hechas++;
    } catch {
      // Esa foto queda para la próxima.
    }
  }
  return hechas;
}

/** La unidad de Finanzas de una tienda (Kenku → KENKU, del mismo país), o null. */
async function unidadDeTienda(supabase: SupabaseClient, tiendaId: string): Promise<string | null> {
  const { data: t } = await supabase.from("tiendas").select("nombre, paises(codigo)").eq("id", tiendaId).maybeSingle();
  if (!t) return null;
  const pais = (Array.isArray(t.paises) ? t.paises[0] : t.paises) as { codigo: string } | null;
  const { data: us } = await supabase.from("fin_unidades").select("id, nombre").eq("clase", "tienda").eq("pais", pais?.codigo ?? "");
  return (us ?? []).find((u) => mismaTiendaUnidad(t.nombre as string, u.nombre as string))?.id ?? null;
}

/**
 * Pasa las uniones de la tienda a las líneas de sus pedidos (`ven_orden_lineas.sku_maestro_id`): por la unión del SKU de Shopify; si no la hay y la línea no
 * tiene producto, por nuestro «N.º/SKU» (así el pedido de un producto recién creado no queda «Sin vincular»); y, en las líneas sin SKU (el Excel), por el
 * nombre exacto del producto cuando ese producto de Shopify tiene una sola unión. En un 2x1 o pack de 2, la cantidad decide entre el pack y el individual (`productoSegunUnidades`).
 * Solo cambia las líneas cuyo producto no coincide. Devuelve cuántas.
 */
export async function aplicarVinculosDeTienda(supabase: SupabaseClient, tiendaId: string, soloOrdenes?: string[]): Promise<number> {
  const unidad = await unidadDeTienda(supabase, tiendaId);
  if (!unidad) return 0;
  // Todas las vinculadas, de a 1 000 (17 nov 2026: Oferfy pasó las 1 000 y las que quedaban fuera nunca llegaban a sus pedidos).
  const vs = await traerTodasLasFilas<{ sku: string | null; producto_titulo: string; sku_maestro_id: string }>((d, h) =>
    supabase.from("tienda_variantes").select("sku, producto_titulo, sku_maestro_id").eq("tienda_id", tiendaId).not("sku_maestro_id", "is", null).order("id").range(d, h),
  );
  // Un SKU puede estar en dos variantes unidas a productos distintos (un pack y el individual comparten SKU): ver `destinoDeSku`.
  const porSku = new Map<string, Set<string>>();
  const porTitulo = new Map<string, Set<string>>();
  for (const v of vs) {
    if (v.sku) porSku.set(skuLimpio(v.sku as string), (porSku.get(skuLimpio(v.sku as string)) ?? new Set()).add(v.sku_maestro_id as string));
    const t = nombreComparable(v.producto_titulo as string);
    porTitulo.set(t, (porTitulo.get(t) ?? new Set()).add(v.sku_maestro_id as string));
  }
  // Los SKU que una persona dejó sin unir (o marcó «no sale de bodega»): sus líneas no se unen por el SKU.
  const decididas = await traerTodasLasFilas<{ sku: string | null }>((d, h) =>
    supabase.from("tienda_variantes").select("sku").eq("tienda_id", tiendaId).is("sku_maestro_id", null).not("vinculado_por", "is", null).order("id").range(d, h),
  );
  const sinUnir = new Set(decididas.flatMap((v) => (v.sku ? [skuLimpio(v.sku)] : [])));
  const packs = await leerPacks(supabase);
  // Nuestro catálogo solo se lee si hace falta.
  let catalogo: ((sku: string | null | undefined) => string | null) | null = null;
  // Las líneas de la tienda (o solo las de esos pedidos), de a 1 000. Se agrupan por lo que las une (su SKU o el nombre del producto) y su destino.
  type Grupo = { destino: string; campo: "sku" | "producto"; valor: string; soloVacias: boolean; varias: boolean; nombre: string | null };
  const grupos = new Map<string, Grupo & { ordenes: Set<string> }>();
  for (let desde = 0; ; desde += 1000) {
    let q = supabase.from("ven_orden_lineas").select("orden_id, linea, producto, cantidad, sku, sku_maestro_id, ven_ordenes!inner(unidad_id)").eq("ven_ordenes.unidad_id", unidad);
    if (soloOrdenes) q = q.in("orden_id", soloOrdenes);
    const { data, error } = await q.order("orden_id").order("linea").range(desde, desde + 999);
    if (error || !data?.length) break;
    for (const l of data as { orden_id: string; linea: number; producto: string | null; cantidad: number; sku: string | null; sku_maestro_id: string | null }[]) {
      let destino: string | undefined;
      let campo: "sku" | "producto" = "sku";
      let valor = "";
      let soloVacias = false;
      if (l.sku) {
        const ids = porSku.get(skuLimpio(l.sku));
        destino = ids ? destinoDeSku(ids, l.producto ? porTitulo.get(nombreComparable(l.producto)) : undefined, packs) : undefined;
        valor = l.sku;
      }
      // Nuestro «N.º/SKU»: solo para una línea sin producto (lo ya unido no se cambia por esto).
      if (!destino && l.sku && !l.sku_maestro_id && !sinUnir.has(skuLimpio(l.sku))) {
        catalogo ??= await catalogoPorSku(supabase);
        destino = catalogo(l.sku) ?? undefined;
        soloVacias = !!destino;
      }
      // Sin SKU (el Excel) o con un SKU que ya no está en Shopify (el pedido guarda el SKU que tenía el producto ese día): por el nombre exacto.
      if (!destino && l.producto) {
        const s = porTitulo.get(nombreComparable(l.producto));
        if (s?.size === 1) destino = [...s][0];
        campo = "producto";
        valor = l.producto;
      }
      if (!destino) continue;
      const cantidad = Number(l.cantidad);
      destino = productoSegunUnidades(destino, cantidad, l.producto ?? "", packs);
      if (destino === l.sku_maestro_id) continue;
      const varias = cantidad >= 2;
      const clave = JSON.stringify([destino, campo, valor, soloVacias, varias, l.producto]);
      const g = grupos.get(clave) ?? { destino, campo, valor, soloVacias, varias, nombre: l.producto, ordenes: new Set<string>() };
      g.ordenes.add(l.orden_id);
      grupos.set(clave, g);
    }
    if (data.length < 1000) break;
  }
  // Cada grupo se actualiza de a 150 pedidos (por su SKU o su nombre exacto dentro de esos pedidos), 8 consultas a la vez.
  const tareas: (Grupo & { ordenes: string[] })[] = [];
  for (const g of grupos.values()) {
    const ordenes = [...g.ordenes];
    for (let i = 0; i < ordenes.length; i += 150) tareas.push({ ...g, ordenes: ordenes.slice(i, i + 150) });
  }
  let total = 0;
  for (let i = 0; i < tareas.length; i += 8) {
    const hechas = await Promise.all(
      tareas.slice(i, i + 8).map((t) => {
        let q = supabase.from("ven_orden_lineas").update({ sku_maestro_id: t.destino }, { count: "exact" }).eq(t.campo, t.valor).in("orden_id", t.ordenes);
        q = t.varias ? q.gte("cantidad", 2) : q.lt("cantidad", 2);
        if (t.campo === "sku" && t.nombre !== null) q = q.eq("producto", t.nombre);
        return t.soloVacias ? q.is("sku_maestro_id", null) : q;
      }),
    );
    for (const { error, count } of hechas) if (!error) total += count ?? 0;
  }
  return total;
}

/** Cuando se deshace una unión: las líneas de la tienda con ese SKU que tenían ese producto (o su pack de 2, o su individual) lo pierden. */
export async function quitarVinculoDeLineas(supabase: SupabaseClient, tiendaId: string, sku: string, anterior: string): Promise<void> {
  const unidad = await unidadDeTienda(supabase, tiendaId);
  if (!unidad) return;
  const packs = await leerPacks(supabase);
  const suyos = [anterior, packs.baseDe.get(anterior), packs.packDe.get(anterior)].filter((x): x is string => !!x);
  const { data } = await supabase.from("ven_orden_lineas").select("orden_id, ven_ordenes!inner(unidad_id)").eq("ven_ordenes.unidad_id", unidad).eq("sku", sku).in("sku_maestro_id", suyos).limit(5000);
  const ordenes = [...new Set((data ?? []).map((l) => l.orden_id as string))];
  for (let i = 0; i < ordenes.length; i += 150)
    await supabase.from("ven_orden_lineas").update({ sku_maestro_id: null }).eq("sku", sku).in("sku_maestro_id", suyos).in("orden_id", ordenes.slice(i, i + 150));
}

/** Para los pedidos recién guardados (por su `origen_clave`): sus líneas toman el producto de las uniones de su tienda y lo que la base completa sola. Nunca lanza. */
export async function aplicarVinculosDeOrdenes(supabase: SupabaseClient, origenClaves: string[]): Promise<void> {
  try {
    if (!origenClaves.length) return;
    const { data: ords } = await supabase.from("ven_ordenes").select("id, unidad_id").in("origen_clave", origenClaves.slice(0, 500));
    const porUnidad = new Map<string, string[]>();
    for (const o of ords ?? []) porUnidad.set(o.unidad_id as string, [...(porUnidad.get(o.unidad_id as string) ?? []), o.id as string]);
    if (!porUnidad.size) return;
    const { data: tiendas } = await supabase.from("tiendas").select("id");
    for (const t of tiendas ?? []) {
      const unidad = await unidadDeTienda(supabase, t.id as string);
      const ids = unidad ? porUnidad.get(unidad) : undefined;
      if (ids?.length) await aplicarVinculosDeTienda(supabase, t.id as string, ids);
    }
    // También los pedidos de unidades sin tienda conectada.
    await completarLineas(supabase, (ords ?? []).map((o) => o.id as string));
  } catch {
    // La próxima revisión de la tienda lo completa.
  }
}
