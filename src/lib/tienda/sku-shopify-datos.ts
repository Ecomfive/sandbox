// SKU y código de barras en Shopify (22 dic 2026): lee las variantes activas de una tienda, dice qué les falta (`sku-shopify.ts`), lo escribe y lo deshace.
// Solo se cambian el SKU y el código de barras (permiso `write_products`); el nombre, la foto, el precio y el inventario no se tocan. Cada cambio queda en
// `tienda_sku_cambios` (migración 1068) con lo que había antes. Solo servidor.

import type { SupabaseClient } from "@supabase/supabase-js";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { prepararContexto } from "@/lib/publicaciones/vincular";
import { pedirIA } from "@/lib/publicaciones/ia/proveedor";
import { guardarEnLaBase, leerDeLaBase } from "@/lib/compartir-lectura-base";
import { RECIBEN_AVISOS_SEGURIDAD } from "@/lib/seguridad/avisos-seguridad-reglas";
import { leerNumerosPropios } from "@/lib/wms/codigos-producto";
import { tokenCon } from "./escribir-shopify";
import { aplicarVinculosDeTienda, traerProductosTienda } from "./productos-shopify";
import { accesoDeApp, appDeTienda, olvidarAcceso, type AppTienda } from "./shopify-app";
import { cambiosDeSku, type CambioSku, type Componente, type ProductoNuestro, type VarianteViva } from "./sku-shopify";
import { buscarCandidatos, DIAS_SIN_REPETIR_IA, MAX_IA_POR_PASADA, pedidoCompararConCatalogo, productoDeLaIA, type CandidatoCatalogo } from "./sku-por-foto";
import { nombreVariante, sugerirParaVariante, tituloVariante } from "./vincular-variante";
import { enlaceDeAviso } from "./aviso-sku-enlace";

const VERSION_API = "2026-07";
const PERMISO = "write_products";
export const FALTA_MIGRACION_SKU = "Falta correr en Supabase la migración 1068 (SKU automáticos en Shopify).";
/** Un cambio que Shopify rechazó no se reintenta solo antes de un día. */
const REINTENTO_MS = 24 * 3_600_000;

export interface TiendaSku {
  id: string;
  nombre: string;
}
export interface QuienSku {
  id: string | null;
  nombre: string;
}

