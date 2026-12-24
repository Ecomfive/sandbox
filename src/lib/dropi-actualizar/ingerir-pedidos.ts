// Los pedidos de Dropi de un país (lectura del proveedor) a la base: primero en bruto en `staging_ordenes_dropi`, luego normalizados
// en `productos`/`ordenes` por lotes, y los pedidos del CRM (`crm_sincronizar_ordenes`, migración 0065). Lo usan
// scripts/dropi-ingerir-ordenes.ts (tareas programadas) y «Actualizar Dropi» (26 oct 2026), que lo corre en el servidor.
//
// Cada pedido de Dropi puede traer varios productos (`orderdetails`), pero `ordenes` guarda uno por fila: se usa el primero y se
// avisa si aparece uno con más. Un producto de Dropi sin `sku` usa el id de Dropi del producto como identificador estable. La
// lista interna `productos` es la de los pedidos (para enlazarlos), no Producto ni Gestión de IDs Dropi.
// Todas las líneas de cada pedido, con el ID de Dropi de cada producto, van además a `dropi_orden_lineas` (migración 1048): con ese ID
// cada orden llega a su publicación en Gestión de IDs y de ahí a su producto y su costo (`lib/dropi/costos-pedidos.ts`).

import type { SupabaseClient } from "@supabase/supabase-js";
import { cargarLineasGuardadas, renumerarComoGuardadas, type LineaGuardada } from "./emparejar-lineas";

export interface PedidoDropi {
  id: number;
  status: string;
  total_order: number;
  created_at: string;
  orderdetails: { product_id?: number | null; variation_id?: number | null; quantity?: number | null; product: { id: number; sku: string | null; name: string; sale_price?: number | string | null } }[];
  /** La bodega de Dropi de la que sale (en Panamá 280 = B280, que cobra comisión) y la guía (migración 0340). */
  warehouse_id?: number | null;
  shipping_guide?: string | null;
  /** La transportadora (HL-EXPRESS, SERVIENTREGA…; migración 1049). */
  shipping_company?: string | null;
  /** La etiqueta «Dev Confirmada por Bodega» (extensión 0.15.4, migración 1212; solo Panamá). null = Dropi no lo dijo. */
  devolucion_confirmada?: boolean | null;
}

/** Las líneas de un pedido como se guardan en `dropi_orden_lineas` (ver `lineasDePedido`). */
export interface LineaOrden {
  pais_id: string;
  orden_referencia: string;
  linea: number;
  dropi_producto_id: number | null;
  variacion_id: number | null;
  nombre: string | null;
  sku_dropi: string | null;
  cantidad: number;
  precio: number | null;
}

const entero = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
};

/** Cada producto del pedido: su ID de Dropi, variación, nombre, cantidad (1 si Dropi no la trae) y precio de venta. */
export function lineasDePedido(paisId: string, orden: PedidoDropi): LineaOrden[] {
  return (orden.orderdetails ?? []).map((d, i) => {
    const precio = typeof d.product?.sale_price === "string" ? Number(d.product.sale_price) : d.product?.sale_price;
    const cantidad = entero(d.quantity);
    return {
      pais_id: paisId,
      orden_referencia: String(orden.id),
      linea: i + 1,
      dropi_producto_id: entero(d.product_id) ?? entero(d.product?.id),
      variacion_id: entero(d.variation_id),
      nombre: d.product?.name ? d.product.name.slice(0, 300) : null,
      sku_dropi: d.product?.sku ? d.product.sku.slice(0, 300) : null,
      cantidad: cantidad && cantidad > 0 ? cantidad : 1,
      precio: typeof precio === "number" && Number.isFinite(precio) && precio >= 0 ? Math.round(precio * 100) / 100 : null,
    };
  });
}

function* enLotes<T>(items: T[], tamano: number): Generator<T[]> {
  for (let i = 0; i < items.length; i += tamano) yield items.slice(i, i + tamano);
}

/** Lo que dice el resumen de una lectura sobre el CRM: cuántos pedidos eran nuevos o cambiaron (migración 1218; antes, el total). */
export function textoCrm(crm: number | null): string {
  if (crm === null) return "";
  if (crm === 0) return " · el CRM ya estaba al día";
  return ` · ${crm.toLocaleString("es-PA")} ${crm === 1 ? "pedido nuevo o con cambios" : "pedidos nuevos o con cambios"} en el CRM`;
}

