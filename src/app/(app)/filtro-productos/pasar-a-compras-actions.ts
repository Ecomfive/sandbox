"use server";

import { revalidatePath } from "next/cache";
import { registrarAuditoria } from "@/lib/auditoria";
import { compraLlevaProducto, compraSinTitulo, estadoFiltroSegunEtapa, nombreDeFiltro, revisarFilasParaPasar, sugeridoDesdeFiltro, type FilaParaPasar, type FilaRevisada } from "@/lib/compras/desde-filtro";
import { MAX_COMPRAS_LOTE } from "@/lib/compras/lote";
import { descontinuadoEn } from "@/lib/producto/descontinuado-pais";
import { exigirAcceso } from "@/lib/seguridad/exigir-acceso";
import { idsPaisesPermitidos } from "@/lib/seguridad/fila-pais";
import { SIN_ACCESO_PAIS } from "@/lib/seguridad/pais-acceso";
import { createServiceClient } from "@/lib/supabase/server";
import { sinAccesoACompras } from "../compras/acceso-compras";
import { crearCompra } from "../compras/actions";
import { activarProductoParaCompra } from "../producto/actions";
import { etiquetaEstadoRegistro } from "./def-filtros";

const TABLA = "wms_filtro_productos";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Filtro de productos › «Pasar a Compras»: tras crear la compra desde la fila de Filtro, la marca «Enviado a Cotización» y la
 * enlaza con esa compra. Aprobado llega después, cuando la compra pasa a En Producción (`aprobarFiltrosDeCompras`) o a mano. Solo si la compra lleva el producto (o una variante): si se quitó antes de guardar, Filtro no se toca.
 */
export async function enlazarFiltroConCompra(filtroId: string, compraId: string): Promise<{ aviso?: string; error?: string }> {
  if (typeof filtroId !== "string" || typeof compraId !== "string" || !UUID.test(filtroId) || !UUID.test(compraId)) return { error: "Datos no válidos." };
  const acceso = await exigirAcceso({ modulo: "compras", escritura: true, filaDePais: { tabla: TABLA, id: filtroId } });
  if (acceso.error !== undefined) return { error: acceso.error };
  const ajena = await sinAccesoACompras([compraId], acceso.usuario);
  if (ajena) return { error: ajena };
  const supabase = createServiceClient();

  const [{ data: filtro }, { data: compra }, { data: items }] = await Promise.all([
    supabase.from(TABLA).select("nombre, sku_maestro_id, skus_maestros(nombre)").eq("id", filtroId).maybeSingle(),
    supabase.from("wms_compras").select("codigo, nombre, etapa").eq("id", compraId).maybeSingle(),
    supabase.from("wms_compra_items").select("sku_maestro_id").eq("compra_id", compraId),
  ]);
  if (!filtro || !compra) return { error: "No se encontró el producto de Filtro o la compra." };
  const sku = filtro.sku_maestro_id as string | null;
  if (!sku) return { aviso: "El producto de Filtro no tiene producto elegido: Filtro no se cambió." };
  const nombre = nombreDeFiltro(filtro);
  const { data: hijos } = await supabase.from("skus_maestros").select("id").eq("padre_id", sku);
  const skusCompra = (items ?? []).map((i) => (i.sku_maestro_id as string | null) ?? null);
  if (!compraLlevaProducto(sku, (hijos ?? []).map((h) => h.id as string), skusCompra)) {
    return { aviso: `La compra no lleva «${nombre}»: en Filtro de productos sigue igual.` };
  }

  const ahora = new Date().toISOString();
  const estado = estadoFiltroSegunEtapa(compra.etapa as string | null);
  let { error } = await supabase.from(TABLA).update({ estado_registro: estado, compra_id: compraId, actualizado_en: ahora }).eq("id", filtroId);
  // Sin la migración 1043 todavía: se marca igual, sin el enlace.
  if (error && /compra_id/.test(error.message)) ({ error } = await supabase.from(TABLA).update({ estado_registro: estado, actualizado_en: ahora }).eq("id", filtroId));
  if (error) return { error: `La compra se creó, pero Filtro de productos no se pudo marcar «${etiquetaEstadoRegistro(estado)}».` };

  // La compra se titula con el nombre del producto (22 dic 2026). Es solo el título: si falla, el enlace ya quedó hecho.
  if (compraSinTitulo({ nombre: compra.nombre as string | null, codigo: compra.codigo as string | null })) await supabase.from("wms_compras").update({ nombre }).eq("id", compraId);

  const codigo = (compra.codigo as string | null) ?? (compra.nombre as string | null) ?? "";
  await registrarAuditoria({ accion: "pasar_filtro_a_compras", entidad: TABLA, entidadId: filtroId, detalle: `${nombre} → ${codigo}` });
  revalidatePath("/filtro-productos");
  return { aviso: `«${nombre}» quedó «${etiquetaEstadoRegistro(estado)}» en Filtro de productos.` };
}

