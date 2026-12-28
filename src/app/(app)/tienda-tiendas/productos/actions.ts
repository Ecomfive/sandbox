"use server";

import { sinAccesoATiendas as sinAccesoPorTienda } from "@/lib/tienda/acceso";
import { filaDePaisPermitida } from "@/lib/seguridad/fila-pais";
import { SIN_ACCESO_PAIS } from "@/lib/seguridad/pais-acceso";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { registrarAuditoria } from "@/lib/auditoria";
import { requireModulo, requireModuloEscritura } from "@/lib/auth";
import { esAdministrador } from "@/lib/permisos/acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { aplicarVinculosDeTienda, completarLineas, quitarVinculoDeLineas, traerProductosTienda } from "@/lib/tienda/productos-shopify";
import { accesoDeApp, appDeTienda, olvidarAcceso } from "@/lib/tienda/shopify-app";
import type { CambioSku } from "@/lib/tienda/sku-shopify";
import { aplicarCambiosSku, confirmarUnionesAutomaticas, deshacerCambioSku, FALTA_MIGRACION_SKU, revisarSkuDeTienda, sincronizarSkuAutomatico } from "@/lib/tienda/sku-shopify-datos";

/** Error si alguna de estas tiendas es de un país o de una tienda que la persona no ve (el país, desde el 28 dic 2026). */
async function sinAccesoATiendas(supabase: ReturnType<typeof createServiceClient>, paises: string[] | null, tiendaIds: string[]): Promise<string | null> {
  if (paises !== null) for (const id of new Set(tiendaIds)) if (!(await filaDePaisPermitida(supabase, paises, "tiendas", id))) return SIN_ACCESO_PAIS;
  return sinAccesoPorTienda(supabase, tiendaIds);
}

const uuid = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

/**
 * Une una variante de Shopify con un producto nuestro (o la deja sin unir con `skuId` null). La unión vive en el sistema: en Shopify no se cambia nada.
 * Al unirla deja de estar marcada como «no sale de bodega».
 */
export async function vincularVariante(varianteId: string, skuId: string | null): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura("tienda-productos");
  if (!uuid(varianteId) || (skuId !== null && !uuid(skuId))) return { error: "Datos no válidos." };
  const supabase = createServiceClient();
  if (skuId) {
    const { data } = await supabase.from("skus_maestros").select("id").eq("id", skuId).maybeSingle();
    if (!data) return { error: "Ese producto ya no existe." };
  }
  const { data: antes } = await supabase.from("tienda_variantes").select("tienda_id, sku, sku_maestro_id").eq("id", varianteId).maybeSingle();
  // Solo variantes de las tiendas de la persona (17 nov 2026).
  if (antes) {
    const sinAcceso = await sinAccesoATiendas(supabase, usuario.paisesPermitidos, [antes.tienda_id as string]);
    if (sinAcceso) return { error: sinAcceso };
  }
  const { error } = await supabase
    .from("tienda_variantes")
    // Quitar la unión también se anota con quién: así el sistema no la vuelve a unir sola por el SKU.
    .update({ sku_maestro_id: skuId, no_fisico: false, vinculado_por: usuario.id, vinculado_en: new Date().toISOString() })
    .eq("id", varianteId);
  if (error) return { error: "No se pudo guardar." };
  // Los pedidos de la tienda (12 nov 2026): sus líneas toman el producto unido, o lo pierden si se deshizo la unión.
  if (antes) {
    if (!skuId && antes.sku_maestro_id && antes.sku) await quitarVinculoDeLineas(supabase, antes.tienda_id as string, antes.sku as string, antes.sku_maestro_id as string);
    await aplicarVinculosDeTienda(supabase, antes.tienda_id as string);
    if (skuId) escribirSkuDeLasUnidas([varianteId]);
  }
  revalidatePath("/tienda-tiendas/productos");
  revalidatePath("/tienda-pedidos");
  return {};
}

/**
 * Confirma varias uniones de una vez (el botón «Confirmar las N con SKU o nombre igual»): las guarda todas y después pasa las uniones a los pedidos de
 * cada tienda una sola vez (12 nov 2026: confirmarlas de a una recorría todos los pedidos por cada una). Hasta 500 por vez.
 */
