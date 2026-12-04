/**
 * Guarda lo leído de Droplatam (migración 1004; 4 dic 2026, pedido de Hernán). Lo llama «Actualizar datos» con los archivos que subieron los lectores de Dropi corridos en
 * la pestaña de Droplatam (`droplatam_mx`, `droplatam_ventas_mx`). Solo escribe en el sistema: Droplatam no se toca. Los pedidos, la cartera y los retiros van por los
 * mismos cargadores de Dropi con la plataforma «Droplatam» (`ingerirPedidos`, `ingerirCartera`, `ingerirRetiros`).
 * - `guardarProductosDroplatam`: una fila por producto en `droplatam_publicaciones`; lo que ya no aparece queda con `en_droplatam = false` (no se borra). **No vincula**
 *   el producto de Producto: deja la sugerencia (una publicación ya vinculada del país con el mismo nombre, o `sugerirSku` por nombre y foto).
 * - `guardarVentasDroplatam`: las ventas por producto y día en `plataforma_ventas_diarias` (plataforma «droplatam»), los dropshippers en `droplatam_vendedores` y, en cada
 *   producto, lo vendido en 30 días por cada dropshipper (para «Verificar con dropshipper»).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { MovimientosDropi, ResumenDropi } from "@/lib/dropi-actualizar/ingerir-ventas";
import { nombreComparable } from "@/lib/dunamixfy/lectura";
import { prepararContexto, sugerirSku, type Sugerencia } from "@/lib/publicaciones/vincular";
import { traerTodasLasFilas } from "@/lib/supabase/paginar";
import { huellaFoto } from "@/lib/wms/huella-foto";
import { PAIS_DE_DROPLATAM, productosDeLectura, ventasDroplatam, type LecturaProductosDroplatam, type ProductoDroplatam } from "./lectura";

function revisar<T>(r: { data: T; error: { message: string } | null }, que: string): T {
  if (r.error) throw new Error(`${que}: ${r.error.message}`);
  return r.data;
}

/** Las fotos de Dropi México están en su CDN de CloudFront; el servidor solo baja de ahí (la dirección viene de una página de internet). */
const FOTO_PERMITIDA = /^https:\/\/[a-z0-9]+\.cloudfront\.net\/mexico\/products\//;

async function huellaDeFoto(url: string | null): Promise<string | null> {
  if (!url || !FOTO_PERMITIDA.test(url)) return null;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15_000), redirect: "error" });
    if (!r.ok) return null;
    const bytes = new Uint8Array(await r.arrayBuffer());
    return bytes.length && bytes.length < 15_000_000 ? await huellaFoto(bytes) : null;
  } catch {
    return null;
  }
}

export async function paisDroplatam(supabase: SupabaseClient) {
  const pais = revisar(await supabase.from("paises").select("id, nombre").eq("codigo", PAIS_DE_DROPLATAM).maybeSingle(), "País");
  if (!pais) throw new Error("Falta México en Configuración › Países.");
  return pais as { id: string; nombre: string };
}

export interface ResumenProductosDroplatam {
  productos: number;
  activos: number;
  nuevos: number;
  yaNoEstan: number;
  vinculados: number;
  sugeridos: number;
  privatizados: number;
}