type Cliente = ReturnType<typeof createServiceClient>;

/** Las filas de Filtro con lo que hace falta para decidir si pasan (su producto, si ya tienen compra o si hay otra abierta). */
async function leerFilasParaPasar(supabase: Cliente, ids: string[]) {
  const { data, error } = await supabase
    .from(TABLA)
    .select("id, nombre, pais_id, estado_registro, sku_maestro_id, qty_producto, precio_unitario, tipo_envio, compra_id, actualizado_en, paises(codigo), skus_maestros(nombre)")
    .in("id", ids);
  if (error || !data) return null;
  const skus = [...new Set(data.map((f) => f.sku_maestro_id as string | null).filter((s): s is string => !!s))];
  const compraIds = [...new Set(data.map((f) => f.compra_id as string | null).filter((c): c is string => !!c))];
  const vacio = Promise.resolve({ data: [], error: null });
  const [productos, hijos, compras, lineas] = await Promise.all([
    skus.length ? supabase.from("skus_maestros").select("id, codigo, clase, tipo").in("id", skus) : vacio,
    skus.length ? supabase.from("skus_maestros").select("padre_id").in("padre_id", skus) : vacio,
    compraIds.length ? supabase.from("wms_compras").select("id, codigo").in("id", compraIds) : vacio,
    skus.length
      ? supabase
          .from("wms_compra_items")
          .select("sku_maestro_id, wms_compras!inner(codigo, pais_id)")
          .in("sku_maestro_id", skus)
          .is("wms_compras.anulada_en", null)
          .not("wms_compras.etapa", "in", "(completado,descartado)")
      : vacio,
  ]);
  // Sin esto no se sabe si ya hay una compra igual: mejor no pasar nada que duplicar.
  if (productos.error || hijos.error || compras.error || lineas.error) return null;
  const conVariantes = new Set((hijos.data ?? []).map((h) => (h as { padre_id: string }).padre_id));
  const productoDe = new Map((productos.data as { id: string; codigo: string; clase: string; tipo: string | null }[]).map((p) => [p.id, { ...p, conVariantes: conVariantes.has(p.id) }]));
  const codigoDe = new Map((compras.data as { id: string; codigo: string | null }[]).map((c) => [c.id, c.codigo]));
  const abiertaDe = new Map<string, string>();
  for (const l of lineas.data as { sku_maestro_id: string; wms_compras: { codigo: string | null; pais_id: string | null } | { codigo: string | null; pais_id: string | null }[] }[]) {
    const c = Array.isArray(l.wms_compras) ? l.wms_compras[0] : l.wms_compras;
    if (c) abiertaDe.set(`${l.sku_maestro_id}|${c.pais_id}`, c.codigo ?? "sin código");
  }
  // En el orden en que se marcaron.
  const porId = new Map(data.map((f) => [f.id as string, f]));
  const filas = ids.map((id) => porId.get(id)).filter((f): f is NonNullable<typeof f> => !!f);
  const paraPasar: FilaParaPasar[] = filas.map((f) => ({
    id: f.id as string,
    nombre: nombreDeFiltro(f),
    estadoRegistro: f.estado_registro as string,
    skuId: (f.sku_maestro_id as string | null) ?? null,
    cantidad: f.qty_producto as number | string | null,
    tieneCompra: !!f.compra_id,
    compraCodigo: codigoDe.get((f.compra_id as string | null) ?? "") ?? null,
    producto: productoDe.get((f.sku_maestro_id as string | null) ?? "") ?? null,
    compraAbierta: abiertaDe.get(`${f.sku_maestro_id}|${f.pais_id}`) ?? null,
  }));
  return { filas, paraPasar };
}

/** Antes de pasar varias filas a Compras: cuáles pasan, cuáles no y por qué. No cambia nada. */
export async function revisarPaseACompras(ids: string[]): Promise<{ filas: FilaRevisada[] } | { error: string }> {
  const acceso = await exigirAcceso({ modulo: "compras", escritura: true });
  if (acceso.error !== undefined) return { error: acceso.error };
  if (!Array.isArray(ids) || ids.length === 0 || ids.some((id) => typeof id !== "string" || !UUID.test(id))) return { error: "Marca al menos un producto." };
  const unicos = [...new Set(ids)];
  if (unicos.length > MAX_COMPRAS_LOTE) return { error: `Se pueden pasar hasta ${MAX_COMPRAS_LOTE} productos a la vez.` };
  const supabase = createServiceClient();
  const leido = await leerFilasParaPasar(supabase, unicos);
  if (!leido) return { error: "No se pudieron revisar los productos. Inténtalo de nuevo." };
  const visibles = await idsPaisesPermitidos(supabase, acceso.usuario.paisesPermitidos);
  if (visibles && leido.filas.some((f) => !visibles.includes(f.pais_id as string))) return { error: SIN_ACCESO_PAIS };
  return { filas: revisarFilasParaPasar(leido.paraPasar) };
}

