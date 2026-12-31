// Panel del repartidor (24 nov 2026): lo que lee su ruta del día de `mon_despachos` (la misma fila de Envíos Delivery), con el cliente, la dirección,
// los productos y la última nota del equipo de cada pedido, y su cierre del día si ya lo envió. Solo servidor: quien llama ya tiene la cuenta
// (`requireRepartidor`); el repartidor se filtra por su nombre en Envíos Delivery, nunca por lo que mande el navegador.

import type { SupabaseClient } from "@supabase/supabase-js";
import { aFila, COLUMNAS_DESPACHO, COLUMNAS_PANEL, tableroConsolidado, type FilaTablero } from "./datos";
import { sinDuplicados } from "./etiquetas";
import { conPrepago } from "./prepagados";
import { propinaDeFila, resumenSemana, tarifaDe } from "./control-envios";
import { cargarRevisiones, deliveryDeCourier, filasEnvio } from "./datos-control";
import { esFranja, esResultado, type LlamadaPedido } from "./llamadas";
import { mensajeContacto } from "./mensajes-contacto";
import { cargarPlantillasContacto } from "./mensajes-contacto-servidor";
import { esNotaParaEntrega, formasDelPedido, resumenCierre, seccionDe, tipoReparto, tituloTienda, type FormaPago, type ResumenCierre, type Seccion } from "./panel-repartidor";
import { grupoDeTienda, type GrupoPago } from "./como-pagar";
import { cargarCuentasPago, usaMiposDe } from "./como-pagar-servidor";
import { pagosAdelantados } from "@/lib/tienda/adelantado-servidor";
import { esDeLaCuenta, type CuentaRepartidor } from "./cuenta-repartidor";
import { enlazarOrden, unidadDeTexto, variantesPedido, type OrdenCandidata } from "@/lib/monday/columnas";
import type { Prepago } from "@/lib/tienda/pago-anticipado";
import { zonaDeEtiquetas } from "@/lib/tienda/ordenes-finanzas";
import { unidadDeTienda } from "@/lib/ventas/matriz";
import type { EstadoPrecio, PedidoPrecio } from "@/lib/despacho/otro-precio";
import { esEstadoAdelanto, type EstadoAdelanto } from "@/lib/despacho/pago-adelanto";

export interface PedidoRuta {
  itemId: string;
  numero: string;
  tienda: string | null;
  tiendaTitulo: string;
  estado: string | null;
  seccion: Seccion;
  formaPago: string | null;
  porCobrar: number | null;
  /** El cliente ya pagó: «todo» = no se cobra nada; «parte» = lleva varios pedidos y solo alguno está pagado. */
  prepago: Prepago;
  cobrado: number | null;
  costeEnvio: number | null;
  comprobantes: number;
  /** La propina que le dieron en ese pedido. */
  propina: number;
  comentario: string | null;
  productos: string[];
  /** Cada producto con su cantidad y la foto del producto en el sistema (Producto), si la tiene (4 dic 2026: ficha con el producto). */
  lineas: { nombre: string; cantidad: number; foto: string | null }[];
  /** La última llamada al cliente en el día (4 dic 2026: «Planear mi día»); null si todavía no lo llamó. */
  llamada: LlamadaPedido | null;
  /** Del pedido de la tienda (Shopify o la Matriz): nombre, teléfono, dirección, corregimiento y la nota del pedido (indicaciones del cliente o de los asesores). */
  cliente: { nombre: string | null; telefono: string | null; direccion: string | null; corregimiento: string | null; notas: string | null } | null;
  /** «Ciudad» o «Interior», por las etiquetas del pedido. */
  zona: string | null;
  /** La última nota del equipo (atención al cliente) en el pedido. */
  notaEquipo: string | null;
  reprogramadoPara: string | null;
  /** Las formas de pago que le salen en este pedido (28 dic 2026: Nuvo sin Yappy; MiPOS solo a quien tiene punto de venta, nunca en ClickSi). */
  formas: FormaPago[];
  /** Con qué cuenta cobra (pantalla «Cómo pagar»). */
  /** Sin él, la app tiene una sola cuenta para todas las tiendas. */
  grupoPago: GrupoPago | null;
  /** Una entrega con dos o más pedidos («150317 / 150514»): cada pedido con su tienda, lo que se cobra y sus productos. null con un solo pedido. */
  pedidosEntrega: PedidoDeEntrega[] | null;
  /** Un fallido con evidencia: si Despacho lo aprobó (se paga), no lo aprobó (con el motivo) o falta (null en `revision`). Sin la migración 1245, null. */
  revisionFallido: { revision: "aprobado" | "rechazado" | null; motivo: string | null; por: string | null } | null;
  /** «El cliente dice otro precio» (App 5, migración 1259): en revisión, aprobado o no aprobado. null si no se pidió (o sin la migración). */
  precio: PedidoPrecio | null;
  /** «El cliente pagó por adelantado» (31 dic 2026, migración 1276): cómo va. null si no se marcó (o sin la migración). */
  adelanto: PedidoAdelanto | null;
  /** El WhatsApp de contacto ya escrito, con la plantilla de su tienda (30 dic 2026). Lo manda el delivery; nada sale solo. */
  mensaje: string;
}

