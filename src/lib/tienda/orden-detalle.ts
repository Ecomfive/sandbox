// El detalle de una orden de tienda (de `ven_ordenes`: Excel de Finanzas o Shopify en vivo), para la ficha lateral de Pedidos y para su página
// (12 nov 2026). Solo lectura. Solo órdenes de tiendas del país que se pide (si no, null).

import { conciliadoCon, type ConciliadoCon } from "@/lib/conciliacion/conciliado-con";
import { novedadDeOrden, type NovedadDeOrden } from "./novedades-servientrega-datos";
import { cambiosDeOrden, type CambioVista } from "./cambios-producto-datos";
import { programadoDeOrden } from "./programados-datos";
import { pagoDeEntrega, type FilaPago, type GuiaPago } from "./pago-entrega";
import { filasMondayDe } from "./entregas-monday";
import type { SupabaseClient } from "@supabase/supabase-js";
import { conTtl } from "@/lib/cache-ttl";
import { postventaDeOrdenes, type CasoPedido } from "./postventa-tienda";
import { datosAsistente, evaluarAsistente, type Asistente } from "./asistente";
import { costosDeProductos, cuentasDelPedido, type CostoProducto, type IngresosYCostos } from "./costos";
import { hayFormaPagoEntrega, hayHoraDeShopify } from "./datos-finanzas";
import { etiquetasDe, mismaTiendaUnidad } from "./ordenes-finanzas";
import { etiquetasSugeridas } from "./etiquetas-shopify";
import { etiquetasDeGestion } from "./gestion-atc";
import { modulosQueAcreditan } from "./pago-anticipado";
import { appDeTienda } from "./shopify-app";
import { envioDeDrop, type EnvioDrop } from "./envio-drop";
import { PAIS_DE_DROP } from "@/lib/plataformas";
import { leerEnviosShopify } from "./escribir-shopify";
import { estadoDeIcomfly, type EstadoIcomfly } from "./estado-icomfly";
import { herramientaIcomfly } from "./icomfly";
import { getUsuarioActual } from "@/lib/auth";
import { veCostosDeTienda } from "@/lib/permisos/costos-tienda";
import { cargarTiendasPermitidas } from "@/lib/finanzas/cargar-tiendas-permitidas";
import { puedeVerUnidad } from "@/lib/finanzas/tiendas-permitidas";
import { telefonosDeChatPosibles } from "@/lib/crm/telefono";
import { avisoGuiaAnterior, type AvisoGuiaAnterior, type GuiaDeOtroPedido } from "./guia-anterior";
import { subtotalDeLista } from "@/lib/ventas/precio-lista";

export interface OrdenFinanzas {
  numero: string | null;
  fecha: string;
  estado_entrega: string | null;
  etiquetas: string | null;
  subtotal: number | null;
  descuento: number | null;
  envio: number | null;
  total: number | null;
  estado_pago: string | null;
  forma_pago_texto: string | null;
  transportista: string | null;
  guia: string | null;
  fecha_envio: string | null;
  fecha_devolucion: string | null;
  resultado_courier: string | null;
  motivo_cancelacion: string | null;
  origen: string | null;
  /** La hora en que se creó en Shopify (migración 0276); null en las del Excel. */
  creado_origen?: string | null;
  /** Cuándo entró al sistema. */
  creado_en?: string | null;
  /** El ciclo de la orden (migración 0956): fase y cuándo se confirmó, despachó y entregó; lo cobrado contra entrega. */
  fase?: string | null;
  confirmada_en?: string | null;
  confirmada_por?: string | null;
  despachada_en?: string | null;
  entregada_en?: string | null;
  cod_esperado?: number | null;
  cod_cobrado?: number | null;
  metodo_pago?: string | null;
  /** Cómo pagó al recibir, según el repartidor en Monday (migración 0295). */
  forma_pago_entrega?: string | null;
}

/** Un cambio registrado en la orden (`ven_orden_eventos`): de qué fase a cuál, quién y por qué. */
export interface EventoOrden {
  tipo: string;
  fase_antes: string | null;
  fase_despues: string | null;
  detalle: string | null;
  usuario: string | null;
  creado_en: string;
}

/** Lo que Monday (ciudad) o Servientrega (interior, SISCORE) tienen registrado del pedido (13 nov 2026). */
export interface EntregaOrden {
  fuente: "monday" | "siscore";
  grupo: string;
  estado: string | null;
  fecha: string | null;
  repartidor: string | null;
  causa: string | null;
  guia: string | null;
  destino?: string | null;
  visitas?: number;
  /** Cuándo se leyó por última vez (SISCORE o Monday): lo que la asesora ve es de ese momento (1 dic 2026). */
  leidoEn?: string | null;
  /** Servientrega: el rastreo de la guía, del primero al último. */
  rastreo?: { fecha: string | null; hora: string | null; estado: string }[];
}

/** La conversación de WhatsApp del cliente en el CRM (por su teléfono), con los últimos mensajes. Solo lectura. */
export interface WhatsappOrden {
  conversacionId: string;
  nombre: string | null;
  mensajes: { id: string; entrante: boolean; texto: string | null; tipo: string | null; momento: string; autor: string | null }[];
}

export interface ClienteOrdenFinanzas {
  nombre: string | null;
  telefono: string | null;
  direccion: string | null;
  corregimiento: string | null;
  notas: string | null;
  /** La provincia (Costa Rica: la que se eligió al cambiar la dirección; Shopify no la guarda aquí). */
  provincia?: string | null;
}