/**
 * Pasa **una** fila de Filtro a Compras sin abrir el formulario (el pase en lote la llama una por una): crea su compra en
 * «01 - Cotizar» y Pendiente, en el país de la fila, con su producto, cantidad, costo y vía de envío, y deja la fila «Enviado a
 * Cotización» y enlazada. Se revisa todo otra vez aquí. `activar`: la persona aceptó pasar a Activo un producto en Test.
 */
export async function pasarFiltroACompras(id: string, activar: boolean): Promise<{ codigo?: string | null; aviso?: string; error?: string }> {
  if (typeof id !== "string" || !UUID.test(id)) return { error: "Producto no válido." };
  const acceso = await exigirAcceso({ modulo: "compras", escritura: true, filaDePais: { tabla: TABLA, id } });
  if (acceso.error !== undefined) return { error: acceso.error };
  const supabase = createServiceClient();
  const leido = await leerFilasParaPasar(supabase, [id]);
  const fila = leido?.filas[0];
  if (!leido || !fila) return { error: "No se pudo leer el producto." };
  const [revisada] = revisarFilasParaPasar(leido.paraPasar);
  if (revisada.motivo) return { error: revisada.motivo };
  const sugerido = sugeridoDesdeFiltro(fila as unknown as Parameters<typeof sugeridoDesdeFiltro>[0]);
  const pais = (Array.isArray(fila.paises) ? fila.paises[0] : fila.paises) as { codigo: string } | null;
  if (!sugerido || !pais) return { error: "Le falta el producto o el país." };
  const enPais = await descontinuadoEn(supabase, sugerido.skuId, fila.pais_id as string);
  if (enPais) return { error: `El producto está Descontinuado en ${enPais}.` };

  // Se aparta la fila antes de crear nada: si otra persona la cambió o la está pasando en este momento, no nace una segunda compra.
  const { data: apartada, error: errorApartar } = await supabase
    .from(TABLA)
    .update({ estado_registro: "enviado_cotizacion", actualizado_en: new Date().toISOString() })
    .eq("id", id)
    .is("compra_id", null)
    .eq("actualizado_en", fila.actualizado_en as string)
    .select("id");
  if (errorApartar) return { error: "No se pudo pasar a Compras. Inténtalo de nuevo." };
  if (!apartada?.length) return { error: "Otra persona lo cambió hace un momento: vuelve a revisarlo." };
  const devolver = async (error: string) => {
    await supabase.from(TABLA).update({ estado_registro: fila.estado_registro }).eq("id", id).is("compra_id", null);
    return { error };
  };

  if (revisada.activar) {
    if (!activar) return devolver("Su producto está en Test: hay que pasarlo a Activo para comprarlo.");
    const r = await activarProductoParaCompra(sugerido.skuId);
    if (r.error) return devolver(r.error);
  }
  const nombre = nombreDeFiltro(fila);
  const datos = new FormData();
  datos.set("nombre", nombre);
  datos.set("tipo", "pais");
  datos.set("pais", pais.codigo);
  datos.set("etapa", "cotizar");
  datos.set("estado", "pendiente");
  if (sugerido.via) datos.append("via_envio", sugerido.via);
  datos.set("productos", JSON.stringify([{ sku: sugerido.skuId, cantidad: sugerido.cantidad, costo: sugerido.costo ?? null }]));
  const compra = await crearCompra(datos);
  if (!compra.id) return devolver(compra.error ?? "No se pudo crear la compra.");

  const { error } = await supabase.from(TABLA).update({ compra_id: compra.id, actualizado_en: new Date().toISOString() }).eq("id", id);
  await registrarAuditoria({ accion: "pasar_filtro_a_compras", entidad: TABLA, entidadId: id, detalle: `${nombre} → ${compra.codigo ?? ""} (en lote)` });
  revalidatePath("/filtro-productos");
  const avisos = [compra.error, error ? "La compra se creó, pero no quedó enlazada con esta fila." : null].filter(Boolean);
  return { codigo: compra.codigo ?? null, ...(avisos.length ? { aviso: avisos.join(" ") } : {}) };
}