export async function vincularVariantesEnBloque(pares: { varianteId: string; skuId: string }[]): Promise<{ error?: string; hechas?: number }> {
  const usuario = await requireModuloEscritura("tienda-productos");
  if (!Array.isArray(pares) || pares.length > 500 || pares.some((p) => !uuid(p?.varianteId) || !uuid(p?.skuId))) return { error: "Datos no válidos." };
  const supabase = createServiceClient();
  const skuIds = [...new Set(pares.map((p) => p.skuId))];
  const { data: existen } = await supabase.from("skus_maestros").select("id").in("id", skuIds);
  const validos = new Set((existen ?? []).map((x) => x.id as string));
  // Solo variantes de las tiendas de la persona (17 nov 2026).
  const { data: deVariantes } = await supabase.from("tienda_variantes").select("tienda_id").in("id", [...new Set(pares.map((p) => p.varianteId))]);
  const sinAcceso = await sinAccesoATiendas(supabase, usuario.paisesPermitidos, (deVariantes ?? []).map((v) => v.tienda_id as string));
  if (sinAcceso) return { error: sinAcceso };
  const ahora = new Date().toISOString();
  let hechas = 0;
  const tiendas = new Set<string>();
  for (const p of pares) {
    if (!validos.has(p.skuId)) continue;
    const { data, error } = await supabase
      .from("tienda_variantes")
      .update({ sku_maestro_id: p.skuId, no_fisico: false, vinculado_por: usuario.id, vinculado_en: ahora })
      .eq("id", p.varianteId)
      .select("tienda_id");
    if (error) return { error: `Se guardaron ${hechas}; la siguiente falló.` };
    if (data?.[0]) tiendas.add(data[0].tienda_id as string);
    hechas++;
  }
  for (const t of tiendas) await aplicarVinculosDeTienda(supabase, t);
  escribirSkuDeLasUnidas(pares.map((p) => p.varianteId));
  revalidatePath("/tienda-tiendas/productos");
  revalidatePath("/tienda-pedidos");
  return { hechas };
}

/**
 * Trae de Shopify los productos y variantes de una tienda conectada (12 nov 2026; solo lectura) y pasa las uniones que ya hay a sus pedidos. Basta poder
 * modificar Productos de Shopify. La unión con nuestros productos no se toca.
 */
export async function traerProductosShopify(tiendaId: string): Promise<{ error?: string; resumen?: string }> {
  const usuario = await requireModuloEscritura("tienda-productos");
  if (!uuid(tiendaId)) return { error: "Tienda no válida." };
  const supabase = createServiceClient();
  const { data: t } = await supabase.from("tiendas").select("id, nombre, estado").eq("id", tiendaId).maybeSingle();
  if (!t) return { error: "La tienda ya no existe." };
  if (t.estado !== "conectada") return { error: `${t.nombre} todavía no está conectada a Shopify.` };
  const sinAcceso = await sinAccesoATiendas(supabase, usuario.paisesPermitidos, [t.id as string]);
  if (sinAcceso) return { error: sinAcceso };
  try {
    const r = await traerProductosTienda(supabase, { id: t.id as string, nombre: t.nombre as string });
    const lineas = (await aplicarVinculosDeTienda(supabase, t.id as string)) + (await completarLineas(supabase, null));
    revalidatePath("/tienda-tiendas/productos");
    revalidatePath("/tienda-pedidos");
    return {
      resumen: `${t.nombre}: ${r.productos} productos con ${r.variantes} variantes (${r.nuevas} nuevas${r.yaNoEstan ? `, ${r.yaNoEstan} ya no están en Shopify` : ""})${r.unidas ? ` · ${r.unidas} unidas solas por su SKU` : ""}${lineas ? ` · ${lineas} líneas de pedidos con su producto` : ""}.`,
    };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "No se pudieron traer los productos." };
  }
}

/** Marca (o desmarca) una variante como algo que no sale de bodega (garantía extendida, envío prioritario…): no se vincula ni cuenta como vendido. */
export async function marcarNoFisico(varianteId: string, noFisico: boolean): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura("tienda-productos");
  if (!uuid(varianteId)) return { error: "Datos no válidos." };
  const supabase = createServiceClient();
  const { data: v } = await supabase.from("tienda_variantes").select("tienda_id").eq("id", varianteId).maybeSingle();
  if (v) {
    const sinAcceso = await sinAccesoATiendas(supabase, usuario.paisesPermitidos, [v.tienda_id as string]);
    if (sinAcceso) return { error: sinAcceso };
  }
  const { error } = await supabase
    .from("tienda_variantes")
    .update({ no_fisico: noFisico, sku_maestro_id: null, vinculado_por: noFisico ? usuario.id : null, vinculado_en: noFisico ? new Date().toISOString() : null })
    .eq("id", varianteId);
  if (error) return { error: "No se pudo guardar." };
  revalidatePath("/tienda-tiendas/productos");
  return {};
}