async function graphql<T>(app: AppTienda, token: string, query: string, variables: Record<string, unknown>): Promise<T> {
  const r = await fetch(`https://${app.dominio}/admin/api/${VERSION_API}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token, Accept: "application/json" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(20_000),
  });
  const cuerpo = (await r.json().catch(() => ({}))) as { data?: T; errors?: { message: string }[] };
  if (!r.ok || cuerpo.errors?.length || !cuerpo.data) throw new Error(`Shopify (${app.tienda}): ${cuerpo.errors?.[0]?.message ?? `HTTP ${r.status}`}`);
  return cuerpo.data;
}

const idDe = (gid: string) => Number(String(gid).split("/").pop());

const ACTIVOS = `query($despues: String) {
  products(first: 50, after: $despues, query: "status:active") {
    pageInfo { hasNextPage endCursor }
    nodes { id title variants(first: 100) { nodes { id title sku barcode } } }
  }
}`;

interface PaginaActivos {
  products: {
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: { id: string; title: string; variants: { nodes: { id: string; title: string; sku: string | null; barcode: string | null }[] } }[];
  };
}

/** Las variantes de los productos activos, como están ahora en Shopify, con su unión guardada aquí. */
async function variantesVivas(supabase: SupabaseClient, tienda: TiendaSku, app: AppTienda, token: string): Promise<VarianteViva[]> {
  const uniones = new Map(
    (
      await traerTodasLasFilas<{ shopify_variante_id: number; sku_maestro_id: string | null; no_fisico: boolean }>((d, h) =>
        supabase.from("tienda_variantes").select("shopify_variante_id, sku_maestro_id, no_fisico").eq("tienda_id", tienda.id).order("id").range(d, h),
      )
    ).map((f) => [Number(f.shopify_variante_id), f] as const),
  );
  const salida: VarianteViva[] = [];
  let despues: string | null = null;
  for (let pagina = 0; pagina < 60; pagina++) {
    const r: PaginaActivos = await graphql<PaginaActivos>(app, token, ACTIVOS, { despues });
    for (const prod of r.products.nodes) {
      for (const v of prod.variants.nodes) {
        const u = uniones.get(idDe(v.id));
        const t = tituloVariante(v.title);
        salida.push({ varianteId: idDe(v.id), productoId: idDe(prod.id), nombre: t ? `${prod.title} · ${t}` : prod.title, sku: v.sku, barras: v.barcode, skuMaestroId: u?.sku_maestro_id ?? null, noFisico: u?.no_fisico ?? false });
      }
    }
    if (!r.products.pageInfo.hasNextPage) break;
    despues = r.products.pageInfo.endCursor;
  }
  return salida;
}

async function catalogo(supabase: SupabaseClient): Promise<{ productos: ProductoNuestro[]; componentes: Componente[] }> {
  const [ps, cs, propios] = await Promise.all([
    traerTodasLasFilas<{ id: string; codigo: string; numero: number | null; codigo_barras: string | null; padre_id: string | null }>((d, h) =>
      supabase.from("skus_maestros").select("id, codigo, numero, codigo_barras, padre_id").order("id").range(d, h),
    ),
    traerTodasLasFilas<{ combo_id: string; componente_id: string; cantidad: number }>((d, h) => supabase.from("sku_maestro_componentes").select("combo_id, componente_id, cantidad").order("id").range(d, h)),
    leerNumerosPropios(supabase),
  ]);
  return {
    productos: ps.map((p) => ({ id: p.id, codigo: p.codigo, numero: p.numero, barras: p.codigo_barras, padreId: p.padre_id, numeroPropio: propios.get(p.id) ?? null })),
    componentes: cs.map((c) => ({ comboId: c.combo_id, componenteId: c.componente_id, cantidad: Number(c.cantidad) })),
  };
}

export interface RevisionSku {
  cambios: CambioSku[];
  /** Variantes de productos activos. */
  activas: number;
  /** Las que aún no están unidas a un producto nuestro. */
  sinUnir: number;
  /** Los ids de Shopify de esas variantes (para que un aviso lleve a ellas). */
  sinUnirIds: number[];
  /** La app de la tienda ya puede cambiar productos. */
  puedeEscribir: boolean;
}

/** Qué le falta hoy a la tienda. Solo lee. */
export async function revisarSkuDeTienda(supabase: SupabaseClient, tienda: TiendaSku): Promise<RevisionSku> {
  const app = await appDeTienda(tienda.nombre);
  if (!app) throw new Error(`Faltan las claves de ${tienda.nombre} en Vercel.`);
  // La llave guardada dura casi un día: si todavía no trae el permiso, se pide una nueva (se pudo haber aprobado hace un momento).
  const conPermiso = (s: string) => s.split(",").map((x) => x.trim()).includes(PERMISO);
  let { token, scope } = await accesoDeApp(app);
  if (!conPermiso(scope)) {
    olvidarAcceso(app);
    ({ token, scope } = await accesoDeApp(app));
  }
  const [variantes, { productos, componentes }] = await Promise.all([variantesVivas(supabase, tienda, app, token), catalogo(supabase)]);
  return {
    cambios: cambiosDeSku(variantes, productos, componentes),
    activas: variantes.length,
    sinUnir: variantes.filter((v) => !v.skuMaestroId && !v.noFisico).length,
    sinUnirIds: variantes.filter((v) => !v.skuMaestroId && !v.noFisico).map((v) => v.varianteId),
    puedeEscribir: conPermiso(scope),
  };
}

const CAMBIAR = `mutation($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
  productVariantsBulkUpdate(productId: $productId, variants: $variants, allowPartialUpdates: true) {
    productVariants { id }
    userErrors { field message }
  }
}`;

interface Escritura {
  varianteId: number;
  productoId: number;
  sku: string;
  /** null = no se manda. */
  barras: string | null;
}

/** Escribe un producto de Shopify por vez. Devuelve el motivo de cada variante que no se pudo. */
async function escribir(app: AppTienda, token: string, escrituras: readonly Escritura[], limite: number): Promise<Map<number, string>> {
  const porProducto = new Map<number, Escritura[]>();
  for (const e of escrituras) porProducto.set(e.productoId, [...(porProducto.get(e.productoId) ?? []), e]);
  const fallos = new Map<number, string>();
  for (const [productoId, vs] of porProducto) {
    if (Date.now() > limite) {
      for (const e of vs) fallos.set(e.varianteId, "No alcanzó el tiempo: queda para la próxima.");
      continue;
    }
    try {
      const r = await graphql<{ productVariantsBulkUpdate: { productVariants: { id: string }[] | null; userErrors: { field: string[] | null; message: string }[] } }>(app, token, CAMBIAR, {
        productId: `gid://shopify/Product/${productoId}`,
        variants: vs.map((e) => ({ id: `gid://shopify/ProductVariant/${e.varianteId}`, inventoryItem: { sku: e.sku }, ...(e.barras === null ? {} : { barcode: e.barras }) })),
      });
      const hechas = new Set((r.productVariantsBulkUpdate.productVariants ?? []).map((x) => idDe(x.id)));
      const errores = r.productVariantsBulkUpdate.userErrors;
      for (const [i, e] of vs.entries()) {
        // El campo del error dice qué variante fue («variants», «0», …).
        const suyo = errores.find((x) => x.field?.[1] === String(i));
        if (suyo) fallos.set(e.varianteId, suyo.message);
        else if (!hechas.has(e.varianteId) && errores.length) fallos.set(e.varianteId, errores[0].message);
      }
    } catch (err) {
      for (const e of vs) fallos.set(e.varianteId, err instanceof Error ? err.message : "Shopify no respondió.");
    }
  }
  return fallos;
}

