"use server";

import { SIN_ACCESO_PAIS } from "@/lib/seguridad/pais-acceso";
import { paisParaSeleccion } from "@/lib/testing/origen-seleccion-datos";
import { revalidatePath } from "next/cache";
import { requireModulo, requireModuloEscritura } from "@/lib/auth";
import { registrarAuditoria, registrarAuditoriaLote } from "@/lib/auditoria";
import { aDolares, monedaDePais, tasasUsd } from "@/lib/moneda/tipo-cambio";
import { motivoYaVisto } from "@/lib/scraping/cruces";
import { yaTuvimos } from "@/lib/scraping/ya-tuvimos";
import type { CruceGuardado } from "@/lib/testing/cruce";
import { cargarIndicesCruce, cargarIndiceSeleccion } from "@/lib/testing/cruce-datos";
import { sincronizarReferentes } from "@/lib/scraping/sincronizar-referentes";
import { createServiceClient } from "@/lib/supabase/server";

const RUTA = "/scraping-proveedores";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** El enlace de un proveedor en Dropi: `https://app.dropi.<país>/dashboard/provider/<id>/<nombre>`. */
function leerEnlace(url: string): { pais: string; dropiId: number; url: string } | null {
  try {
    const u = new URL(url.trim());
    const pais = /^app\.dropi\.([a-z]{2})$/.exec(u.hostname)?.[1];
    const id = /^\/dashboard\/provider\/(\d+)(\/|$)/.exec(u.pathname)?.[1];
    if (u.protocol !== "https:" || !pais || !id) return null;
    return { pais, dropiId: Number(id), url: `${u.origin}${u.pathname}` };
  } catch {
    return null;
  }
}

function cifras(formData: FormData): { ordenes: number; productos: number; dropshippers: number } | { error: string } {
  const valores = ["ordenes", "productos", "dropshippers"].map((k) => String(formData.get(k) ?? "").replace(/[\s.,]/g, ""));
  if (valores.some((v) => !/^\d{1,9}$/.test(v))) return { error: "Escribe órdenes, productos y dropshippers como números enteros." };
  const [ordenes, productos, dropshippers] = valores.map(Number);
  return { ordenes, productos, dropshippers };
}

/** «Agregar proveedor»: lo guarda con sus cifras de hoy y trae sus productos de la última lectura del catálogo de su país (29 dic 2026). */
export async function agregarProveedor(formData: FormData): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura("scraping-proveedores");
  const nombre = String(formData.get("nombre") ?? "").trim().slice(0, 200);
  const enlace = leerEnlace(String(formData.get("url") ?? ""));
  if (!nombre) return { error: "Escribe el nombre del proveedor." };
  if (!enlace) return { error: "Pega el enlace del proveedor en Dropi (https://app.dropi.mx/dashboard/provider/…)." };
  const c = cifras(formData);
  if ("error" in c) return c;

  const supabase = createServiceClient();
  const { data: existe } = await supabase.from("scraping_proveedores").select("id").eq("pais", enlace.pais).eq("dropi_id", enlace.dropiId).maybeSingle();
  if (existe) return { error: "Ese proveedor ya está en la lista." };
  const { data: prov, error } = await supabase
    .from("scraping_proveedores")
    .insert({ nombre, pais: enlace.pais, dropi_url: enlace.url, dropi_id: enlace.dropiId, creado_por: usuario.id })
    .select("id")
    .single();
  if (error || !prov) return { error: error?.message ?? "No se pudo guardar el proveedor." };
  await supabase.from("scraping_proveedor_registros").insert({ proveedor_id: prov.id, ...c, creado_por: usuario.id });
  await sincronizarReferentes(supabase, enlace.pais, prov.id);
  await registrarAuditoria({ accion: "agregar_proveedor_scraping", entidad: "scraping_proveedores", entidadId: prov.id, detalle: nombre });
  revalidatePath(RUTA);
  return {};
}

/** «Actualizar datos del proveedor»: las cifras de hoy, para comparar con las anteriores. */
export async function registrarDatosProveedor(formData: FormData): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura("scraping-proveedores");
  const id = String(formData.get("proveedor_id") ?? "");
  if (!UUID.test(id)) return { error: "Proveedor no válido." };
  const c = cifras(formData);
  if ("error" in c) return c;
  const supabase = createServiceClient();
  const { error } = await supabase.from("scraping_proveedor_registros").insert({ proveedor_id: id, ...c, creado_por: usuario.id });
  if (error) return { error: error.message };
  revalidatePath(RUTA);
  return {};
}