export interface LineaOrdenFinanzas {
  linea: number;
  producto: string | null;
  cantidad: number | null;
  precio: number | null;
  /** El precio de lista por unidad, como lo muestra Shopify (migración 1282); null si no se guardó y entonces se ve `precio`. */
  precio_lista?: number | null;
  es_servicio: boolean | null;
  sku_maestro_id?: string | null;
  skus_maestros: { codigo: string; nombre: string } | null;
  /** El costo por unidad del producto nuestro en el país (y de dónde salió), si se sabe. */
  costo?: CostoProducto | null;
}

/** Una nota del equipo en el pedido (`ven_orden_notas`, la misma tabla del portal de Finanzas). No va a Shopify. */
export interface NotaOrden {
  id: string;
  texto: string;
  autor: string | null;
  creado_en: string;
}

export interface EscrituraOrden {
  activa: boolean;
  motivo: string | null;
  sugeridas: string[];
  /** Manual ATC (24 nov 2026): puede acreditar y pasar a «Pagado» (Finanzas: edita Ventas por tienda o la Reportería de pedidos). */
  finanzas?: boolean;
  /** Solo puede hacer lo de Finanzas en este pedido (no edita Pedidos ni Confirmación de tienda). */
  soloFinanzas?: boolean;
}

export interface OtroPedidoCliente {
  id: string;
  numero: string | null;
  tienda: string | null;
  fecha: string | null;
  estadoEntrega: string | null;
  total: number | null;
}

/** La fila del pedido en el tablero de Devoluciones: lo que el asesor marca ahí («Estado asesores» y «Observaciones asesores»). */
export interface DevolucionOrden {
  itemId: string;
  repartidor: string | null;
  estado: string | null;
  asesores: string | null;
  nota: string | null;
}

export interface OrdenTienda {
  id: string;
  o: OrdenFinanzas;
  lineas: LineaOrdenFinanzas[];
  /** El subtotal como lo muestra Shopify (líneas a su precio de lista); null si no se sabe y entonces se ve `o.subtotal`. */
  subtotalLista?: number | null;
  cliente: ClienteOrdenFinanzas | null;
  /** El estado de entrega de los otros pedidos del mismo cliente. */
  anteriores: (string | null)[];
  /** Detalle de los otros pedidos del mismo cliente (número, tienda, fecha, estado y total) para abrirlos sin ir a Shopify. */
  otrosPedidos: OtroPedidoCliente[];
  /** Si este pedido aún no tiene guía y el cliente tiene guías de otros pedidos: cuáles son, para no dar una por otra (19 dic 2026). null si no hay nada que avisar. */
  avisoGuiaAnterior: AvisoGuiaAnterior | null;
  /** El pedido en el admin de Shopify (solo si llegó de Shopify y la tienda está conectada). */
  enShopify: string | null;
  /** El nombre de la tienda como está en Tiendas («Kenku»). */
  tienda: string;
  /** «Ingresos y costos» (12 nov 2026): venta, costo de los productos, fulfillment, flete y margen. null para quien tiene tiendas limitadas (la gente de
   * una tienda cliente no ve nuestro costo: 17 nov 2026). */
  cuentas: IngresosYCostos | null;
  /** Las notas del equipo, de la más vieja a la más nueva (12 nov 2026). */
  notas: NotaOrden[];
  /** Lo que pasó con la orden, del más nuevo al más viejo (13 nov 2026). */
  eventos: EventoOrden[];
  /** Lo que dicen Monday o Servientrega; null si ninguno lo tiene. */
  entrega: EntregaOrden | null;
  /** La guía de SISCORE que no entró sola en Shopify, o cuyo aviso al cliente no salió (24 nov 2026): para «Guía sin cargar». */
  guiaSinCargar?: { guia: string; motivo: string } | null;
  /** La novedad de Servientrega de su guía (1 dic 2026, migración 0382): sale en rojo con «Ya la gestioné». */
  novedadServientrega?: NovedadDeOrden | null;
  /** Para cuándo lo quiere el cliente, si está programado y esperando (30 nov 2026, migración 0376). */
  programado?: { fecha: string; dijo: string | null } | null;
  /** Los cambios, reembolsos, retiros y complementos del tablero «CAMBIOS Y REEMBOLSOS» de Monday, del más nuevo al más viejo (14 nov 2026). */
  postventa: CasoPedido[];
  /** Los pedidos de cambio de producto (#1987-C1) creados desde la ficha (2 dic 2026, migración 0384). */
  cambios?: CambioVista[];
  /** El chat de WhatsApp del cliente, si escribió a algún número del sistema. */
  whatsapp: WhatsappOrden | null;
  /** El asistente de confirmación (13 nov 2026): riesgo, dirección, transportadora y conversación, con lo registrado. */
  asistente: Asistente | null;
  /**
   * Cambiar las etiquetas en Shopify desde la ficha (19 nov 2026, etapa 1 de escribir en Shopify): `activa` si la tienda está conectada y tiene encendido
   * «Escribir en Shopify»; si no, `motivo` en palabras. `sugeridas`: las etiquetas que más usa la tienda (para agregar sin escribir).
   */
  escritura: EscrituraOrden;
  /** El pedido está marcado «Entregado» en Shopify desde el sistema (migración 0373). */
  entregadoShopify?: boolean;
  /**
   * Costa Rica despacha todo por Drop (16 dic 2026): `esDrop` dice que la tienda es de ahí (no hay Monday ni SISCORE ni «ciudad o interior» de reparto) y `envioDrop` es el
   * envío que Drop cargó en Shopify (transportadora, guía y estado), leído en vivo. `envioDropMotivo` explica por qué no hay envío cuando no se pudo leer.
   */
  esDrop?: boolean;
  envioDrop?: EnvioDrop | null;
  envioDropMotivo?: string | null;
  /** Costa Rica: el estado del pedido en iComfly (donde queda lo que marca Drop: entregado, guía…), leído en vivo con `detalle_pedido`; null si no se pudo. */
  icomfly?: EstadoIcomfly | null;
  icomflyMotivo?: string | null;
  /** La prueba del pago que traen Monday o Servientrega (`pagoDeEntrega`): pago previo, por confirmar. */
  pagoPrevio?: string | null;
  /** «Pagado por adelantado» (27 dic 2026): el asesor lo marcó con el comprobante. Sin acreditar, el pedido está en espera y no se despacha. */
  /** Con qué entrada del banco se concilió su cobro. */
  conciliado?: ConciliadoCon | null;
  pagoAdelantado?: { en: string; por: string | null; acreditadoEn: string | null } | null;
  /** Sus filas sin archivar en Devoluciones (11 dic 2026), para marcar Verificado o Rechazado desde la ficha. */
  devoluciones?: DevolucionOrden[];
  /** Esta persona puede marcarlas (modifica Devoluciones o tiene «Estado asesores»); lo comprueba de nuevo el servidor al guardar. */
  puedeVerificar?: boolean;
}