/** Después de responder: en las tiendas con SKU automáticos, las variantes recién unidas reciben su SKU y código de barras en Shopify. */
function escribirSkuDeLasUnidas(varianteIds: string[]): void {
  after(async () => {
    const supabase = createServiceClient();
    const { data } = await supabase.from("tienda_variantes").select("tienda_id, shopify_variante_id, tiendas(nombre)").in("id", varianteIds);
    const porTienda = new Map<string, { nombre: string; variantes: Set<number> }>();
    for (const v of data ?? []) {
      const t = (Array.isArray(v.tiendas) ? v.tiendas[0] : v.tiendas) as { nombre: string } | null;
      if (!t) continue;
      const g = porTienda.get(v.tienda_id as string) ?? { nombre: t.nombre, variantes: new Set<number>() };
      g.variantes.add(Number(v.shopify_variante_id));
      porTienda.set(v.tienda_id as string, g);
    }
    for (const [id, g] of porTienda) await sincronizarSkuAutomatico(supabase, { id, nombre: g.nombre }, { soloVariantes: g.variantes });
  });
}

/** La tienda conectada, si es de las de la persona. */
async function tiendaConectada(usuario: { paisesPermitidos: string[] | null }, tiendaId: string): Promise<{ error: string } | { supabase: ReturnType<typeof createServiceClient>; tienda: { id: string; nombre: string } }> {
  if (!uuid(tiendaId)) return { error: "Tienda no válida." };
  const supabase = createServiceClient();
  const { data: t } = await supabase.from("tiendas").select("id, nombre, estado").eq("id", tiendaId).maybeSingle();
  if (!t) return { error: "La tienda ya no existe." };
  if (t.estado !== "conectada") return { error: `${t.nombre} todavía no está conectada a Shopify.` };
  const sinAcceso = await sinAccesoATiendas(supabase, usuario.paisesPermitidos, [t.id as string]);
  if (sinAcceso) return { error: sinAcceso };
  return { supabase, tienda: { id: t.id as string, nombre: t.nombre as string } };
}

/** Escribir en Shopify el SKU y las barras es de un administrador que además modifica Productos de Shopify. */
async function administrador() {
  const usuario = await requireModuloEscritura("tienda-productos");
  return esAdministrador(usuario) ? usuario : null;
}
const SOLO_ADMIN = "Solo un administrador cambia el SKU en Shopify.";
const mensaje = (e: unknown) => (e instanceof Error ? e.message : "No se pudo.");

/** Qué SKU y códigos de barras le faltan hoy a la tienda. Solo lee. */
export async function revisarSkuShopify(tiendaId: string): Promise<{ error?: string; cambios?: CambioSku[]; activas?: number; sinUnir?: number; puedeEscribir?: boolean }> {
  const usuario = await requireModulo("tienda-productos");
  const c = await tiendaConectada(usuario, tiendaId);
  if ("error" in c) return { error: c.error };
  try {
    return await revisarSkuDeTienda(c.supabase, c.tienda);
  } catch (e) {
    return { error: mensaje(e) };
  }
}