/**
 * «Ya lo tenemos» (migración 0156, pedido de Hernán, 26 oct 2026): saca un producto de la lista de recomendados porque ya lo
 * tenemos (o se parece demasiado a algo nuestro), con el motivo; `marcar = false` lo devuelve a la lista.
 */
export async function marcarYaLoTenemos(id: string, marcar: boolean, motivo: string | null): Promise<{ error?: string }> {
  const usuario = await requireModuloEscritura("scraping-proveedores");
  if (!UUID.test(id)) return { error: "Producto no válido." };
  const supabase = createServiceClient();
  const { data: p } = await supabase.from("scraping_productos").select("id, nombre").eq("id", id).maybeSingle();
  if (!p) return { error: "El producto ya no está." };
  const texto = typeof motivo === "string" ? motivo.trim().slice(0, 300) : "";
  const { error } = await supabase
    .from("scraping_productos")
    .update(marcar ? { descartado_en: new Date().toISOString(), descartado_por: usuario.nombre || usuario.email, descartado_motivo: texto || null } : { descartado_en: null, descartado_por: null, descartado_motivo: null })
    .eq("id", id);
  if (error) return { error: /descartado/.test(error.message) ? "Falta correr en Supabase la migración 0156." : "No se pudo guardar." };
  await registrarAuditoria({
    accion: marcar ? "scraping_ya_lo_tenemos" : "scraping_volver_a_lista",
    entidad: "scraping_productos",
    entidadId: id,
    detalle: `${p.nombre}${marcar && texto ? ` · ${texto}` : ""}`,
  });
  // Sin `revalidatePath`: la pantalla cambia esa fila sola, sin volver a cargar los miles de productos.
  return {};
}

export interface EventoProducto {
  fecha: string;
  evento: string;
  precio: number | null;
  stock: number | null;
  precioAntes: number | null;
  stockAntes: number | null;
  detalle: string | null;
}

/** Todo el historial de un producto (lo pide su ficha al abrirse), del más nuevo al más viejo. */
export async function obtenerHistorialProducto(productoId: string): Promise<{ eventos?: EventoProducto[]; error?: string }> {
  await requireModulo("scraping-proveedores");
  if (!UUID.test(productoId)) return { error: "Producto no válido." };
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("scraping_producto_historial")
    .select("fecha, evento, precio, stock, precio_antes, stock_antes, detalle")
    .eq("producto_id", productoId)
    .order("fecha", { ascending: false })
    .limit(300);
  if (error) return { error: error.message };
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    eventos: (data ?? []).map((e) => ({
      fecha: e.fecha,
      evento: e.evento,
      precio: n(e.precio),
      stock: e.stock,
      precioAntes: n(e.precio_antes),
      stockAntes: e.stock_antes,
      detalle: e.detalle,
    })),
  };
}

/**
 * «Enviar a Selección»: crea una fila de Selección de productos por cada producto (fuente Scraping de proveedores, su
 * correlativo SP-0001, en el panel único de Selección y con sus precios pasados a dólares). Llega **Seleccionado**. Lo que ya se
 * testeó o se trajo no entra, salvo que la persona diga que es otro producto (`esOtro`): entra con esa decisión guardada. Un producto ya
 * enviado no se vuelve a crear. Hasta 100. Devuelve el número (SEL-) de cada uno.
 */