export async function guardarProductosDroplatam(supabase: SupabaseClient, l: LecturaProductosDroplatam): Promise<ResumenProductosDroplatam> {
  const pais = await paisDroplatam(supabase);
  const vistos = productosDeLectura(l?.productos ?? []);
  // Una lectura vacía (sesión vencida, otra cuenta) no marca todo como «ya no está en Droplatam».
  if (!vistos.length) throw new Error("La lectura de Droplatam no trajo ningún producto: no se tocó nada.");

  const antes = await traerTodasLasFilas<{ id: string; dropi_id: string; sku_maestro_id: string | null; foto_url: string | null; foto_huella: string | null; en_droplatam: boolean }>((d, h) =>
    supabase.from("droplatam_publicaciones").select("id, dropi_id, sku_maestro_id, foto_url, foto_huella, en_droplatam").eq("pais_id", pais.id).order("id").range(d, h),
  );
  const porId = new Map(antes.map((a) => [a.dropi_id, a]));

  // Las huellas de las fotos nuevas o cambiadas, hasta 90 s (las que no alcancen, en la próxima lectura).
  const limite = Date.now() + 90_000;
  const huellas = new Map<string, string | null>();
  for (const v of vistos) {
    const a = porId.get(v.dropiId);
    if (a && a.foto_url === v.fotoUrl && a.foto_huella) huellas.set(v.dropiId, a.foto_huella);
    else huellas.set(v.dropiId, Date.now() < limite ? await huellaDeFoto(v.fotoUrl) : null);
  }

  // Sugerencias para los que no están vinculados: primero el mismo nombre en una publicación ya vinculada de Dropi México; si no, nombre y foto contra Producto.
  const sinVincular = vistos.filter((v) => !porId.get(v.dropiId)?.sku_maestro_id);
  const sugerencias = new Map<string, Sugerencia>();
  if (sinVincular.length) {
    const nombresVinculados = new Map<string, Set<string>>();
    const filas = await traerTodasLasFilas<{ nombre: string; sku_maestro_id: string | null }>((d, h) =>
      supabase.from("dropi_publicaciones").select("nombre, sku_maestro_id").eq("pais_id", pais.id).not("sku_maestro_id", "is", null).order("id").range(d, h),
    ).catch(() => []);
    for (const p of filas) {
      const k = nombreComparable(p.nombre);
      if (k && p.sku_maestro_id) nombresVinculados.set(k, (nombresVinculados.get(k) ?? new Set()).add(p.sku_maestro_id));
    }
    const skus = await traerTodasLasFilas<{ id: string; codigo: string; nombre: string; tipo: string; foto_huella: string | null }>((d, h) =>
      supabase.from("skus_maestros").select("id, codigo, nombre, tipo, foto_huella").is("padre_id", null).order("id").range(d, h),
    );
    const comps = await traerTodasLasFilas<{ combo_id: string; componente_id: string; cantidad: number }>((d, h) =>
      supabase.from("sku_maestro_componentes").select("combo_id, componente_id, cantidad").order("combo_id").order("componente_id").range(d, h),
    );
    const ctx = prepararContexto(
      skus.map((s) => ({ id: s.id, codigo: s.codigo, nombre: s.nombre, tipo: s.tipo, huella: s.foto_huella })),
      comps.map((c) => ({ comboId: c.combo_id, componenteId: c.componente_id, cantidad: c.cantidad })),
    );
    for (const v of sinVincular) {
      const mismos = [...(nombresVinculados.get(nombreComparable(v.nombre)) ?? [])];
      sugerencias.set(
        v.dropiId,
        mismos.length === 1 ? { tipo: "seguro", skuId: mismos[0], metodo: "nombre", parecido: 1, alternativas: [], pack: null } : sugerirSku({ nombre: v.nombre, huella: huellas.get(v.dropiId) ?? null, textosDropi: [] }, ctx),
      );
    }
  }

  const ahora = new Date().toISOString();
  const fila = (v: ProductoDroplatam) => {
    const s = sugerencias.get(v.dropiId);
    return {
      pais_id: pais.id,
      dropi_id: v.dropiId,
      nombre: v.nombre,
      tipo: v.tipo,
      categoria: v.categoria,
      precio: v.precio,
      precio_sugerido: v.precioSugerido,
      stock: v.stock,
      stock_privado: v.stockPrivado,
      bodegas: v.bodegas,
      privatizaciones: v.privatizaciones,
      privado: v.privado,
      archivado: v.archivado,
      foto_url: v.fotoUrl,
      foto_huella: huellas.get(v.dropiId) ?? null,
      creado_en_dropi: v.creado,
      en_droplatam: true,
      sugerido_sku_id: s?.skuId ?? null,
      sugerencia: s ? s.tipo : null,
      ultima_vez: ahora,
      actualizado_en: ahora,
    };
  };
  const filas = vistos.map(fila);
  for (let i = 0; i < filas.length; i += 200)
    revisar(await supabase.from("droplatam_publicaciones").upsert(filas.slice(i, i + 200), { onConflict: "pais_id,dropi_id" }), "Guardar los productos de Droplatam");

  const vistosIds = new Set(vistos.map((v) => v.dropiId));
  const yaNoEstan = antes.filter((a) => a.en_droplatam && !vistosIds.has(a.dropi_id));
  if (yaNoEstan.length)
    revisar(
      await supabase
        .from("droplatam_publicaciones")
        .update({ en_droplatam: false, actualizado_en: ahora })
        .in(
          "id",
          yaNoEstan.map((a) => a.id),
        ),
      "Marcar los que ya no están en Droplatam",
    );

  return {
    productos: vistos.length,
    activos: vistos.filter((v) => !v.archivado).length,
    nuevos: vistos.filter((v) => !porId.has(v.dropiId)).length,
    yaNoEstan: yaNoEstan.length,
    vinculados: vistos.length - sinVincular.length,
    sugeridos: [...sugerencias.values()].filter((s) => s.skuId).length,
    privatizados: vistos.filter((v) => v.privatizaciones.length).length,
  };
}