/** Escribe en Shopify los cambios marcados (se vuelven a calcular en el servidor: del navegador solo viaja qué variantes). */
export async function aplicarSkuShopify(tiendaId: string, varianteIds: number[]): Promise<{ error?: string; resumen?: string }> {
  const usuario = await administrador();
  if (!usuario) return { error: SOLO_ADMIN };
  if (!Array.isArray(varianteIds) || !varianteIds.length || varianteIds.length > 1000 || varianteIds.some((n) => !Number.isSafeInteger(n))) return { error: "Marca al menos una variante." };
  const c = await tiendaConectada(usuario, tiendaId);
  if ("error" in c) return { error: c.error };
  try {
    const revision = await revisarSkuDeTienda(c.supabase, c.tienda);
    const elegidas = new Set(varianteIds);
    const r = await aplicarCambiosSku(c.supabase, c.tienda, revision.cambios.filter((x) => elegidas.has(x.varianteId)), { id: usuario.id, nombre: usuario.nombre ?? usuario.email ?? "Administrador" }, "manual");
    await registrarAuditoria({ accion: "actualizar_sku_shopify", entidad: "tiendas", entidadId: c.tienda.id, detalle: `${c.tienda.nombre}: ${r.hechos} variantes${r.errores ? `, ${r.errores} con error` : ""}` });
    revalidatePath("/tienda-tiendas/productos");
    if (!r.hechos && r.errores) return { error: r.primerError ?? "Shopify no aceptó el cambio." };
    return { resumen: `${r.hechos} variantes actualizadas en Shopify${r.errores ? `; ${r.errores} fallaron (${r.primerError})` : ""}.` };
  } catch (e) {
    return { error: mensaje(e) };
  }
}

export async function deshacerSkuShopify(tiendaId: string, cambioId: string): Promise<{ error?: string; resumen?: string }> {
  const usuario = await administrador();
  if (!usuario) return { error: SOLO_ADMIN };
  if (!uuid(cambioId)) return { error: "Datos no válidos." };
  const c = await tiendaConectada(usuario, tiendaId);
  if ("error" in c) return { error: c.error };
  try {
    const r = await deshacerCambioSku(c.supabase, c.tienda, cambioId, { id: usuario.id, nombre: usuario.nombre ?? usuario.email ?? "Administrador" });
    if (!r.error) await registrarAuditoria({ accion: "deshacer_sku_shopify", entidad: "tiendas", entidadId: c.tienda.id, detalle: r.resumen });
    revalidatePath("/tienda-tiendas/productos");
    return r;
  } catch (e) {
    return { error: mensaje(e) };
  }
}

/** Enciende o apaga el automático de una tienda. Para encenderlo, Shopify tiene que haberle dado a la app el permiso de productos. */
export async function cambiarSkuAutomatico(tiendaId: string, encender: boolean): Promise<{ error?: string; resumen?: string }> {
  const usuario = await administrador();
  if (!usuario) return { error: SOLO_ADMIN };
  const c = await tiendaConectada(usuario, tiendaId);
  if ("error" in c) return { error: c.error };
  if (encender) {
    const app = await appDeTienda(c.tienda.nombre);
    if (!app) return { error: `Faltan las claves de ${c.tienda.nombre} en Vercel.` };
    olvidarAcceso(app);
    try {
      const { scope } = await accesoDeApp(app);
      if (!scope.split(",").map((x) => x.trim()).includes("write_products")) {
        return { error: `La app de ${c.tienda.nombre} todavía no tiene el permiso write_products: agrégalo en una versión nueva (Dev Dashboard) y apruébalo en la tienda.` };
      }
    } catch (e) {
      return { error: mensaje(e) };
    }
  }
  const { error } = await c.supabase.from("tiendas").update({ actualiza_sku: encender }).eq("id", c.tienda.id);
  if (error) return { error: /actualiza_sku/.test(error.message) ? FALTA_MIGRACION_SKU : "No se pudo guardar." };
  await registrarAuditoria({ accion: encender ? "encender_sku_automatico" : "apagar_sku_automatico", entidad: "tiendas", entidadId: c.tienda.id, detalle: c.tienda.nombre });
  revalidatePath("/tienda-tiendas/productos");
  return { resumen: encender ? "Encendido: cada 30 minutos se ponen al día los productos activos." : "Apagado." };
}

/** «Está bien» en las uniones que hizo el sistema solo: la persona las comprobó y salen de la lista. */
export async function confirmarUniones(tiendaId: string, varianteIds: string[]): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura("tienda-productos");
  if (!uuid(tiendaId) || !Array.isArray(varianteIds) || varianteIds.length > 200 || !varianteIds.every(uuid)) return { error: "Datos no válidos." };
  const supabase = createServiceClient();
  const sinAcceso = await sinAccesoATiendas(supabase, usuario.paisesPermitidos, [tiendaId]);
  if (sinAcceso) return { error: sinAcceso };
  await confirmarUnionesAutomaticas(supabase, tiendaId, varianteIds);
  revalidatePath("/tienda-tiendas/productos");
  return {};
}