/**
 * Escribe esos cambios en la tienda. Primero deja anotado lo que había (para poder deshacer), después escribe y marca lo que falló.
 */
export async function aplicarCambiosSku(
  supabase: SupabaseClient,
  tienda: TiendaSku,
  cambios: readonly CambioSku[],
  quien: QuienSku,
  origen: "manual" | "automatico",
  limite = Date.now() + 200_000,
): Promise<{ hechos: number; errores: number; primerError: string | null }> {
  if (!cambios.length) return { hechos: 0, errores: 0, primerError: null };
  const app = await appDeTienda(tienda.nombre);
  if (!app) throw new Error(`Faltan las claves de ${tienda.nombre} en Vercel.`);
  const token = await tokenCon(app, PERMISO, "cambiar el SKU");
  const { data: filas, error } = await supabase
    .from("tienda_sku_cambios")
    .insert(
      cambios.map((c) => ({
        tienda_id: tienda.id,
        shopify_producto_id: c.productoId,
        shopify_variante_id: c.varianteId,
        nombre: c.nombre.slice(0, 500),
        sku_antes: c.skuAntes,
        sku_despues: c.skuDespues,
        barras_antes: c.barrasAntes,
        barras_despues: c.barrasDespues,
        origen,
        usuario_id: quien.id,
        usuario_nombre: quien.nombre,
      })),
    )
    .select("id, shopify_variante_id");
  if (error) throw new Error(/tienda_sku_cambios/.test(error.message) ? FALTA_MIGRACION_SKU : "No se pudo anotar el cambio antes de escribirlo: no se escribió nada.");

  const fallos = await escribir(app, token, cambios.map((c) => ({ varianteId: c.varianteId, productoId: c.productoId, sku: c.skuDespues, barras: c.barrasDespues })), limite);
  for (const f of filas ?? []) {
    const motivo = fallos.get(Number(f.shopify_variante_id));
    if (motivo) await supabase.from("tienda_sku_cambios").update({ error: motivo.slice(0, 500) }).eq("id", f.id);
  }
  const hechos = cambios.filter((c) => !fallos.has(c.varianteId));
  for (const c of hechos) await supabase.from("tienda_variantes").update({ sku: c.skuDespues }).eq("tienda_id", tienda.id).eq("shopify_variante_id", c.varianteId);
  return { hechos: hechos.length, errores: fallos.size, primerError: [...fallos.values()][0] ?? null };
}