export interface PedidoAdelanto {
  estado: EstadoAdelanto;
  monto: number;
  forma: string | null;
  observacion: string | null;
  pedidoEn: string | null;
  resueltoPor: string | null;
  finDeSemana: boolean;
  conFotoBanco: boolean;
}

export interface PedidoDeEntrega {
  /** El pedido (para «Entregué solo una parte», 29 dic 2026). */
  ordenId: string;
  numero: string;
  tiendaTitulo: string;
  /** Lo que se cobra por ese pedido (0 si ya está pagado por adelantado). */
  cobrar: number | null;
  pago: "todo" | "espera" | null;
  lineas: { nombre: string; cantidad: number; foto: string | null }[];
}

export interface CierreGuardado {
  id: string;
  estado: "enviado" | "validado" | "devuelto";
  nota: string | null;
  enviadoEn: string;
  revisadoPor: string | null;
  revisadoEn: string | null;
  depositos: { tienda: string; monto: number; archivo: string | null; junto?: boolean }[];
}

export interface RutaDelDia {
  dia: string;
  pedidos: PedidoRuta[];
  resumen: ResumenCierre;
  cierre: CierreGuardado | null;
  faltaMigracion: boolean;
}

/**
 * El pedido de cada fila, para mostrar su cliente y productos. Una fila sin pedido enlazado (las del tablero de prueba, o una que aún no enlazó) se
 * busca por su número y su tienda SOLO para mostrarlo (25 nov 2026, pedido de Hernán: «el delivery debe ver todo»): no se enlaza, así que lo que se
 * marque en ella no cambia ese pedido.
 */
async function pedidosDeFilas(supabase: SupabaseClient, filas: FilaTablero[], estricto = false): Promise<Map<string, string>> {
  const pedidoDe = new Map<string, string>();
  for (const f of filas) if (f.ordenId) pedidoDe.set(f.itemId, f.ordenId);
  const sinPedido = filas.filter((f) => !f.ordenId && f.numero);
  if (sinPedido.length) {
    const variantes = [...new Set(sinPedido.flatMap((f) => variantesPedido(f.numero)))];
    const [{ data: unidades, error: eUnidades }, { data: cands, error: eCands }] = await Promise.all([
      supabase.from("fin_unidades").select("id, nombre"),
      supabase.from("ven_ordenes").select("id, unidad_id, numero, periodo").in("numero", variantes.slice(0, 500)),
    ]);
    if (estricto && (eUnidades || eCands)) throw new Error("No se pudo buscar el pedido de la fila.");
    const candidatas: OrdenCandidata[] = ((cands ?? []) as Record<string, unknown>[]).map((o) => ({ id: String(o.id), unidad_id: String(o.unidad_id), numero: String(o.numero), periodo: String(o.periodo).slice(0, 10) }));
    for (const f of sinPedido) {
      const unidad = unidadDeTexto(f.tienda, (unidades ?? []) as { id: string; nombre: string }[], unidadDeTienda);
      const o = enlazarOrden(f.numero, unidad, candidatas);
      if (o) pedidoDe.set(f.itemId, o.id);
    }
  }
  return pedidoDe;
}