export async function cargarOrdenTienda(supabase: SupabaseClient, id: string, paisId: string): Promise<OrdenTienda | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  // Con la migración 0276, también la hora de Shopify (texto armado: se declara como `string`).
  const columnas: string = `numero, fecha, estado_entrega, etiquetas, subtotal, descuento, envio, total, estado_pago, forma_pago_texto, transportista, guia, fecha_envio, fecha_devolucion, resultado_courier, motivo_cancelacion, origen, costo_envio, costo_envio_real, fase, confirmada_en, confirmada_por, despachada_en, entregada_en, cod_esperado, cod_cobrado, metodo_pago, unidad_id, ${(await hayFormaPagoEntrega(supabase)) ? "forma_pago_entrega, " : ""}${(await hayHoraDeShopify(supabase)) ? "creado_origen, " : ""}creado_en, fin_unidades(nombre, pais_id, clase, tarifa_fulfillment)`;
  const { data: crudo } = await supabase.from("ven_ordenes").select(columnas).eq("id", id).maybeSingle();
  const o = crudo as unknown as (OrdenFinanzas & { fin_unidades: unknown; costo_envio?: number | null; costo_envio_real?: number | null }) | null;
  const unidad = (o?.fin_unidades ?? null) as { nombre: string; pais_id: string; clase: string; tarifa_fulfillment: number | null } | null;
  if (!o || !unidad || unidad.clase !== "tienda" || unidad.pais_id !== paisId) return null;
  // Solo pedidos de las tiendas de la persona (17 nov 2026): con tiendas limitadas, un pedido de otra tienda es como si no existiera.
  const permitidas = await cargarTiendasPermitidas();
  if (!puedeVerUnidad(permitidas, (o as { unidad_id?: string | null }).unidad_id ?? null)) return null;
  // Cada consulta sale apenas tiene lo que necesita (7 dic 2026, velocidad): antes esperaban en tres grupos, uno detrás de otro.
  const leyendoLineas = Promise.resolve(supabase.from("ven_orden_lineas").select("linea, producto, cantidad, precio, es_servicio, sku_maestro_id, skus_maestros(codigo, nombre)").eq("orden_id", id).order("linea"));
  // El precio de lista de cada línea (migración 1282): va aparte, y sin la columna la ficha sigue con `precio`.
  const leyendoListas = Promise.resolve(supabase.from("ven_orden_lineas").select("linea, precio_lista").eq("orden_id", id)).then(
    (r) => new Map<number, number>(r.error ? [] : (r.data ?? []).flatMap((x) => (x.precio_lista === null || x.precio_lista === undefined ? [] : [[Number(x.linea), Number(x.precio_lista)] as [number, number]]))),
  );
  const leyendoTiendas = Promise.resolve(supabase.from("tiendas").select("id, nombre, dominio, estado").eq("pais_id", paisId));
  const leyendoCliente = Promise.resolve(supabase.from("ven_ordenes_clientes").select("nombre, telefono, direccion, corregimiento, notas, provincia, telefono_clave").eq("orden_id", id).maybeSingle());
  // Los otros pedidos del mismo cliente (por su teléfono normalizado), con su detalle para verlos y abrirlos sin entrar a Shopify.
  const leyendoOtros = leyendoCliente.then(async ({ data: cliente }) => {
    const clave = (cliente as { telefono_clave?: string | null } | null)?.telefono_clave ?? null;
    const { data: otros } = clave
      ? await supabase
          .from("ven_ordenes_clientes")
          .select("orden_id, ven_ordenes(id, numero, estado_entrega, unidad_id, fecha, creado_en, total, fin_unidades(nombre))")
          .eq("telefono_clave", clave)
          .neq("orden_id", id)
          .limit(200)
      : { data: [] };
    // Con tiendas limitadas, solo los pedidos del cliente en sus tiendas: lo que compró en otra tienda no es de esa persona.
    const otrosPedidos: OtroPedidoCliente[] = (otros ?? [])
      .flatMap((x) => {
        const r = (Array.isArray(x.ven_ordenes) ? x.ven_ordenes[0] : x.ven_ordenes) as {
          id: string;
          numero: string | null;
          estado_entrega: string | null;
          unidad_id: string | null;
          fecha: string | null;
          creado_en: string | null;
          total: number | null;
          fin_unidades?: { nombre?: string | null } | { nombre?: string | null }[] | null;
        } | null;
        if (!r || !puedeVerUnidad(permitidas, r.unidad_id ?? null)) return [];
        const u = Array.isArray(r.fin_unidades) ? r.fin_unidades[0] : r.fin_unidades;
        return [
          {
            id: r.id,
            numero: r.numero ?? null,
            tienda: u?.nombre ?? null,
            fecha: r.fecha ?? r.creado_en ?? null,
            estadoEntrega: r.estado_entrega ?? null,
            total: r.total === null || r.total === undefined ? null : Number(r.total),
          },
        ];
      })
      .sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""));
    return otrosPedidos;
  });
  // Las guías de este pedido y las de los otros pedidos del cliente (los que la persona puede ver), para avisar si el bot o la asesora podrían dar una por otra. Corre a la vez que el resto.
  const leyendoGuiasDelCliente = leyendoOtros.then((otros) => leerGuiasDelCliente(supabase, id, otros));
  const tiendaDelSistema = leyendoTiendas.then(({ data }) => (data ?? []).find((t) => mismaTiendaUnidad(t.nombre as string, unidad.nombre)));
  const refDe = (t: Awaited<typeof tiendaDelSistema>) => (t ? { id: t.id as string, nombre: t.nombre as string, estado: t.estado as string } : null);
  // La gente de una tienda cliente (tiendas limitadas) no ve el costo de compra ni el margen (17 nov 2026, Hernán: «no deben ver el costo del producto»), ni quien los tiene ocultos en sus permisos.
  const quien = await getUsuarioActual();
  const sinCostos = !!permitidas || !quien || !veCostosDeTienda(quien);
  const leyendoCostos = sinCostos
    ? Promise.resolve(new Map<string, CostoProducto>())
    : leyendoLineas.then(({ data }) => costosDeProductos(supabase, ((data ?? []) as unknown as LineaOrdenFinanzas[]).map((l) => l.sku_maestro_id ?? "").filter(Boolean), paisId));
  // El chat del CRM es la bandeja de Ecomfive (de todas las tiendas y de los dropshippers): quien tiene tiendas limitadas no la ve.
  const leyendoWhatsapp = permitidas
    ? Promise.resolve(null)
    : leyendoCliente.then(({ data }) => whatsappDeCliente(supabase, (data as { telefono?: string | null } | null)?.telefono ?? null, paisId)).catch(() => null);
  const leyendoEscritura = tiendaDelSistema.then((t) => escrituraDeOrden(supabase, refDe(t), (o as { unidad_id?: string }).unidad_id ?? null, paisId, o.numero, o.etiquetas));
  const leyendoAsistente = Promise.all([leyendoCliente, leyendoOtros, leyendoWhatsapp]).then(([{ data: cliente }, otrosPedidos, whatsapp]) => {
    const unidadId = (o as { unidad_id?: string }).unidad_id ?? null;
    if (!unidadId) return null;
    return datosAsistente(supabase, unidadId, {
      fase: o.fase ?? null,
      etiquetas: o.etiquetas,
      cliente: cliente ? { nombre: cliente.nombre as string | null, telefono: cliente.telefono as string | null, direccion: cliente.direccion as string | null, corregimiento: cliente.corregimiento as string | null } : null,
      anteriores: otrosPedidos.map((p) => p.estadoEntrega),
      whatsapp: { existe: !!whatsapp, ultimoDelCliente: whatsapp?.mensajes.filter((m) => m.entrante).at(-1)?.momento ?? null },
    })
      .then(evaluarAsistente)
      .catch(() => null);
  });
  const [{ data: lineas }, { data: cliente }, { data: notas }, eventos, entrega, postventa, otrosPedidos, tiendaSistema, costos, whatsapp, guiaSinCargar, novedadServientrega, entregadoShopify, pagoPrevio, programado, cambios, escritura, asistente, devoluciones, paisFila, guiasDelCliente, pagoAdelantado, conciliado] = await Promise.all([
    leyendoLineas,
    leyendoCliente,
    supabase.from("ven_orden_notas").select("id, texto, autor, creado_en").eq("orden_id", id).order("creado_en").limit(200),
    supabase
      .from("ven_orden_eventos")
      .select("tipo, fase_antes, fase_despues, detalle, usuario, creado_en")
      .eq("orden_id", id)
      .order("creado_en", { ascending: false })
      .limit(100)
      .then((r) => (r.error ? [] : ((r.data ?? []) as EventoOrden[]))),
    entregaDeOrden(supabase, id),
    postventaDeOrdenes(supabase, [id]).then((m) => m.get(id) ?? []),
    leyendoOtros,
    tiendaDelSistema,
    leyendoCostos,
    leyendoWhatsapp,
    guiaSinCargarDeOrden(supabase, id),
    novedadDeOrden(supabase, id),
    // Sin la migración 0373, sin la marca.
    supabase.from("ven_ordenes").select("shopify_entregado_en").eq("id", id).maybeSingle().then((r) => !!r.data?.shopify_entregado_en),
    pagoPrevioDeOrden(supabase, id, Number(o.total) || 0),
    programadoDeOrden(supabase, id),
    cambiosDeOrden(supabase, id),
    leyendoEscritura,
    leyendoAsistente,
    devolucionesDeOrden(supabase, id),
    supabase.from("paises").select("codigo").eq("id", paisId).maybeSingle(),
    leyendoGuiasDelCliente,
    // Sin la columna (migración 1077) o con error, sin la marca.
    supabase
      .from("ven_ordenes")
      .select("pago_anticipado_en, pago_anticipado_por, acreditado_en")
      .eq("id", id)
      .maybeSingle()
      .then((r) => (r.data?.pago_anticipado_en ? { en: String(r.data.pago_anticipado_en), por: (r.data.pago_anticipado_por as string | null) ?? null, acreditadoEn: (r.data.acreditado_en as string | null) ?? null } : null)),
    // Lo que dice el banco solo llega a quien concilia: la asesora ya ve si está acreditado.
    quien?.modulos.includes("cobros-tiendas") ? conciliadoCon(supabase, id) : null,
  ]);
  // Costa Rica: el envío lo carga Drop y llega a Shopify; se lee en vivo (solo lectura). Un fallo no tumba la ficha.
  const esDrop = String(paisFila.data?.codigo ?? "") === PAIS_DE_DROP;
  const drop = esDrop ? await envioDropDeOrden(supabase, tiendaSistema ? { id: String(tiendaSistema.id), nombre: String(tiendaSistema.nombre) } : null, o.origen === "shopify" ? String(o.numero ?? "") : "") : null;
  const anteriores = otrosPedidos.map((p) => p.estadoEntrega);
  const dominio = (tiendaSistema?.dominio as string | null | undefined) ?? null;
  const enShopify = o.origen === "shopify" && dominio && o.numero ? `https://${dominio}/admin/orders?query=${encodeURIComponent(String(o.numero).replace(/^#/, ""))}` : null;
  // Ingresos y costos: el costo de cada producto en el país (el costo promedio de compra del producto: del país o, si no hay, de todos), el fulfillment de la unidad y el flete del pedido.
  const lineasT = (lineas ?? []) as unknown as LineaOrdenFinanzas[];
  for (const l of lineasT) l.costo = l.sku_maestro_id ? (costos.get(l.sku_maestro_id) ?? null) : null;
  const listas = await leyendoListas;
  for (const l of lineasT) l.precio_lista = listas.get(l.linea) ?? null;
  const flete = Number(o.costo_envio_real) > 0 ? Number(o.costo_envio_real) : Number(o.costo_envio) > 0 ? Number(o.costo_envio) : null;
  const cuentas = sinCostos ? null : cuentasDelPedido(
    Number(o.total) || 0,
    lineasT.map((l) => ({ skuId: l.sku_maestro_id ?? null, cantidad: Number(l.cantidad) || 0, esServicio: l.es_servicio === true })),
    costos,
    unidad.tarifa_fulfillment === null || unidad.tarifa_fulfillment === undefined ? null : Number(unidad.tarifa_fulfillment),
    flete,
  );
  const orden: OrdenFinanzas & { fin_unidades?: unknown; costo_envio?: unknown; costo_envio_real?: unknown } = { ...o };
  delete orden.fin_unidades;
  delete orden.costo_envio;
  delete orden.costo_envio_real;
  delete (orden as { unidad_id?: unknown }).unidad_id;
  const datosCliente: ClienteOrdenFinanzas & { telefono_clave?: string | null } = { ...((cliente ?? {}) as ClienteOrdenFinanzas & { telefono_clave?: string | null }) };
  delete datosCliente.telefono_clave;
  return {
    id,
    o: orden,
    lineas: lineasT,
    subtotalLista: subtotalDeLista(lineasT, o.descuento ?? null, o.subtotal ?? null),
    cliente: cliente ? (datosCliente as ClienteOrdenFinanzas) : null,
    anteriores,
    otrosPedidos,
    avisoGuiaAnterior: avisoGuiaAnterior({ fase: o.fase ?? null, guiaPropia: o.guia ?? null, tieneGuiaEnSiscore: guiasDelCliente.propias > 0, guiasDeOtros: guiasDelCliente.deOtros }),
    enShopify,
    tienda: ((tiendaSistema?.nombre as string | undefined) ?? unidad.nombre) as string,
    cuentas,
    notas: (notas ?? []) as NotaOrden[],
    eventos,
    entrega,
    guiaSinCargar,
    novedadServientrega,
    entregadoShopify,
    esDrop,
    envioDrop: drop?.envio ?? null,
    envioDropMotivo: drop?.motivo ?? null,
    icomfly: drop?.icomfly ?? null,
    icomflyMotivo: drop?.icomflyMotivo ?? null,
    pagoPrevio,
    pagoAdelantado,
    conciliado,
    programado,
    cambios,
    postventa,
    whatsapp,
    asistente,
    escritura,
    devoluciones,
  };
}