/** Devuelve una variante a lo que tenía antes de ese cambio. */
export async function deshacerCambioSku(supabase: SupabaseClient, tienda: TiendaSku, cambioId: string, quien: QuienSku): Promise<{ error?: string; resumen?: string }> {
  const { data: c, error } = await supabase
    .from("tienda_sku_cambios")
    .select("id, shopify_producto_id, shopify_variante_id, nombre, sku_antes, barras_antes, barras_despues, deshecho_en, error")
    .eq("id", cambioId)
    .eq("tienda_id", tienda.id)
    .maybeSingle();
  if (error || !c) return { error: "Ese cambio ya no está." };
  if (c.deshecho_en) return { error: "Ese cambio ya se deshizo." };
  if (c.error) return { error: "Ese cambio no llegó a Shopify: no hay nada que deshacer." };
  const app = await appDeTienda(tienda.nombre);
  if (!app) return { error: `Faltan las claves de ${tienda.nombre} en Vercel.` };
  const token = await tokenCon(app, PERMISO, "cambiar el SKU");
  const fallos = await escribir(
    app,
    token,
    [{ varianteId: Number(c.shopify_variante_id), productoId: Number(c.shopify_producto_id), sku: (c.sku_antes as string | null) ?? "", barras: c.barras_despues === null ? null : ((c.barras_antes as string | null) ?? "") }],
    Date.now() + 30_000,
  );
  const fallo = fallos.get(Number(c.shopify_variante_id));
  if (fallo) return { error: fallo };
  await supabase.from("tienda_sku_cambios").update({ deshecho_en: new Date().toISOString(), deshecho_por_nombre: quien.nombre }).eq("id", cambioId);
  await supabase.from("tienda_variantes").update({ sku: (c.sku_antes as string | null) || null }).eq("tienda_id", tienda.id).eq("shopify_variante_id", c.shopify_variante_id);
  return { resumen: `${c.nombre}: volvió al SKU de antes. No se vuelve a cambiar solo.` };
}

export interface CambioAnotado {
  id: string;
  nombre: string;
  skuAntes: string | null;
  skuDespues: string | null;
  barrasAntes: string | null;
  barrasDespues: string | null;
  automatico: boolean;
  quien: string | null;
  cuando: string;
  error: string | null;
  deshecho: boolean;
}

/** Los últimos cambios de la tienda. null = falta la migración 1068. */
export async function cambiosRecientes(supabase: SupabaseClient, tiendaId: string, cuantos = 30): Promise<CambioAnotado[] | null> {
  const { data, error } = await supabase
    .from("tienda_sku_cambios")
    .select("id, nombre, sku_antes, sku_despues, barras_antes, barras_despues, origen, usuario_nombre, creado_en, error, deshecho_en")
    .eq("tienda_id", tiendaId)
    .order("creado_en", { ascending: false })
    .limit(cuantos);
  if (error) return null;
  return (data ?? []).map((f) => ({
    id: f.id as string,
    nombre: f.nombre as string,
    skuAntes: f.sku_antes as string | null,
    skuDespues: f.sku_despues as string | null,
    barrasAntes: f.barras_antes as string | null,
    barrasDespues: f.barras_despues as string | null,
    automatico: f.origen === "automatico",
    quien: f.usuario_nombre as string | null,
    cuando: f.creado_en as string,
    error: f.error as string | null,
    deshecho: !!f.deshecho_en,
  }));
}

/** Lo que alguien deshizo, o Shopify rechazó hace poco: el automático no lo vuelve a intentar. */
async function noRepetir(supabase: SupabaseClient, tiendaId: string): Promise<Set<string>> {
  const filas = await traerTodasLasFilas<{ shopify_variante_id: number; sku_despues: string | null; creado_en: string; error: string | null; deshecho_en: string | null }>((d, h) =>
    supabase.from("tienda_sku_cambios").select("shopify_variante_id, sku_despues, creado_en, error, deshecho_en").eq("tienda_id", tiendaId).order("id").range(d, h),
  );
  return new Set(
    filas.filter((f) => f.deshecho_en || (f.error && Date.now() - Date.parse(f.creado_en) < REINTENTO_MS)).map((f) => `${Number(f.shopify_variante_id)}|${f.sku_despues}`),
  );
}

/**
 * Une solas las variantes ACTIVAS de la tienda que no tienen SKU (22 dic 2026, pedido de Jhokser: un producto que se activa sin SKU, sobre todo en Kenku, se reconoce por su nombre y su foto).
 * Solo productos de Shopify con una variante. En orden: (1) el nombre es el de un producto nuestro; (2) un solo producto coincide por nombre parecido y por foto (`buscarCandidatos`);
 * (3) con duda, una IA con visión compara la foto de Shopify con las de los candidatos y solo se une si dice «mismo» de uno (hasta `MAX_IA_POR_PASADA` por pasada; no repite la pregunta
 * en `DIAS_SIN_REPETIR_IA` días). `vinculado_por` queda vacío (lo hizo el sistema) y se deshace desde la pantalla con «Cambiar» o «Quitar».
 */