/** Cómo está el pago por adelantado de esta fila. Se vuelve a mirar al confirmar la entrega: si no se pudo leer, «sin_leer» (y no se entrega). */
export async function pagoDeLaFila(supabase: SupabaseClient, fila: Record<string, unknown>): Promise<FilaTablero["prepago"] | "sin_leer"> {
  try {
    const filas = [aFila(fila, "ciudad")];
    return (await conPrepago(supabase, filas, await pedidosDeFilas(supabase, filas, true), true))[0].prepago;
  } catch (e) {
    console.error("[repartidor] pago de la fila", e instanceof Error ? e.message : e);
    return "sin_leer";
  }
}

/** La ruta del repartidor en un día (AAAA-MM-DD): sus filas de Envíos Delivery, sin archivadas ni repetidas (consolidado y su tablero). */
export async function cargarRuta(supabase: SupabaseClient, cuenta: CuentaRepartidor, dia: string): Promise<RutaDelDia> {
  const { data, error } = await supabase
    .from("mon_despachos")
    .select(`${COLUMNAS_DESPACHO}${COLUMNAS_PANEL}, reprogramado_para, otras_ordenes`)
    .eq("clase", "ciudad")
    .is("archivado_en", null)
    .eq("fecha_despacho", dia)
    .limit(2000);
  if (error) return { dia, pedidos: [], resumen: resumenCierre([]), cierre: null, faltaMigracion: true };
  const crudas = ((data ?? []) as unknown as Record<string, unknown>[]).filter((r) => esDeLaCuenta(cuenta, r.courier as string | null));
  const reprogramado = new Map(crudas.map((r) => [String(r.item_id), (r.reprogramado_para as string | null) ?? null]));
  // «El cliente dice otro precio» (migración 1259): aparte, para que sin la migración la ruta siga saliendo.
  const precioDe = new Map<string, PedidoPrecio>();
  if (crudas.length) {
    const { data: precios, error: ePrecios } = await supabase
      .from("mon_despachos")
      .select("item_id, precio_estado, precio_orden_id, precio_original, precio_cliente, precio_aprobado, precio_motivo, precio_pedido_en, precio_resuelto_por_nombre")
      .in("item_id", crudas.map((r) => String(r.item_id)).slice(0, 500))
      .not("precio_estado", "is", null);
    if (!ePrecios)
      for (const x of (precios ?? []) as Record<string, unknown>[])
        precioDe.set(String(x.item_id), {
          estado: x.precio_estado as EstadoPrecio,
          ordenId: (x.precio_orden_id as string | null) ?? null,
          original: Number(x.precio_original ?? 0),
          cliente: Number(x.precio_cliente ?? 0),
          aprobado: x.precio_aprobado === null || x.precio_aprobado === undefined ? null : Number(x.precio_aprobado),
          motivo: (x.precio_motivo as string | null) ?? null,
          pedidoEn: (x.precio_pedido_en as string | null) ?? null,
          resueltoPor: (x.precio_resuelto_por_nombre as string | null) ?? null,
        });
  }
  // «El cliente pagó por adelantado» (migración 1276): aparte, por la misma razón.
  const adelantoDe = new Map<string, PedidoAdelanto>();
  if (crudas.length) {
    const { data: adelantos, error: eAdelantos } = await supabase
      .from("mon_despachos")
      .select("item_id, adelanto_estado, adelanto_monto, adelanto_forma, adelanto_observacion, adelanto_pedido_en, adelanto_resuelto_por_nombre, adelanto_de_fin_semana, adelanto_foto_banco")
      .in("item_id", crudas.map((r) => String(r.item_id)).slice(0, 500))
      .not("adelanto_estado", "is", null);
    if (!eAdelantos)
      for (const x of (adelantos ?? []) as Record<string, unknown>[])
        if (esEstadoAdelanto(x.adelanto_estado))
          adelantoDe.set(String(x.item_id), {
            estado: x.adelanto_estado,
            monto: Number(x.adelanto_monto ?? 0),
            forma: (x.adelanto_forma as string | null) ?? null,
            observacion: (x.adelanto_observacion as string | null) ?? null,
            pedidoEn: (x.adelanto_pedido_en as string | null) ?? null,
            resueltoPor: (x.adelanto_resuelto_por_nombre as string | null) ?? null,
            finDeSemana: x.adelanto_de_fin_semana === true,
            conFotoBanco: !!x.adelanto_foto_banco,
          });
  }
  // Los demás pedidos de una entrega compartida (migración 0369): se muestran con sus productos y lo que se cobra por cada uno (28 dic 2026).
  const otrasDe = new Map(crudas.map((r) => [String(r.item_id), ((r.otras_ordenes as string[] | null) ?? []).map(String)]));
  const leidas = sinDuplicados(
    crudas.map((r) => aFila(r, "ciudad")),
    await tableroConsolidado(supabase),
  )
    // Una fila de cierre de Monday («CIERRE») no es un pedido.
    .filter((f) => (f.numero ?? "").trim().toUpperCase() !== "CIERRE")
    .sort((a, b) => a.posicion - b.posicion || (a.numero ?? "").localeCompare(b.numero ?? ""));

  const pedidoDe = await pedidosDeFilas(supabase, leidas);
  const filas = await conPrepago(supabase, leidas, pedidoDe);
  const ordenesDe = new Map<string, string[]>();
  for (const f of filas) {
    const principal = pedidoDe.get(f.itemId);
    const todas = [...(principal ? [principal] : []), ...(otrasDe.get(f.itemId) ?? [])];
    if (todas.length) ordenesDe.set(f.itemId, [...new Set(todas)]);
  }
  const ordenes = [...new Set(pedidoDe.values())];
  const todasOrdenes = [...new Set([...ordenesDe.values()].flat())];
  const hayCompartidas = [...ordenesDe.values()].some((l) => l.length > 1);
  const [clientes, lineas, notas, etiquetas, cuentasPago, usaMipos, unidades, adelantados, plantillas] = await Promise.all([
    ordenes.length ? supabase.from("ven_ordenes_clientes").select("orden_id, nombre, telefono, direccion, corregimiento, notas").in("orden_id", ordenes) : { data: [] },
    todasOrdenes.length ? supabase.from("ven_orden_lineas").select("orden_id, linea, producto, cantidad, es_servicio, sku_maestro_id").in("orden_id", todasOrdenes).order("linea") : { data: [] },
    ordenes.length ? supabase.from("ven_orden_notas").select("orden_id, texto, autor, creado_en").in("orden_id", ordenes).order("creado_en", { ascending: false }) : { data: [] },
    todasOrdenes.length ? supabase.from("ven_ordenes").select("id, etiquetas, numero, unidad_id, total, cod_esperado").in("id", todasOrdenes) : { data: [] },
    cargarCuentasPago(supabase),
    usaMiposDe(supabase, cuenta.courier),
    hayCompartidas ? supabase.from("fin_unidades").select("id, nombre") : { data: [] },
    hayCompartidas ? pagosAdelantados(supabase) : null,
    cargarPlantillasContacto(supabase),
  ]);
  const clienteDe = new Map(((clientes.data ?? []) as Record<string, unknown>[]).map((c) => [String(c.orden_id), c]));
  const productosDe = new Map<string, string[]>();
  const lineasDe = new Map<string, { nombre: string; cantidad: number; sku: string | null }[]>();
  for (const l of (lineas.data ?? []) as Record<string, unknown>[]) {
    if (l.es_servicio) continue;
    const k = String(l.orden_id);
    const cantidad = Number(l.cantidad) || 1;
    const nombre = String(l.producto ?? "").trim();
    productosDe.set(k, [...(productosDe.get(k) ?? []), `${cantidad}× ${nombre}`]);
    lineasDe.set(k, [...(lineasDe.get(k) ?? []), { nombre, cantidad, sku: (l.sku_maestro_id as string | null) ?? null }]);
  }
  // La foto de cada producto (la de Producto, en el bucket público `wms-productos`).
  const skus = [...new Set([...lineasDe.values()].flat().map((l) => l.sku).filter((x): x is string => !!x))];
  const { data: fotos } = skus.length ? await supabase.from("skus_maestros").select("id, foto_url").in("id", skus) : { data: [] };
  const fotoDe = new Map(((fotos ?? []) as { id: string; foto_url: string | null }[]).map((f) => [f.id, f.foto_url?.startsWith("https://") ? f.foto_url : null]));
  const llamadaDe = await llamadasDelDia(
    supabase,
    filas.map((f) => f.itemId),
    dia,
  );
  // La última nota PARA LA ENTREGA (28 dic 2026): los registros que deja el sistema («Levantó la espera…», «Confirmado con el cliente…») no se le muestran.
  const notaDe = new Map<string, string>();
  for (const n of (notas.data ?? []) as Record<string, unknown>[]) {
    if (notaDe.has(String(n.orden_id)) || !esNotaParaEntrega(n.texto as string | null, n.autor as string | null)) continue;
    notaDe.set(String(n.orden_id), String(n.texto ?? ""));
  }
  const ordenDe = new Map(((etiquetas.data ?? []) as Record<string, unknown>[]).map((o) => [String(o.id), o]));
  const unidadDe = new Map(((unidades.data ?? []) as { id: string; nombre: string }[]).map((u) => [u.id, u.nombre]));
  const fotoLinea = (l: { nombre: string; cantidad: number; sku: string | null }) => ({ nombre: l.nombre, cantidad: l.cantidad, foto: l.sku ? (fotoDe.get(l.sku) ?? null) : null });
  /** Los pedidos de una entrega compartida, o null con uno solo. */
  const pedidosDeEntrega = (itemId: string, tiendaFila: string | null): PedidoDeEntrega[] | null => {
    const ids = ordenesDe.get(itemId) ?? [];
    if (ids.length < 2) return null;
    return ids.map((id) => {
      const o = ordenDe.get(id);
      const unidad = o?.unidad_id ? (unidadDe.get(String(o.unidad_id)) ?? null) : null;
      const pago = adelantados?.pagados.has(id) ? "todo" : adelantados?.enEspera.has(id) ? "espera" : null;
      const monto = o ? Number(o.cod_esperado ?? o.total) : NaN;
      return {
        ordenId: id,
        numero: String(o?.numero ?? "").replace(/^#/, "") || "—",
        tiendaTitulo: tituloTienda(unidad ? unidad.replace(/\s+PAN$/i, "") : tiendaFila),
        cobrar: pago === "todo" ? 0 : Number.isFinite(monto) ? monto : null,
        pago,
        lineas: (lineasDe.get(id) ?? []).map(fotoLinea),
      };
    });
  };

  const zonaDe = new Map(((etiquetas.data ?? []) as Record<string, unknown>[]).map((o) => [String(o.id), zonaDeEtiquetas((o.etiquetas as string | null) ?? null)]));
  const { cuentas } = cuentasPago;
  const revisiones = filas.some((f) => (f.estado ?? "").toUpperCase() === "FALLIDO") ? await cargarRevisiones(supabase, dia, dia) : null;

  const pedidos: PedidoRuta[] = filas.map((f) => {
    const orden = pedidoDe.get(f.itemId) ?? null;
    const c = orden ? (clienteDe.get(orden) as Record<string, string | null> | undefined) : undefined;
    return {
      itemId: f.itemId,
      numero: (f.numero ?? "").replace(/^#/, ""),
      tienda: f.tienda,
      tiendaTitulo: tituloTienda(f.tienda),
      estado: f.estado,
      seccion: seccionDe(f.estado),
      formaPago: f.formaPago,
      porCobrar: f.porCobrar,
      prepago: f.prepago,
      cobrado: f.cobrado,
      costeEnvio: f.costeEnvio,
      comprobantes: f.comprobantes,
      propina: propinaDeFila(f) ?? 0,
      comentario: f.comentario,
      // En una entrega compartida, los productos de todos sus pedidos (el repartidor lleva todo).
      productos: (ordenesDe.get(f.itemId) ?? []).flatMap((id) => productosDe.get(id) ?? []),
      lineas: (ordenesDe.get(f.itemId) ?? []).flatMap((id) => (lineasDe.get(id) ?? []).map(fotoLinea)),
      llamada: llamadaDe.get(f.itemId) ?? null,
      cliente: c ? { nombre: c.nombre ?? null, telefono: c.telefono ?? null, direccion: c.direccion ?? null, corregimiento: c.corregimiento ?? null, notas: c.notas ?? null } : null,
      zona: orden ? (zonaDe.get(orden) ?? null) : null,
      notaEquipo: orden ? (notaDe.get(orden) ?? null) : null,
      reprogramadoPara: reprogramado.get(f.itemId) ?? null,
      formas: formasDelPedido(f.tienda, { yappy: cuentas[grupoDeTienda(f.tienda)].yappy, usaMipos }),
      grupoPago: cuentasPago.grupos.length > 1 ? grupoDeTienda(f.tienda) : null,
      pedidosEntrega: pedidosDeEntrega(f.itemId, f.tienda),
      revisionFallido:
        revisiones && (f.estado ?? "").toUpperCase() === "FALLIDO" && f.comprobantes > 0
          ? { revision: revisiones.get(f.itemId)?.revision ?? null, motivo: revisiones.get(f.itemId)?.motivo ?? null, por: revisiones.get(f.itemId)?.por ?? null }
          : null,
      precio: precioDe.get(f.itemId) ?? null,
      adelanto: adelantoDe.get(f.itemId) ?? null,
      mensaje: mensajeContacto(plantillas, {
        cliente: c?.nombre,
        delivery: cuenta.nombre.split(/\s+/)[0] || cuenta.nombre,
        tienda: tituloTienda(f.tienda),
        numero: f.numero ?? "",
        lineas: (ordenesDe.get(f.itemId) ?? []).flatMap((id) => lineasDe.get(id) ?? []),
        cobrar: f.porCobrar,
        // Con el pago sin confirmar, o en un cambio o retiro sin nada que cobrar, el mensaje no dice nada del pago.
        sinCobro: f.prepago === "espera" || f.prepago === "parte" || (!!tipoReparto(f.formaPago) && !((f.porCobrar ?? 0) > 0)),
      }),
    };
  });

  const resumen = resumenCierre(pedidos);
  // El pago del día con las mismas reglas que Control de envíos (28 dic 2026): las tarifas del delivery, compartidas, fuera de ruta y propinas.
  const pago = await pagoDelDia(supabase, cuenta, filas).catch(() => null);
  if (pago) resumen.pago = pago;
  const { data: cierre } = await supabase.from("despacho_cierres").select("id, estado, nota, enviado_en, revisado_por_nombre, revisado_en, depositos").eq("courier", cuenta.courier).eq("dia", dia).maybeSingle();
  return {
    dia,
    pedidos,
    resumen,
    cierre: cierre
      ? {
          id: cierre.id as string,
          estado: cierre.estado as CierreGuardado["estado"],
          nota: (cierre.nota as string | null) ?? null,
          enviadoEn: cierre.enviado_en as string,
          revisadoPor: (cierre.revisado_por_nombre as string | null) ?? null,
          revisadoEn: (cierre.revisado_en as string | null) ?? null,
          depositos: (cierre.depositos as CierreGuardado["depositos"]) ?? [],
        }
      : null,
    faltaMigracion: false,
  };
}

/** Lo que se le paga por el día, con las reglas de Control de envíos; el detalle se lee en el cierre («12 entregas × $3.65»). */
async function pagoDelDia(supabase: SupabaseClient, cuenta: CuentaRepartidor, filas: FilaTablero[]): Promise<ResumenCierre["pago"]> {
  const dia = filas[0]?.dia ?? null;
  const [delivery, revisiones] = await Promise.all([deliveryDeCourier(supabase, cuenta.courier), dia ? cargarRevisiones(supabase, dia, dia) : Promise.resolve(null)]);
  const renglones = resumenSemana(filasEnvio(filas, revisiones), delivery ? [delivery] : []).filter((r) => r.asignados > 0);
  const plata = (n: number) => `$${n.toFixed(2)}`;
  let monto = 0;
  let pedidos = 0;
  let propinas = 0;
  const porAprobar = { fallidos: 0, monto: 0 };
  const lineas = new Map<string, { cantidad: number; tarifa: number; total: number; texto: string }>();
  for (const r of renglones) {
    monto += r.totalOceans + r.clicksi;
    propinas += r.propinasMonday;
    porAprobar.fallidos += r.fallidosPorAprobar;
    porAprobar.monto = Math.round((porAprobar.monto + r.fallidosPorAprobar * tarifaDe("fallido", r.tarifas)) * 100) / 100;
    for (const l of r.lineas) {
      if (!l.cantidad) continue;
      pedidos += l.cantidad;
      const k = `${l.concepto}|${l.tarifa}`;
      const ya = lineas.get(k) ?? { cantidad: 0, tarifa: l.tarifa, total: 0, texto: l.texto };
      ya.cantidad += l.cantidad;
      ya.total += l.total;
      ya.texto = l.texto;
      lineas.set(k, ya);
    }
  }
  const detalle = [...lineas.entries()].map(([k, l]) =>
    k.startsWith("compartida|") ? `${l.cantidad} ${l.cantidad === 1 ? "pedido de entrega compartida" : "pedidos de entregas compartidas"} = ${plata(l.total)}` : `${l.cantidad} ${l.texto} × ${plata(l.tarifa)}`,
  );
  if (propinas > 0) detalle.push(`propinas ${plata(Math.round(propinas * 100) / 100)}`);
  const tarifas = new Set([...lineas.values()].map((l) => l.tarifa));
  return { pedidos, monto: Math.round(monto * 100) / 100, tarifa: tarifas.size === 1 && propinas === 0 ? [...tarifas][0] : null, detalle, porAprobar };
}

/** La última llamada de cada pedido en el día, con cuántas van. Si falta la migración 1003, ninguna (el panel sigue funcionando). */
async function llamadasDelDia(supabase: SupabaseClient, items: string[], dia: string): Promise<Map<string, LlamadaPedido>> {
  const mapa = new Map<string, LlamadaPedido>();
  if (!items.length) return mapa;
  const { data, error } = await supabase
    .from("despacho_llamadas")
    .select("item_id, resultado, franja, hora, volver_a, creado_en")
    .in("item_id", items.slice(0, 500))
    .eq("dia", dia)
    .order("creado_en", { ascending: false })
    .limit(2000);
  if (error) return mapa;
  for (const l of (data ?? []) as Record<string, string | null>[]) {
    const k = String(l.item_id);
    const ya = mapa.get(k);
    if (ya) {
      ya.veces++;
      continue;
    }
    if (!esResultado(l.resultado)) continue;
    mapa.set(k, { resultado: l.resultado, franja: esFranja(l.franja) ? l.franja : null, hora: l.hora ?? null, volverA: l.volver_a ?? null, en: String(l.creado_en), veces: 1 });
  }
  return mapa;
}