export interface ResumenVentasDroplatam {
  corte: string;
  productos: number;
  filas: number;
  vendedores: number;
  movimientos: number;
  ajenos: number;
}

/**
 * Las ventas de Droplatam (el historial de existencias completo de cada producto): reemplazan las de Droplatam del país. Solo cuentan los productos de la cuenta (los que
 * leyó «Droplatam: productos»): Dropi a veces mezcla productos de otra cuenta en la lista. Una lectura sin productos nuestros no borra nada.
 */
export async function guardarVentasDroplatam(supabase: SupabaseClient, M: MovimientosDropi, R: ResumenDropi, log: (t: string) => void = () => {}): Promise<ResumenVentasDroplatam> {
  const pais = await paisDroplatam(supabase);
  if (!M || typeof M !== "object" || !M.movimientos || !R || !Array.isArray(R.productos)) throw new Error("La lectura de ventas de Droplatam vino incompleta: no se tocó nada.");
  const pubs = await traerTodasLasFilas<{ id: string; dropi_id: string }>((d, h) => supabase.from("droplatam_publicaciones").select("id, dropi_id").eq("pais_id", pais.id).order("id").range(d, h));
  if (!pubs.length) throw new Error("Primero hay que leer los productos de Droplatam: no se tocó nada.");
  const nuestros = new Set(pubs.map((p) => p.dropi_id));
  const v = ventasDroplatam(M, R, pais.id);
  const filas = v.diarias.filter((d) => nuestros.has(d.producto_id));
  const ajenos = new Set(v.diarias.filter((d) => !nuestros.has(d.producto_id)).map((d) => d.producto_id)).size;
  if (ajenos) log(`${ajenos} productos de otra cuenta venían en la lectura de ventas: no se cuentan.`);

  const ahora = new Date().toISOString();
  revisar(await supabase.from("plataforma_ventas_diarias").delete().eq("pais_id", pais.id).eq("plataforma", "droplatam"), "Borrar las ventas de Droplatam");
  const aGuardar = filas.map((f) => ({ pais_id: pais.id, plataforma: "droplatam", producto_id: f.producto_id, dia: f.dia, salidas: f.salidas, devueltas: f.devueltas, actualizado_en: ahora }));
  for (let i = 0; i < aGuardar.length; i += 500) revisar(await supabase.from("plataforma_ventas_diarias").insert(aGuardar.slice(i, i + 500)), "Guardar las ventas de Droplatam");

  // Los dropshippers: una foto de hoy, se reemplaza entera.
  revisar(await supabase.from("droplatam_vendedores").delete().eq("pais_id", pais.id), "Borrar los dropshippers de Droplatam");
  const vendedores = v.dropshippers.map((d) => ({ ...d, pais_id: pais.id, actualizado_en: ahora }));
  for (let i = 0; i < vendedores.length; i += 200) revisar(await supabase.from("droplatam_vendedores").insert(vendedores.slice(i, i + 200)), "Guardar los dropshippers de Droplatam");

  // En cada producto, lo vendido en 30 días por cada dropshipper (vacío si no vendió nadie).
  for (const p of pubs)
    revisar(
      await supabase
        .from("droplatam_publicaciones")
        .update({ ventas_dropshippers: v.porProducto.get(p.dropi_id) ?? [], ventas_en: ahora })
        .eq("id", p.id),
      "Guardar las ventas por dropshipper",
    );

  return { corte: v.corteFecha, productos: new Set(filas.map((f) => f.producto_id)).size, filas: filas.length, vendedores: vendedores.length, movimientos: v.movimientos, ajenos };
}