async function unirSinSku(supabase: SupabaseClient, tiendaId: string): Promise<{ total: number; porFoto: number; porIA: number; hechas: UnionAutomatica[] }> {
  const vs = await traerTodasLasFilas<{ id: string; shopify_producto_id: number; producto_titulo: string; variante_titulo: string | null; sku: string | null; sku_maestro_id: string | null; no_fisico: boolean; vinculado_por: string | null; estado_shopify: string | null; en_shopify: boolean; foto_url: string | null; foto_huella: string | null }>((d, h) =>
    supabase.from("tienda_variantes").select("id, shopify_producto_id, producto_titulo, variante_titulo, sku, sku_maestro_id, no_fisico, vinculado_por, estado_shopify, en_shopify, foto_url, foto_huella").eq("tienda_id", tiendaId).order("id").range(d, h),
  );
  const cuantas = new Map<number, number>();
  for (const v of vs) if (v.en_shopify) cuantas.set(Number(v.shopify_producto_id), (cuantas.get(Number(v.shopify_producto_id)) ?? 0) + 1);
  // También las que traen un SKU que no es de ningún producto nuestro (31 dic 2026, pedido de Jhokser: «con un SKU distinto»): ya pasaron por la unión por SKU y no calzaron. Un SKU de pack o combo no.
  const candidatas = vs.filter((v) => v.en_shopify && v.estado_shopify === "active" && (!v.sku?.trim() || !/^(combo|packs?)\//i.test(v.sku.trim())) && !v.sku_maestro_id && !v.no_fisico && !v.vinculado_por && cuantas.get(Number(v.shopify_producto_id)) === 1);
  const vacio = { total: 0, porFoto: 0, porIA: 0, hechas: [] as UnionAutomatica[] };
  if (!candidatas.length) return vacio;
  const [skus, { componentes }] = await Promise.all([
    traerTodasLasFilas<{ id: string; codigo: string; nombre: string; tipo: string; foto_url: string | null; foto_huella: string | null }>((d, h) =>
      supabase.from("skus_maestros").select("id, codigo, nombre, tipo, foto_url, foto_huella").is("padre_id", null).order("id").range(d, h),
    ),
    catalogo(supabase),
  ]);
  const ctx = prepararContexto(skus.map((s) => ({ id: s.id, codigo: s.codigo, nombre: s.nombre, tipo: s.tipo, huella: null })), componentes);
  const catalogoFotos: CandidatoCatalogo[] = skus.map((s) => ({ id: s.id, codigo: s.codigo, nombre: s.nombre, foto: s.foto_url, huella: s.foto_huella && s.foto_huella.length === 16 ? s.foto_huella : null, combo: s.tipo === "combo" }));
  const clave = `sku_ia|${tiendaId}`;
  const intentos = (await leerDeLaBase<Record<string, number>>(supabase, clave, 365 * 24 * 3_600_000)) ?? {};
  const corte = Date.now() - DIAS_SIN_REPETIR_IA * 24 * 3_600_000;
  let preguntadas = 0;
  let consultas = false;
  const cuenta = { total: 0, porFoto: 0, porIA: 0, hechas: [] as UnionAutomatica[] };
  const hechas: UnionAutomatica[] = [];
  const porId = new Map(skus.map((s) => [s.id, s]));
  const unir = async (v: { id: string; producto_titulo: string; variante_titulo: string | null; foto_url: string | null }, skuId: string, metodo: UnionAutomatica["metodo"]) => {
    const { error, count } = await supabase
      .from("tienda_variantes")
      .update({ sku_maestro_id: skuId, vinculado_en: new Date().toISOString() }, { count: "exact" })
      .eq("id", v.id)
      .is("sku_maestro_id", null)
      .is("vinculado_por", null);
    const ok = !error && (count ?? 0) > 0;
    const p = porId.get(skuId);
    if (ok && p) hechas.push({ varianteId: v.id, nombre: nombreVariante({ productoTitulo: v.producto_titulo, varianteTitulo: v.variante_titulo }), foto: v.foto_url, productoId: skuId, codigo: p.codigo, productoNombre: p.nombre, metodo, en: Date.now() });
    return ok;
  };
  for (const v of candidatas) {
    const s = sugerirParaVariante({ productoTitulo: v.producto_titulo, varianteTitulo: v.variante_titulo, sku: null, huella: null }, ctx);
    if (s.tipo === "seguro" && s.metodo === "nombre" && s.skuId) {
      if (await unir(v, s.skuId, "nombre")) cuenta.total++;
      continue;
    }
    const huella = v.foto_huella && v.foto_huella.length === 16 ? v.foto_huella : null;
    const { seguro, probable, paraIA } = buscarCandidatos(nombreVariante({ productoTitulo: v.producto_titulo, varianteTitulo: v.variante_titulo }).replace(" · ", " "), huella, catalogoFotos);
    if (seguro) {
      if (await unir(v, seguro, "foto")) {
        cuenta.total++;
        cuenta.porFoto++;
      }
      continue;
    }
    // Un solo producto comparte las palabras raras del título y la medida (31 dic 2026): se une y queda en «Unidos solos» para revisarlo.
    if (probable) {
      if (await unir(v, probable, "palabras")) cuenta.total++;
      continue;
    }
    const huellaDeLaFoto = `${huella ?? "-"}`;
    const previo = intentos[`${v.id}|${huellaDeLaFoto}`];
    if (!paraIA.length || !v.foto_url || preguntadas >= MAX_IA_POR_PASADA || (previo && previo > corte)) continue;
    preguntadas++;
    consultas = true;
    intentos[`${v.id}|${huellaDeLaFoto}`] = Date.now();
    const r = await pedirIA(
      pedidoCompararConCatalogo({ nombre: nombreVariante({ productoTitulo: v.producto_titulo, varianteTitulo: v.variante_titulo }), foto: v.foto_url }, paraIA.map((c) => ({ nombre: c.nombre, foto: c.foto! }))),
      false,
      { operacion: "sku_shopify_foto", modulo: "tienda-tiendas" },
    );
    if (!("texto" in r)) continue;
    const id = productoDeLaIA(r.texto, paraIA);
    if (id && (await unir(v, id, "ia"))) {
      cuenta.total++;
      cuenta.porIA++;
    }
  }
  if (consultas) await guardarEnLaBase(supabase, clave, Object.fromEntries(Object.entries(intentos).filter(([, t]) => t > corte)));
  if (hechas.length) await registrarUniones(supabase, tiendaId, hechas);
  cuenta.hechas = hechas;
  return cuenta;
}

/**
 * Los avisos de este automático son solo para Jhokser (22 dic 2026, pedido suyo): lo que el sistema une solo, lo que no se atreve a escribir (aviso en rojo), los productos activos que
 * no reconoce y los cambios que Shopify rechaza. Llegan en «Para ti» y llevan a Productos de Shopify de esa tienda. No se repite lo ya avisado (`sku_avisos|<tienda>`).
 */
const PERSONAS_DE_AVISO = ["Jhokser"];
async function avisarRevision(
  supabase: SupabaseClient,
  tienda: TiendaSku,
  d: { revisar: CambioSku[]; uniones: UnionAutomatica[]; sinUnir: number; sinUnirIds: number[]; errores: string | null },
): Promise<void> {
  try {
    const clave = `sku_avisos|${tienda.id}`;
    const previo = (await leerDeLaBase<{ claves: Record<string, number>; sinUnir: number }>(supabase, clave, 365 * 24 * 3_600_000)) ?? { claves: {}, sinUnir: 0 };
    const hoy = Date.now();
    const vigentes = Object.fromEntries(Object.entries(previo.claves).filter(([, t]) => t > hoy - 14 * 24 * 3_600_000));
    const partes: string[] = [];
    if (d.uniones.length)
      partes.push(`Se unieron solos ${d.uniones.length} producto(s) sin SKU: ${d.uniones.slice(0, 4).map((u) => `${u.nombre.slice(0, 40)} → ${u.codigo}`).join("; ")}${d.uniones.length > 4 ? "…" : ""}.`);
    const nuevos = d.revisar.filter((c) => !vigentes[`${c.varianteId}|${c.revisar}`]);
    for (const c of nuevos) vigentes[`${c.varianteId}|${c.revisar}`] = hoy;
    if (nuevos.length) partes.push(`${nuevos.length} con aviso en rojo (no se escriben solos): ${nuevos.slice(0, 3).map((c) => `${c.nombre.slice(0, 40)} (${c.revisar})`).join("; ")}${nuevos.length > 3 ? "…" : ""}.`);
    const hayNuevosSinUnir = d.sinUnir > previo.sinUnir;
    if (hayNuevosSinUnir) partes.push(`${d.sinUnir} producto(s) activo(s) que no se reconocen y esperan que los unas.`);
    if (d.errores && !vigentes[`error|${d.errores.slice(0, 80)}`]) {
      vigentes[`error|${d.errores.slice(0, 80)}`] = hoy;
      partes.push(`Shopify rechazó un cambio: ${d.errores.slice(0, 120)}`);
    }
    await guardarEnLaBase(supabase, clave, { claves: vigentes, sinUnir: d.sinUnir });
    if (!partes.length) return;
    const { data: perfiles } = await supabase.from("perfiles").select("id, nombre").or(PERSONAS_DE_AVISO.map((n) => `nombre.ilike.${n}%`).join(",")).eq("activo", true);
    const ids = (perfiles ?? []).map((p) => p.id as string).filter((id) => RECIBEN_AVISOS_SEGURIDAD.has(id));
    if (!ids.length) return;
    // Los productos del aviso (22 dic 2026): primero los de los avisos en rojo, después los unidos solos y los que no se reconocen; el clic los abre resaltados.
    const deShopify = [...nuevos.map((c) => c.varianteId), ...(hayNuevosSinUnir ? d.sinUnirIds : [])];
    const delSistema = d.uniones.map((u) => u.varianteId);
    let resaltar: string[] = [];
    if (deShopify.length) {
      const { data: filas } = await supabase.from("tienda_variantes").select("id, shopify_variante_id").eq("tienda_id", tienda.id).in("shopify_variante_id", deShopify.slice(0, 60));
      const porShopify = new Map((filas ?? []).map((f) => [Number(f.shopify_variante_id), f.id as string]));
      resaltar = deShopify.flatMap((n) => porShopify.get(n) ?? []);
    }
    const href = enlaceDeAviso(tienda.id, [...resaltar, ...delSistema], nuevos.length > 0);
    await supabase.from("notificaciones_usuario").insert(
      ids.map((usuario_id) => ({ usuario_id, tipo: "sku_shopify", titulo: `SKU en Shopify (${tienda.nombre}): hay algo por revisar`, texto: partes.join(" ").slice(0, 600), href, autor_nombre: "Sistema" })),
    );
  } catch {
    // Un aviso que no sale no frena la actualización.
  }
}

/** Una unión que hizo el sistema solo (un producto activo sin SKU), para que una persona la compruebe. */
export interface UnionAutomatica {
  varianteId: string;
  nombre: string;
  foto: string | null;
  productoId: string;
  codigo: string;
  productoNombre: string;
  /** Cómo se reconoció: el nombre igual, el nombre parecido con la foto, o la IA mirando las fotos. */
  metodo: "nombre" | "foto" | "ia" | "palabras";
  en: number;
}
const MAX_UNIONES_GUARDADAS = 60;
const SIN_VENCER_MS = 365 * 24 * 3_600_000;
const claveUniones = (tiendaId: string) => `uniones_auto|${tiendaId}`;

async function registrarUniones(supabase: SupabaseClient, tiendaId: string, nuevas: UnionAutomatica[]): Promise<void> {
  const previas = (await leerDeLaBase<UnionAutomatica[]>(supabase, claveUniones(tiendaId), SIN_VENCER_MS)) ?? [];
  const ids = new Set(nuevas.map((n) => n.varianteId));
  await guardarEnLaBase(supabase, claveUniones(tiendaId), [...nuevas, ...previas.filter((p) => !ids.has(p.varianteId))].slice(0, MAX_UNIONES_GUARDADAS));
}

/** Las uniones hechas solas que siguen en pie: la variante sigue unida a ese producto y nadie la cambió. Las más nuevas primero. */
export async function unionesAutomaticas(supabase: SupabaseClient, tiendaId: string): Promise<UnionAutomatica[]> {
  const guardadas = (await leerDeLaBase<UnionAutomatica[]>(supabase, claveUniones(tiendaId), SIN_VENCER_MS)) ?? [];
  if (!guardadas.length) return [];
  const { data } = await supabase.from("tienda_variantes").select("id, sku_maestro_id, vinculado_por").in("id", guardadas.map((g) => g.varianteId));
  const vivas = new Map((data ?? []).map((v) => [v.id as string, v]));
  return guardadas.filter((g) => {
    const v = vivas.get(g.varianteId);
    return v && v.sku_maestro_id === g.productoId && !v.vinculado_por;
  });
}

/** «Está bien»: la persona comprobó esas uniones y salen de la lista. */
export async function confirmarUnionesAutomaticas(supabase: SupabaseClient, tiendaId: string, varianteIds: string[]): Promise<void> {
  const previas = (await leerDeLaBase<UnionAutomatica[]>(supabase, claveUniones(tiendaId), SIN_VENCER_MS)) ?? [];
  const fuera = new Set(varianteIds);
  await guardarEnLaBase(supabase, claveUniones(tiendaId), previas.filter((p) => !fuera.has(p.varianteId)));
}

/**
 * Al cambiar el SKU o el código de barras de un producto: se escribe enseguida en las variantes activas unidas a él (o a su pack) de las tiendas que tienen
 * el automático encendido. Las demás no se tocan. Nunca lanza.
 */
export async function escribirSkuDeProducto(supabase: SupabaseClient, productoId: string): Promise<void> {
  try {
    const { data: packs } = await supabase.from("sku_maestro_componentes").select("combo_id").eq("componente_id", productoId);
    const ids = [productoId, ...(packs ?? []).map((p) => p.combo_id as string)];
    const { data } = await supabase.from("tienda_variantes").select("tienda_id, shopify_variante_id, tiendas(nombre, actualiza_sku)").in("sku_maestro_id", ids).eq("estado_shopify", "active").eq("en_shopify", true);
    const porTienda = new Map<string, { nombre: string; variantes: Set<number> }>();
    for (const v of data ?? []) {
      const t = (Array.isArray(v.tiendas) ? v.tiendas[0] : v.tiendas) as { nombre: string; actualiza_sku: boolean } | null;
      if (!t?.actualiza_sku) continue;
      const g = porTienda.get(v.tienda_id as string) ?? { nombre: t.nombre, variantes: new Set<number>() };
      g.variantes.add(Number(v.shopify_variante_id));
      porTienda.set(v.tienda_id as string, g);
    }
    for (const [id, g] of porTienda) await sincronizarSkuAutomatico(supabase, { id, nombre: g.nombre }, { soloVariantes: g.variantes });
  } catch {
    // La tarea de cada 30 minutos lo recoge.
  }
}

/**
 * El automático de una tienda que lo tiene encendido: trae sus productos (une los que reconoce), y escribe el SKU y las barras que faltan o están viejos,
 * salvo lo dudoso y lo que alguien deshizo. Con `soloVariantes` (recién unidas a mano) no vuelve a traer la tienda. Nunca lanza.
 */
export async function sincronizarSkuAutomatico(
  supabase: SupabaseClient,
  tienda: TiendaSku,
  opciones: { soloVariantes?: ReadonlySet<number>; limite?: number } = {},
): Promise<{ texto: string }> {
  try {
    const { data: t, error } = await supabase.from("tiendas").select("actualiza_sku").eq("id", tienda.id).maybeSingle();
    if (error || !t?.actualiza_sku) return { texto: "apagado" };
    const app = await appDeTienda(tienda.nombre);
    if (!app) return { texto: "sin claves" };
    let unidas: { total: number; porFoto: number; porIA: number; hechas: UnionAutomatica[] } = { total: 0, porFoto: 0, porIA: 0, hechas: [] };
    if (!opciones.soloVariantes) {
      await traerProductosTienda(supabase, tienda);
      unidas = await unirSinSku(supabase, tienda.id);
    }
    const revision = await revisarSkuDeTienda(supabase, tienda);
    if (!revision.puedeEscribir) return { texto: `la app no tiene el permiso ${PERMISO}` };
    const saltar = await noRepetir(supabase, tienda.id);
    const cambios = revision.cambios.filter((c) => !c.revisar && !saltar.has(`${c.varianteId}|${c.skuDespues}`) && (!opciones.soloVariantes || opciones.soloVariantes.has(c.varianteId)));
    const r = await aplicarCambiosSku(supabase, tienda, cambios, { id: null, nombre: "Sistema (automático)" }, "automatico", opciones.limite);
    if (!opciones.soloVariantes && unidas.total) await aplicarVinculosDeTienda(supabase, tienda.id);
    if (!opciones.soloVariantes) await avisarRevision(supabase, tienda, { revisar: revision.cambios.filter((c) => c.revisar), uniones: unidas.hechas, sinUnir: revision.sinUnir, sinUnirIds: revision.sinUnirIds, errores: r.errores ? r.primerError ?? "Shopify rechazó un cambio" : null });
    return { texto: `${r.hechos} actualizadas${r.errores ? `, ${r.errores} con error (${r.primerError})` : ""}${unidas.total ? `, ${unidas.total} unidas sin SKU (${unidas.porFoto} por foto, ${unidas.porIA} con la IA)` : ""}, ${revision.cambios.filter((c) => c.revisar).length} por revisar` };
  } catch (e) {
    return { texto: e instanceof Error ? e.message : "falló" };
  }
}