export async function enviarASeleccion(ids: string[], esOtro = false): Promise<{ error?: string; numeros?: Record<string, number> }> {
  const usuario = await requireModuloEscritura("scraping-proveedores");
  if (!usuario.modulos.includes("seleccion-productos") || usuario.modulosSoloLectura.includes("seleccion-productos"))
    return { error: "Tu rol no puede agregar a Selección de productos." };
  if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !ids.every((i) => typeof i === "string" && UUID.test(i))) return { error: "Selección no válida." };

  const supabase = createServiceClient();
  const { data: prods, error } = await supabase
    .from("scraping_productos")
    .select("id, dropi_producto_id, nombre, foto_url, foto_huella, precio, precio_sugerido, categoria, scraping_proveedores(nombre, pais, dropi_url)")
    .in("id", ids);
  if (error) return { error: "No se pudieron leer los productos. ¿Ya se corrió la migración 0107?" };
  const { data: ya, error: errorYa } = await supabase.from("wms_seleccion_productos").select("scraping_producto_id, numero").in("scraping_producto_id", ids);
  if (errorYa) return { error: "Falta correr las migraciones 0104 y 0107 (Selección de productos)." };
  const numeros: Record<string, number> = Object.fromEntries((ya ?? []).map((y) => [y.scraping_producto_id as string, y.numero as number]));
  const nuevos = (prods ?? []).filter((p) => numeros[p.id] === undefined);
  if (!nuevos.length) return { numeros };

  const [{ porUsd }, indices, enCurso, { data: paises }] = await Promise.all([tasasUsd(supabase), cargarIndicesCruce(supabase), cargarIndiceSeleccion(supabase), supabase.from("paises").select("id, codigo")]);
  const paisId = new Map((paises ?? []).map((p) => [String(p.codigo).toLowerCase(), p.id]));
  const filas = [];
  let frenado: string | null = null;
  for (const p of nuevos) {
    const prov = (Array.isArray(p.scraping_proveedores) ? p.scraping_proveedores[0] : p.scraping_proveedores) as { nombre: string; pais: string; dropi_url: string } | null;
    if (!prov) continue;
    const visto = yaTuvimos(p.nombre, p.foto_huella, indices.base) ?? yaTuvimos(p.nombre, null, indices.registrados);
    if (visto && esOtro !== true) {
      frenado = motivoYaVisto(visto);
      continue;
    }
    const otraFuente = esOtro === true ? null : yaTuvimos(p.nombre, null, enCurso.indice);
    if (otraFuente) {
      frenado = `Ya está en Selección (${otraFuente.detalle}): «${otraFuente.nombre}».`;
      continue;
    }
    const cruce: CruceGuardado | null = visto ? { otro: { nombres: [visto.nombre], por: usuario.nombre || usuario.email, por_id: usuario.id, en: new Date().toISOString() } } : null;
    // Un proveedor de un país que no está en Configuración (Ecuador) entra igual: se guarda en el panel de Panamá.
    const paisSeleccion = await paisParaSeleccion(supabase, usuario.paisesPermitidos, paisId.get(prov.pais.toLowerCase()) ?? null);
    if (!paisSeleccion) return { error: SIN_ACCESO_PAIS };
    const { data: codigo, error: errorCodigo } = await supabase.rpc("wms_siguiente_codigo_fuente", { p_fuente: "scraping_proveedores" });
    if (errorCodigo || !codigo) return { error: "No se pudo dar el código SP. ¿Ya se corrió la migración 0104?" };
    const moneda = monedaDePais(prov.pais);
    filas.push({
      // Todo cae en el mismo panel (Panamá); el país del proveedor queda en su producto de Scraping.
      pais_id: paisSeleccion,
      nombre: p.nombre,
      estado: "seleccionado",
      fuente: "scraping_proveedores",
      codigo_fuente: codigo as string,
      foto_url: p.foto_url,
      url_pagina: prov.dropi_url,
      costo_proveedor: aDolares(p.precio === null ? null : Number(p.precio), moneda, porUsd),
      precio_venta: aDolares(p.precio_sugerido === null ? null : Number(p.precio_sugerido), moneda, porUsd),
      precio_original: p.precio,
      moneda_original: moneda,
      categoria: p.categoria?.split(", ")[0]?.slice(0, 80) ?? null,
      notas: `Proveedor ${prov.nombre} · ID Dropi ${p.dropi_producto_id}`,
      scraping_producto_id: p.id,
      creado_por: usuario.id,
      cruce,
    });
  }
  if (!filas.length) return { error: `${frenado ?? "No se pudo leer el producto."} Si es otro producto, compáralo en «¿Lo tenemos?».` };
  const { data: creadas, error: errorCrear } = await supabase.from("wms_seleccion_productos").insert(filas).select("id, numero, codigo_fuente, nombre, scraping_producto_id, cruce");
  if (errorCrear) return { error: "No se pudieron crear las filas en Selección." };
  await registrarAuditoriaLote(
    (creadas ?? []).map((c) => ({
      accion: "crear_seleccion",
      entidad: "wms_seleccion_productos",
      entidadId: c.id,
      detalle: `${c.codigo_fuente} · ${c.nombre} (desde Scraping de proveedores)${(c.cruce as CruceGuardado | null)?.otro ? `: es otro producto, no «${(c.cruce as CruceGuardado).otro!.nombres[0]}»` : ""}`,
    })),
  );
  // Sin `revalidatePath`: la pantalla cambia esa fila sola y Selección siempre se lee de nuevo al abrirla.
  for (const c of creadas ?? []) numeros[c.scraping_producto_id as string] = c.numero as number;
  return { numeros };
}