/** Guarda los pedidos de un país (`PA`, `CR`) y devuelve los números de la carga. `log` recibe los avisos. */
export async function ingerirPedidos(supabase: SupabaseClient, codigoPais: string, ordenes: PedidoDropi[], log: (texto: string) => void = () => {}, plataforma = "Dropi") {
  const { data: paisRow } = await supabase.from("paises").select("id").eq("codigo", codigoPais.toUpperCase()).single();
  const { data: plataformaRow } = await supabase.from("plataformas").select("id").eq("nombre", plataforma).single();
  if (!paisRow || !plataformaRow) throw new Error(`Falta el país o la plataforma ${plataforma}. Corre las migraciones.`);
  const { data: cuentaRow } = await supabase
    .from("cuentas_extraccion")
    .select("id")
    .eq("pais_id", paisRow.id)
    .eq("plataforma_id", plataformaRow.id)
    .eq("tipo", "proveedor")
    .single();
  if (!cuentaRow) throw new Error(`Falta la cuenta de extracción ${plataforma} proveedor. Corre las migraciones.`);
  const paisId = paisRow.id as string;
  const plataformaId = plataformaRow.id as string;

  for (const lote of enLotes(ordenes, 500)) {
    const { error } = await supabase.from("staging_ordenes_dropi").insert(lote.map((o) => ({ cuenta_extraccion_id: cuentaRow.id, payload: o })));
    if (error) throw new Error(`Error guardando staging: ${error.message}`);
  }

  // Por páginas: Supabase devuelve 1.000 filas como máximo, y con más productos los demás parecían nuevos (y chocaba al crearlos).
  const productosExistentes: { id: string; sku: string }[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await supabase.from("productos").select("id, sku").eq("pais_id", paisId).eq("plataforma_id", plataformaId).order("id").range(desde, desde + 999);
    if (error) throw new Error(`Error leyendo productos: ${error.message}`);
    productosExistentes.push(...((data ?? []) as { id: string; sku: string }[]));
    if ((data ?? []).length < 1000) break;
  }
  const skuAId = new Map(productosExistentes.map((p) => [p.sku, p.id]));
  const skuANombreNuevo = new Map<string, string>();
  let multiProducto = 0;
  let sinProducto = 0;
  const conSku = ordenes.map((orden) => {
    if (orden.orderdetails.length > 1) multiProducto++;
    const detalle = orden.orderdetails[0];
    if (!detalle) {
      sinProducto++;
      return { orden, sku: null as string | null };
    }
    const sku = detalle.product.sku ?? `dropi-${detalle.product.id}`;
    if (!skuAId.has(sku) && !skuANombreNuevo.has(sku)) skuANombreNuevo.set(sku, detalle.product.name || sku);
    return { orden, sku };
  });
  if (skuANombreNuevo.size > 0) {
    const nuevos = Array.from(skuANombreNuevo, ([sku, nombre]) => ({ pais_id: paisId, plataforma_id: plataformaId, sku, nombre }));
    for (const lote of enLotes(nuevos, 500)) {
      const { data: creados, error } = await supabase.from("productos").insert(lote).select("id, sku");
      if (error) throw new Error(`Error creando productos: ${error.message}`);
      for (const c of creados ?? []) skuAId.set(c.sku as string, c.id as string);
    }
  }

  // La paginación de Dropi no es atómica: la misma orden puede aparecer en dos páginas. Una fila por referencia.
  const filasPorReferencia = new Map<string, Record<string, unknown>>();
  const conConfirmacion = ordenes.some((o) => o.devolucion_confirmada !== undefined);
  for (const { orden, sku } of conSku) {
    if (sku === null) continue;
    filasPorReferencia.set(String(orden.id), {
      pais_id: paisId,
      plataforma_id: plataformaId,
      producto_id: skuAId.get(sku),
      referencia_externa: String(orden.id),
      cantidad: orden.orderdetails.length,
      monto: orden.total_order,
      estado: orden.status,
      fecha: orden.created_at.slice(0, 10),
      fecha_hora: orden.created_at,
      bodega_id: typeof orden.warehouse_id === "number" ? orden.warehouse_id : null,
      guia: orden.shipping_guide?.trim() || null,
      transportadora: orden.shipping_company?.trim() || null,
      // Solo si la lectura la trae: una extensión anterior no la manda y no debe tocar lo guardado (un null tampoco: lo cuida la base).
      ...(conConfirmacion ? { devolucion_confirmada: orden.devolucion_confirmada ?? null } : {}),
    });
  }
  const repetidas = conSku.filter((o) => o.sku !== null).length - filasPorReferencia.size;
  const filas = Array.from(filasPorReferencia.values());
  // Una columna de una migración que falta por correr (1212, 0340 o 1049) se deja fuera, se avisa una vez y lo demás se guarda igual.
  const fuera = new Set<string>();
  const guardar = (lote: Record<string, unknown>[]) =>
    supabase.from("ordenes").upsert(fuera.size ? lote.map((f) => Object.fromEntries(Object.entries(f).filter(([k]) => !fuera.has(k)))) : lote, { onConflict: "plataforma_id,referencia_externa" });
  for (const lote of enLotes(filas, 500)) {
    let { error } = await guardar(lote);
    if (error && !fuera.has("devolucion_confirmada") && /devolucion_confirmada/.test(error.message)) {
      fuera.add("devolucion_confirmada");
      log("Falta la migración 1212: los pedidos se guardan sin la etiqueta «Dev Confirmada por Bodega».");
      ({ error } = await guardar(lote));
    }
    if (error && !fuera.has("bodega_id") && /bodega_id|guia|transportadora/.test(error.message)) {
      for (const k of ["bodega_id", "guia", "transportadora"]) fuera.add(k);
      log("Faltan las migraciones 0340 o 1049: los pedidos se guardan sin bodega, guía ni transportadora.");
      ({ error } = await guardar(lote));
    }
    if (error) throw new Error(`Error guardando ordenes: ${error.message}`);
  }

  // Las líneas de cada pedido (migración 1048). Sin la tabla, solo avisa: los pedidos ya quedaron guardados.
  let lineasGuardadas: number | null = 0;
  // Una orden que apareció en dos páginas de Dropi se guarda una vez (si no, el mismo renglón iría dos veces en un lote).
  const lineasPorClave = new Map<string, LineaOrden>();
  // Una orden de varios productos que ya se leyó al detalle guarda la cantidad de cada uno en su línea: el listado se acomoda a esas líneas por el ID
  // del producto (Dropi no siempre los da en el mismo orden) y, si no son los mismos productos, no la toca.
  let guardadas: Map<string, LineaGuardada[]> | null = null;
  try {
    guardadas = await cargarLineasGuardadas(supabase, paisId, ordenes.filter((o) => o.orderdetails.length > 1).map((o) => String(o.id)));
  } catch (e) {
    log(`No se pudieron leer las líneas guardadas: las órdenes de varios productos se quedan como estaban (${e instanceof Error ? e.message : "error"}).`);
  }
  for (const o of ordenes) {
    if (!filasPorReferencia.has(String(o.id))) continue;
    if (!guardadas && o.orderdetails.length > 1) continue;
    const suyas = guardadas?.get(String(o.id)) ?? [];
    const delListado = lineasDePedido(paisId, o);
    const acomodadas = suyas.some((l) => l.cantidad_leida) ? renumerarComoGuardadas(delListado, suyas) : delListado;
    for (const l of acomodadas ?? []) lineasPorClave.set(`${l.orden_referencia}|${l.linea}`, l);
  }
  const lineas = Array.from(lineasPorClave.values());
  for (const lote of enLotes(lineas, 1000)) {
    const { error } = await supabase.from("dropi_orden_lineas").upsert(lote, { onConflict: "pais_id,orden_referencia,linea" });
    if (error) {
      log(`No se guardaron las líneas de los pedidos (${error.message}). ¿Falta correr la migración 1048?`);
      lineasGuardadas = null;
      break;
    }
    lineasGuardadas += lote.length;
  }

  // Pedidos por dropshipper del CRM (migración 0065). Si todavía no se corrió, solo avisa.
  const { data: crm, error: errorCrm } = await supabase.rpc("crm_sincronizar_ordenes");
  if (errorCrm) log(`No se actualizaron los pedidos del CRM (${errorCrm.message}).`);
  // Con los pedidos al día, el tipo de cliente (ROOKIE, VIP, BLACK) se recalcula con el promedio de 3 meses (migración 0196; sin ella, solo avisa).
  const { data: tipos, error: errorTipos } = await supabase.rpc("crm_recalcular_tipo_cliente");
  if (errorTipos) log(`No se recalculó el tipo de cliente (${errorTipos.message}).`);
  else if (Number(tipos ?? 0) > 0) log(`${tipos} clientes cambiaron de tipo (ROOKIE, VIP o BLACK).`);
  // De cada pedido queda en bruto solo la copia más reciente (migración 0133; sin ella, solo avisa).
  const { data: borradas, error: errorLimpiar } = await supabase.rpc("dropi_staging_ordenes_limpiar");
  if (errorLimpiar) log(`No se limpiaron las copias viejas de los pedidos (${errorLimpiar.message}).`);
  if (repetidas > 0) log(`${repetidas} pedidos aparecían repetidos entre páginas (misma orden, una fila).`);
  if (multiProducto > 0) log(`${multiProducto} pedidos traían más de un producto; se guardó el primero.`);
  if (sinProducto > 0) log(`${sinProducto} pedidos no traían ningún producto y se omitieron.`);
  return {
    leidos: ordenes.length,
    normalizados: filas.length,
    productosNuevos: skuANombreNuevo.size,
    lineas: lineasGuardadas,
    crm: errorCrm ? null : Number(crm ?? 0),
    copiasBorradas: errorLimpiar ? null : Number(borradas ?? 0),
  };
}