/** El envío de Drop del pedido, leído de Shopify; si no se puede, el motivo en palabras. */
async function envioDropDeOrden(
  supabase: SupabaseClient,
  tienda: { id: string; nombre: string } | null,
  numero: string,
): Promise<{ envio: EnvioDrop | null; motivo: string | null; icomfly: EstadoIcomfly | null; icomflyMotivo: string | null }> {
  if (!tienda || !numero) return { envio: null, motivo: "El pedido no viene de Shopify.", icomfly: null, icomflyMotivo: null };
  const app = await appDeTienda(tienda.nombre);
  // Shopify (el envío que cargó Drop) e iComfly (lo que marca Drop: entregado, guía…) a la vez; si uno falla, el otro se muestra igual.
  const [shopify, icomfly] = await Promise.all([
    app
      ? leerEnviosShopify(app, numero).then(
          (e) => ({ envio: envioDeDrop(e), motivo: null as string | null }),
          () => ({ envio: null, motivo: "No se pudo leer el envío en Shopify. Inténtalo de nuevo en un momento." }),
        )
      : Promise.resolve({ envio: null, motivo: `Faltan las claves de ${tienda.nombre} en Vercel.` }),
    herramientaIcomfly(supabase, tienda.id, "detalle_pedido", { identificador: numero.replace(/^#/, "") })
      .then((r) => ("error" in r ? { estado: null, motivo: "iComfly no respondió: " + r.error.slice(0, 120) } : { estado: estadoDeIcomfly(r.datos), motivo: null as string | null }))
      .catch(() => ({ estado: null, motivo: "No se pudo leer iComfly." })),
  ]);
  return { ...shopify, icomfly: icomfly.estado, icomflyMotivo: icomfly.estado ? null : (icomfly.motivo ?? "iComfly no encontró este pedido.") };
}

/** Las filas del pedido en Devoluciones, también la fila con varios pedidos que lo nombra (`otras_ordenes`, 0369). Si no se pueden leer, ninguna. */
async function devolucionesDeOrden(supabase: SupabaseClient, id: string): Promise<DevolucionOrden[]> {
  const leer = () =>
    supabase.from("mon_despachos").select("item_id, courier, estado, estado_asesores, observaciones_asesores").eq("clase", "devolucion").is("archivado_en", null).order("actualizado_monday", { ascending: false }).limit(3);
  let r = await leer().or(`orden_id.eq.${id},otras_ordenes.cs.{${id}}`);
  if (r.error && /otras_ordenes/.test(r.error.message)) r = await leer().eq("orden_id", id);
  if (r.error) return [];
  return ((r.data ?? []) as Record<string, string | null>[]).map((f) => ({
    itemId: String(f.item_id),
    repartidor: f.courier,
    estado: f.estado,
    asesores: f.estado_asesores,
    nota: f.observaciones_asesores,
  }));
}

/**
 * Lo mínimo del pedido para su chat de WhatsApp (3 dic 2026, las asesoras: «al mandar un mensaje se queda como pensando»): la tienda y el teléfono del
 * cliente, con los mismos controles que la ficha (pedido de una tienda del país y de las tiendas de la persona). Antes el chat cargaba la ficha entera
 * (~20 consultas) cada vez que se mandaba o se refrescaba.
 */
export async function pedidoParaChat(supabase: SupabaseClient, id: string, paisId: string): Promise<{ tienda: string; telefono: string | null } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const [{ data: o }, { data: cliente }, { data: tiendasPais }, permitidas] = await Promise.all([
    supabase.from("ven_ordenes").select("unidad_id, fin_unidades(nombre, pais_id, clase)").eq("id", id).maybeSingle(),
    supabase.from("ven_ordenes_clientes").select("telefono").eq("orden_id", id).maybeSingle(),
    supabase.from("tiendas").select("nombre").eq("pais_id", paisId),
    cargarTiendasPermitidas(),
  ]);
  const unidad = (o ? (Array.isArray(o.fin_unidades) ? o.fin_unidades[0] : o.fin_unidades) : null) as { nombre: string; pais_id: string; clase: string } | null;
  if (!o || !unidad || unidad.clase !== "tienda" || unidad.pais_id !== paisId) return null;
  if (!puedeVerUnidad(permitidas, (o.unidad_id as string | null) ?? null)) return null;
  const tienda = (tiendasPais ?? []).find((t) => mismaTiendaUnidad(t.nombre as string, unidad.nombre));
  return { tienda: ((tienda?.nombre as string | undefined) ?? unidad.nombre) as string, telefono: (cliente?.telefono as string | null) ?? null };
}

/** Quienes editan Pedidos o Confirmación de tienda cambian etiquetas (19 nov 2026); a los demás la ficha se las muestra sin poder tocarlas. */
export function escrituraParaPersona(orden: OrdenTienda, u: { modulos: string[]; modulosSoloLectura: string[] }): OrdenTienda {
  const edita = (ms: string[]) => ms.some((m) => u.modulos.includes(m) && !u.modulosSoloLectura.includes(m));
  const puede = edita(["tienda-pedidos", "tienda-confirmacion"]);
  const finanzas = edita(modulosQueAcreditan(!!orden.pagoAdelantado));
  // Marcar la devolución no depende de que la tienda escriba en Shopify: es del tablero (los mismos permisos que su «Estado asesores»).
  orden = { ...orden, puedeVerificar: edita(["despacho-devoluciones", "despacho-devoluciones-asesores"]) };
  if (!orden.escritura.activa) return orden;
  if (puede) return { ...orden, escritura: { ...orden.escritura, finanzas } };
  if (finanzas) return { ...orden, escritura: { ...orden.escritura, finanzas: true, soloFinanzas: true, sugeridas: [] } };
  return { ...orden, escritura: { activa: false, motivo: "Tu rol solo puede leer los pedidos.", sugeridas: [] } };
}

/** Las etiquetas de los últimos pedidos de una tienda, para sugerirlas: guardadas unos minutos (son 500 filas y cambian poco). */
const etiquetasUsadas = conTtl(
  5 * 60_000,
  (unidadId: string) => unidadId,
  async (unidadId: string, supabase: SupabaseClient) => {
    const { data, error } = await supabase.from("ven_ordenes").select("etiquetas").eq("unidad_id", unidadId).not("etiquetas", "is", null).order("fecha", { ascending: false }).limit(500);
    if (error) throw new Error("No se pudieron leer las etiquetas de la tienda.");
    return (data ?? []).map((f) => f.etiquetas as string);
  },
);

/**
 * Si se pueden cambiar las etiquetas de este pedido en Shopify (19 nov 2026) y cuáles sugerir. Sin la migración 0337, apagado. Se sugieren primero las
 * de gestión (CONFIRMADO, las zonas y la de cancelado) y después las que más usa la tienda en sus últimos 500 pedidos.
 */
export async function escrituraDeOrden(
  supabase: SupabaseClient,
  tienda: { id: string; nombre: string; estado: string } | null,
  unidadId: string | null,
  paisId: string,
  numero: string | null,
  etiquetas: string | null,
): Promise<EscrituraOrden> {
  const no = (motivo: string): EscrituraOrden => ({ activa: false, motivo, sugeridas: [] });
  if (!tienda || tienda.estado !== "conectada") return no("La tienda no está conectada a Shopify.");
  if (!numero) return no("El pedido no tiene número de Shopify.");
  const { data, error } = await supabase.from("tiendas").select("escribe_shopify").eq("id", tienda.id).maybeSingle();
  if (error || !data?.escribe_shopify) return no(`${tienda.nombre} todavía no escribe en Shopify: lo enciende un administrador en Tiendas Shopify.`);
  if (!(await appDeTienda(tienda.nombre))) return no(`Faltan las claves de ${tienda.nombre} en Vercel.`);
  const [usadas, { data: pais }] = await Promise.all([
    unidadId ? etiquetasUsadas(unidadId, supabase) : Promise.resolve([] as string[]),
    supabase.from("paises").select("codigo").eq("id", paisId).maybeSingle(),
  ]);
  const actuales = etiquetasDe(etiquetas);
  const gestion = etiquetasDeGestion(String(pais?.codigo ?? "PA"), tienda.nombre);
  const puestas = new Set(actuales.map((e) => e.toLowerCase()));
  const otras = etiquetasSugeridas(usadas.map((e) => etiquetasDe(e)), [...actuales, ...gestion], 20);
  return { activa: true, motivo: null, sugeridas: [...gestion.filter((e) => !puestas.has(e.toLowerCase())), ...otras] };
}

/** Cuántas guías tiene este pedido en SISCORE y las de los otros pedidos del cliente (los 60 más recientes). Si la lectura falla, vacío: el aviso simplemente no sale. */
async function leerGuiasDelCliente(supabase: SupabaseClient, id: string, otros: OtroPedidoCliente[]): Promise<{ propias: number; deOtros: GuiaDeOtroPedido[] }> {
  const numeroDe = new Map(otros.map((p) => [p.id, p.numero]));
  const ids = [id, ...otros.slice(0, 60).map((p) => p.id)];
  const { data, error } = await supabase.from("tienda_guias").select("guia, orden_id, estado, estado_grupo, fecha_estado, fecha_emision").in("orden_id", ids);
  if (error) return { propias: 0, deOtros: [] };
  const filas = (data ?? []) as { guia: string; orden_id: string; estado: string | null; estado_grupo: string | null; fecha_estado: string | null; fecha_emision: string | null }[];
  return {
    propias: filas.filter((f) => f.orden_id === id).length,
    deOtros: filas
      .filter((f) => f.orden_id !== id)
      .map((f) => ({ guia: String(f.guia), ordenId: f.orden_id, pedido: numeroDe.get(f.orden_id) ?? null, estado: f.estado, estadoGrupo: f.estado_grupo, fechaEstado: f.fecha_estado, fechaEmision: f.fecha_emision })),
  };
}

/** La prueba del pago del pedido según Monday o Servientrega. Si no se puede leer, null. */
async function pagoPrevioDeOrden(supabase: SupabaseClient, id: string, total: number): Promise<string | null> {
  const [m, g] = await Promise.all([
    filasMondayDe(supabase, [id], "orden_id, estado_grupo, forma_pago, monto_cobrado, comprobantes"),
    supabase.from("tienda_guias").select("guia, estado, estado_grupo").eq("orden_id", id),
  ]);
  if (m.error || g.error) return null;
  return pagoDeEntrega(total, (m.data ?? []) as unknown as FilaPago[], (g.data ?? []) as unknown as GuiaPago[]);
}

/** La guía de SISCORE del pedido que no entró sola en Shopify (o cuyo aviso no salió), con el motivo. Sin la migración 0361, null. */
async function guiaSinCargarDeOrden(supabase: SupabaseClient, id: string): Promise<{ guia: string; motivo: string } | null> {
  const { data, error } = await supabase
    .from("tienda_guias")
    .select("guia, shopify_estado, shopify_motivo")
    .eq("orden_id", id)
    .or("shopify_estado.eq.pendiente,aviso_cliente.eq.a_mano")
    .order("fecha_emision", { ascending: false })
    .limit(1);
  const g = error ? null : data?.[0];
  if (!g) return null;
  return { guia: String(g.guia), motivo: String(g.shopify_motivo ?? (g.shopify_estado === "pendiente" ? "no entró en Shopify" : "mandarle la guía al cliente a mano")) };
}

/** Lo último que tienen Monday o Servientrega del pedido (la guía manda: es de interior). Sin sus tablas, null. */
async function entregaDeOrden(supabase: SupabaseClient, id: string): Promise<EntregaOrden | null> {
  const [g, m] = await Promise.all([
    supabase.from("tienda_guias").select("guia, estado, estado_grupo, fecha_estado, fecha_emision, ultimo_motivo, visitas_sin_entregar, destino, historial, leida_en").eq("orden_id", id).order("fecha_emision", { ascending: false }).limit(1),
    // También la fila con varios pedidos que lo nombra (`otras_ordenes`, 0369); sin la migración, solo la suya.
    supabase
      .from("mon_despachos")
      .select("estado, estado_grupo, courier, causa_rechazo, fecha_despacho, fecha_entrega, actualizado_monday, leido_en")
      .or(`orden_id.eq.${id},otras_ordenes.cs.{${id}}`)
      .order("actualizado_monday", { ascending: false })
      .limit(1)
      .then((r) =>
        r.error && /otras_ordenes/.test(r.error.message)
          ? supabase.from("mon_despachos").select("estado, estado_grupo, courier, causa_rechazo, fecha_despacho, fecha_entrega, actualizado_monday").eq("orden_id", id).order("actualizado_monday", { ascending: false }).limit(1)
          : r,
      ),
  ]);
  const guia = g.error ? null : (g.data?.[0] as Record<string, unknown> | undefined);
  if (guia) {
    const historial = Array.isArray(guia.historial) ? (guia.historial as Record<string, unknown>[]) : [];
    return {
      fuente: "siscore",
      grupo: String(guia.estado_grupo),
      estado: (guia.estado as string | null) ?? null,
      fecha: (guia.fecha_estado as string | null) ?? null,
      repartidor: "Servientrega",
      causa: (guia.ultimo_motivo as string | null) ?? null,
      guia: String(guia.guia),
      destino: (guia.destino as string | null) ?? null,
      visitas: Number(guia.visitas_sin_entregar ?? 0),
      leidoEn: (guia.leida_en as string | null) ?? null,
      rastreo: historial.slice(0, 80).map((h) => ({ fecha: typeof h.fecha === "string" ? h.fecha : null, hora: typeof h.hora === "string" ? h.hora : null, estado: String(h.estado ?? "") })),
    };
  }
  const d = m.error ? null : (m.data?.[0] as Record<string, string | null> | undefined);
  if (!d) return null;
  return { fuente: "monday", grupo: String(d.estado_grupo), estado: d.estado, fecha: d.fecha_entrega ?? d.fecha_despacho, repartidor: d.courier, causa: d.causa_rechazo, guia: null, leidoEn: d.leido_en ?? null };
}

/**
 * El chat del cliente en el CRM, con sus últimos 40 mensajes. Se busca por su teléfono completo, con el país del pedido si no trae el prefijo, en las formas en que se guarda
 * ese mismo número (`telefonosDeChatPosibles`): nunca otro número que solo comparta los últimos dígitos. Sin los chats ocultos (0172), los mensajes ocultos ni las notas
 * privadas del equipo (auditoría de seguridad, 18 nov 2026).
 */
async function whatsappDeCliente(supabase: SupabaseClient, telefono: string | null, paisId: string): Promise<WhatsappOrden | null> {
  if (!telefono) return null;
  const { data: pais } = await supabase.from("paises").select("codigo").eq("id", paisId).maybeSingle();
  const posibles = telefonosDeChatPosibles(telefono, (pais?.codigo as string | null | undefined) ?? null);
  if (!posibles.length) return null;
  const { data: conv } = await supabase
    .from("whatsapp_conversaciones")
    .select("id, nombre_perfil, nombre_personalizado")
    .in("telefono", posibles)
    .is("oculta_en", null)
    .order("ultimo_mensaje_en", { ascending: false, nullsFirst: false })
    .limit(1);
  const c = conv?.[0];
  if (!c) return null;
  const { data: msgs } = await supabase
    .from("whatsapp_mensajes")
    .select("id, direccion, texto, tipo, momento, creado_en, autor_nombre")
    .eq("conversacion_id", c.id)
    .is("oculto_en", null)
    .neq("direccion", "nota")
    .order("momento", { ascending: false })
    .limit(40);
  return {
    conversacionId: String(c.id),
    nombre: ((c.nombre_personalizado as string | null) || (c.nombre_perfil as string | null)) ?? null,
    mensajes: ((msgs ?? []) as Record<string, string | null>[])
      .map((x) => ({ id: String(x.id), entrante: x.direccion === "entrante", texto: x.texto, tipo: x.tipo, momento: String(x.momento ?? x.creado_en), autor: x.autor_nombre }))
      .reverse(),
  };
}
