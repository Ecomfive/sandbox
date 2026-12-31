// Reportería de pedidos (22 dic 2026): lo que leen sus pantallas de la base, una tienda y un mes a la vez. Solo servidor; los permisos los revisa la
// página o la acción que llama. Los pedidos son los mismos de Pedidos de tienda (`ven_ordenes`); aquí se juntan con el reparto, Servientrega, el banco,
// los cambios y el costo de cada producto. Una lectura secundaria que falla deja vacío solo lo suyo.

import type { SupabaseClient } from "@supabase/supabase-js";
import { fueraRutaPorDefecto, type Tarifas } from "@/lib/despacho/control-envios";
import { etiquetaLimpia } from "@/lib/despacho/etiquetas";
import { nombreRepartidor } from "@/lib/despacho/panel-repartidor";
import { agregarPadres, cargarCatalogoCostos } from "@/lib/finanzas/cargar-hoja-costos";
import { costoEn } from "@/lib/finanzas/hoja-costos";
import { diaEnPanama } from "@/lib/dia-panama";
import { esDesintegrado, variantesPedido } from "@/lib/monday/columnas";
import { traerTodasConError, traerTodasLasFilas } from "@/lib/supabase/paginar";
import { filasMondayDe } from "@/lib/tienda/entregas-monday";
import { ajusteDePrecio } from "@/lib/despacho/otro-precio";
import { confirmadoAtc, pagoSinAcreditar } from "@/lib/tienda/gestion-atc";
import { etiquetasDe, nombreComparable, zonaDeEtiquetas } from "@/lib/tienda/ordenes-finanzas";
import { pagoConfirmado } from "@/lib/tienda/pago-anticipado";
import { pagoDeEntrega } from "@/lib/tienda/pago-entrega";
import { leerNumerosPropios } from "@/lib/wms/codigos-producto";
import { buscadorPorSku } from "@/lib/tienda/vincular-variante";
import { alertasDe } from "./alertas";
import { cicloDe } from "./ciclo";
import { cobroDe, debitoDeReembolso, type CierreRepartidor, type CobroInforme, type DebitoBanco, type DepositoBanco } from "./cobros";
import { CAMPOS_DE_COSTO } from "./editables";
import { costoProductos, reembolsadoEnShopify } from "./resumen";
import { cobrosDeMas, costoDeSalidas, salidasDe, type CobroPrefactura, type FilaReparto, type GrupoSalida, type GuiaRep } from "./salidas";
import { esEstadoSinRetiro, tiendaDeTexto } from "@/lib/wms/reembolso-sin-retiro";
import type { CasoRep, LineaRep, ManualRep, ObservacionRep, PedidoRep } from "./tipos";
import type { GuiaRepetida } from "./prefactura";

export const SIN_MIGRACION = "Falta correr la migración 1077 (Reportería de pedidos) en Supabase: no hay observaciones, acreditación con banco ni cierre del mes.";

const MANUALES =
  "motivo_cancelacion, delivery, forma_pago_texto, mes_gestion, monto_pagado_delivery, monto_envio, monto_envio_se, fecha_devolucion_texto, cambio_monto, cambio_forma_pago, cambio_envio, facturado, factura_numero, bloque_facturado";
const BASE = `id, numero, fecha, total, subtotal, envio, estado_pago, estado_entrega, etiquetas, fase, confirmada_en, despachada_en, entregada_en, fecha_envio, fecha_devolucion, costo_envio, cod_esperado, cod_cobrado, ${MANUALES}`;
const NUEVAS = "acreditado_en, acreditado_banco, acreditado_referencia, pago_anticipado_en, pago_anticipado_por, cierre_mes";
const CLIENTE = "ven_ordenes_clientes(nombre, telefono, direccion, corregimiento, provincia, notas)";
const LINEAS = "linea, producto, sku, sku_maestro_id, cantidad, precio, es_servicio";

type Fila = Record<string, unknown>;
const num = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));
const txt = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));
const dia = (v: unknown) => (typeof v === "string" && v ? (v.length > 10 ? diaEnPanama(v) : v.slice(0, 10)) : null);
const uno = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? (v[0] ?? null) : (v ?? null));

/** Una consulta con `.in(…)` de a 150 valores y 8 a la vez; vacía si la tabla no existe. */
async function enTandas(valores: string[], consulta: (tanda: string[]) => PromiseLike<{ data: unknown[] | null; error: unknown }>, alFallar?: () => void): Promise<Fila[]> {
  const unicos = [...new Set(valores.filter(Boolean))];
  const tandas: string[][] = [];
  for (let i = 0; i < unicos.length; i += 150) tandas.push(unicos.slice(i, i + 150));
  const filas: Fila[] = [];
  for (let i = 0; i < tandas.length; i += 8) {
    const rs = await Promise.all(tandas.slice(i, i + 8).map((t) => Promise.resolve(consulta(t)).catch(() => ({ data: null, error: true }))));
    for (const r of rs) {
      if (r.error) alFallar?.();
      else filas.push(...((r.data ?? []) as Fila[]));
    }
  }
  return filas;
}

function agrupar<T extends Fila>(filas: readonly T[], clave: string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const f of filas) {
    const k = f[clave];
    if (typeof k === "string") m.set(k, [...(m.get(k) ?? []), f]);
  }
  return m;
}

const LINEA_BANCO = "conc_lineas!linea_id(fecha, referencia, fin_cuentas(nombre))";
const deposito = (par: Fila): DepositoBanco | null => {
  const l = uno(par.conc_lineas as Fila | Fila[] | null);
  if (!l?.fecha) return null;
  return { fecha: String(l.fecha).slice(0, 10), banco: txt(uno(l.fin_cuentas as Fila | Fila[] | null)?.nombre), referencia: txt(l.referencia) };
};

/** El número de pedido sin símbolos ni mayúsculas, para unir un registro de Defectuosos con su pedido. */
const llaveSinRetiro = (numero: string) => numero.replace(/[^0-9a-z]/gi, "").toLowerCase();

const CASO_CERRADO = /HECHO|LISTO|PAGAD|REALIZAD|CERRAD|CANCELAD|ANULAD|RECHAZAD|NO SE RETIRA/i;

/** Las tarifas de cada repartidor, por el nombre con que sale en el reparto. */
async function leerTarifas(supabase: SupabaseClient): Promise<Map<string, Tarifas>> {
  const { data } = await supabase.from("despacho_deliverys").select("couriers, tarifa_entrega, tarifa_cambio");
  const m = new Map<string, Tarifas>();
  for (const d of data ?? []) for (const c of (d.couriers as string[] | null) ?? []) m.set(nombreRepartidor(c), { entrega: Number(d.tarifa_entrega), cambio: Number(d.tarifa_cambio), fueraRuta: fueraRutaPorDefecto(Number(d.tarifa_entrega)) });
  return m;
}

export interface MesReporteria {
  pedidos: PedidoRep[];
  faltaMigracion: boolean;
  /** Alguna lectura secundaria falló: lo que se ve puede no ser todo, y con esto no se cierra un mes. */
  incompleto: boolean;
}

/** Los pedidos de una tienda en un mes (AAAA-MM), en orden consecutivo, del más nuevo al más viejo. */
export async function cargarMes(supabase: SupabaseClient, tienda: { id: string; nombre: string }, mes: string, hoy: string): Promise<MesReporteria> {
  const leer = (cols: string) =>
    traerTodasLasFilas<Fila>((d, h) => supabase.from("ven_ordenes").select(cols).eq("unidad_id", tienda.id).eq("periodo", `${mes}-01`).order("id").range(d, h) as unknown as PromiseLike<{ data: Fila[] | null; error: unknown }>);
  let faltaMigracion = false;
  let incompleto = false;
  const varias = (valores: string[], consulta: Parameters<typeof enTandas>[1]) => enTandas(valores, consulta, () => (incompleto = true));
  let ordenes: Fila[];
  try {
    ordenes = await leer(`${BASE}, ${NUEVAS}, ven_orden_lineas(${LINEAS}, cantidad_vigente), ${CLIENTE}`);
  } catch (e) {
    // Solo si faltan las columnas nuevas; un fallo pasajero no se confunde con la migración.
    if (!/acreditado|anticipado|cierre_mes|cantidad_vigente/.test(String((e as { message?: string })?.message ?? ""))) throw e;
    faltaMigracion = true;
    ordenes = await leer(`${BASE}, ven_orden_lineas(${LINEAS}), ${CLIENTE}`);
  }
  if (!ordenes.length) return { pedidos: [], faltaMigracion, incompleto };

  const ids = ordenes.map((o) => o.id as string);
  const numeros = ordenes.flatMap((o) => variantesPedido(String(o.numero)));
  const inicio = `${mes}-01`;
  const [tarifas, monday, guiasDb, postventa, paresOrden, abiertas, volvieron, informesDb, catalogo] = await Promise.all([
    leerTarifas(supabase).catch(() => new Map<string, Tarifas>()),
    varias(ids, (t) => filasMondayDe(supabase, t, "item_id, orden_id, courier, estado, estado_grupo, fecha_despacho, fecha_entrega, forma_pago, monto_cobrado, comprobantes, causa_rechazo, estado_asesores, actualizado_monday, precio_estado, precio_orden_id, precio_original, precio_aprobado, precio_motivo, precio_resuelto_en")),
    varias(ids, (t) => supabase.from("tienda_guias").select("guia, orden_id, numero_pedido, estado, estado_grupo, fecha_emision, fecha_estado, servicio, proceso, ultimo_motivo").in("orden_id", t)),
    varias(ids, (t) => supabase.from("mon_postventa").select("item_id, orden_id, tipos, estado, grupo, retirar, enviar, reembolso, reembolso_texto, motivo, fecha, creado_monday, archivado_en").in("orden_id", t)),
    varias(ids, (t) => supabase.from("conc_pares").select(`orden_id, ${LINEA_BANCO}`).eq("estado", "confirmado").eq("clase", "orden").eq("orden_fuente", "ven_ordenes").in("orden_id", t)),
    faltaMigracion ? Promise.resolve([] as Fila[]) : varias(ids, (t) => supabase.from("rep_observaciones").select("orden_id").is("resuelta_en", null).in("orden_id", t)),
    varias(ids, (t) => supabase.from("despacho_pistoleo").select("orden_id").in("tipo", ["devolucion_servientrega", "devolucion_delivery"]).is("anulado_en", null).in("orden_id", t)),
    varias(numeros, (t) => supabase.from("conc_fuentes_cobro").select("id, fuente, fecha, referencia, lote, orden, tienda, monto_bruto").in("fuente", ["yappy", "mipos"]).eq("anulada", false).gte("fecha", inicio).in("orden", t)),
    cargarCatalogoCostos(supabase).catch(() => {
      incompleto = true;
      return null;
    }),
  ]);

  // Lo que sale de las guías: su cobro en el informe de Servientrega y lo que cobra la prefactura.
  const guias = guiasDb.map((g) => String(g.guia));
  const [informesSe, prefacturaDb] = await Promise.all([
    varias(guias, (t) => supabase.from("conc_fuentes_cobro").select("id, fuente, fecha, referencia, lote, orden, tienda, monto_bruto").eq("fuente", "servientrega").eq("anulada", false).in("referencia", t)),
    faltaMigracion ? Promise.resolve([] as Fila[]) : varias(guias, (t) => supabase.from("rep_prefactura").select("guia, fecha, concepto, valor").in("guia", t)),
  ]);
  const cobrosDb = [...informesDb, ...informesSe];
  const montosReembolso = [...new Set(postventa.filter((c) => ((c.tipos as string[] | null) ?? []).includes("reembolso") && Number(c.reembolso) > 0).map((c) => String(-Number(c.reembolso))))];
  const couriers = [...new Set(monday.map((m) => nombreRepartidor(m.courier as string | null)).filter(Boolean))];
  const [paresCobro, cierresDb, debitosDb] = await Promise.all([
    varias(cobrosDb.map((c) => String(c.id)), (t) => supabase.from("conc_pares").select(`cobro_id, ${LINEA_BANCO}`).eq("estado", "confirmado").eq("clase", "cobro").in("cobro_id", t)),
    couriers.length ? varias(["x"], () => supabase.from("despacho_cierres").select("courier, dia, estado, depositos").gte("dia", inicio).limit(5000)) : Promise.resolve([] as Fila[]),
    varias(montosReembolso, (t) => supabase.from("conc_lineas").select("fecha, monto, referencia, fin_cuentas(nombre)").in("monto", t).gte("fecha", inicio)),
  ]);

  // Los productos: los de las líneas unidas y, para las que no, el catálogo entero (el SKU de la tienda es «N.º/CÓDIGO»).
  const todas = ordenes.flatMap((o) => (o.ven_orden_lineas as Fila[] | null) ?? []);
  const sueltas = todas.some((l) => !l.es_servicio && !l.sku_maestro_id && l.sku);
  const productos = sueltas
    ? ((await traerTodasConError<Fila>((d, h) => supabase.from("skus_maestros").select("id, codigo, numero, nombre, padre_id").order("id").range(d, h))).data ?? [])
    : await varias(todas.map((l) => String(l.sku_maestro_id ?? "")), (t) => supabase.from("skus_maestros").select("id, codigo, numero, nombre, padre_id").in("id", t));
  const productoDe = new Map(productos.map((p) => [String(p.id), p]));
  const propios = sueltas ? await leerNumerosPropios(supabase) : new Map<string, number>();
  const porSku = sueltas ? buscadorPorSku(productos.map((p) => ({ id: String(p.id), codigo: String(p.codigo ?? ""), numero: num(p.numero), padreId: txt(p.padre_id), numeroPropio: propios.get(String(p.id)) ?? null }))) : () => null;
  const skuDe = (l: Fila) => (l.es_servicio ? null : (txt(l.sku_maestro_id) ?? porSku(txt(l.sku))));
  if (catalogo) await agregarPadres(supabase, catalogo, todas.map(skuDe).filter((x): x is string => !!x)).catch(() => undefined);

  const mondayDe = agrupar(monday, "orden_id");
  const guiasDe = agrupar(guiasDb, "orden_id");
  const casosDe = agrupar(postventa, "orden_id");
  // Los reembolsos sin retiro registrados a mano en Defectuosos (por pedido, de esta tienda). Sin la migración 1210 no marca nada.
  const tiendaRep = tiendaDeTexto(tienda.nombre);
  const sinRetiroManual = new Set<string>(
    tiendaRep
      ? (await varias(numeros, (t) => supabase.from("wms_diferencias").select("pedido").eq("origen", "reembolso_sin_retiro").eq("tienda", tiendaRep).is("anulado_en", null).in("pedido", t))).map((r) => llaveSinRetiro(String(r.pedido)))
      : [],
  );
  const parDeOrden = new Map(paresOrden.map((p) => [String(p.orden_id), deposito(p)]));
  const parDeCobro = new Map(paresCobro.map((p) => [String(p.cobro_id), deposito(p)]));
  const abiertasDe = new Map<string, number>();
  for (const o of abiertas) abiertasDe.set(String(o.orden_id), (abiertasDe.get(String(o.orden_id)) ?? 0) + 1);
  const recibidos = new Set(volvieron.map((v) => String(v.orden_id)));
  // El cierre trae un depósito por tienda; aquí solo vale el de esta.
  const montoDeCierre = (v: unknown) => {
    const d = Array.isArray(v) ? (v as { tienda?: string; monto?: number }[]).find((x) => nombreComparable(String(x.tienda ?? "")).includes(nombreComparable(tienda.nombre))) : undefined;
    return d ? num(d.monto) : null;
  };
  const cierreDe = new Map(cierresDb.map((c) => [`${nombreRepartidor(c.courier as string)}|${String(c.dia).slice(0, 10)}`, { estado: c.estado as CierreRepartidor["estado"], monto: montoDeCierre(c.depositos) }]));
  const prefacturaDe = agrupar(prefacturaDb, "guia");
  const debitos: DebitoBanco[] = debitosDb.map((d) => ({ fecha: String(d.fecha).slice(0, 10), monto: Number(d.monto), banco: txt(uno(d.fin_cuentas as Fila | Fila[] | null)?.nombre), referencia: txt(d.referencia) }));
  const informe = (c: Fila): CobroInforme => ({
    fuente: c.fuente as CobroInforme["fuente"],
    referencia: txt(c.referencia),
    lote: txt(c.lote),
    fecha: String(c.fecha).slice(0, 10),
    monto: Number(c.monto_bruto),
    deposito: parDeCobro.get(String(c.id)) ?? null,
  });
  const nombreTienda = nombreComparable(tienda.nombre);
  // El informe de Yappy o MiPOS sin tienda vale para todas; con otra tienda, no es de este pedido.
  const deEstaTienda = (c: Fila) => !c.tienda || nombreComparable(String(c.tienda)).includes(nombreTienda);

  const pedidos = ordenes.map((o): PedidoRep => {
    const id = o.id as string;
    const fecha = String(o.fecha).slice(0, 10);
    const etiquetas = etiquetasDe(txt(o.etiquetas));
    const cliente = uno(o.ven_ordenes_clientes as Fila | Fila[] | null) ?? {};
    const filasM = mondayDe.get(id) ?? [];
    const reparto: FilaReparto[] = filasM.map((m) => ({
      itemId: String(m.item_id),
      courier: etiquetaLimpia("courier", txt(m.courier)),
      estado: txt(m.estado),
      grupo: String(m.estado_grupo),
      fecha: dia(m.fecha_entrega ?? m.fecha_despacho),
      formaPago: txt(m.forma_pago),
      montoCobrado: num(m.monto_cobrado),
      comprobantes: ((m.comprobantes as string[] | null) ?? []).length,
      causa: txt(m.causa_rechazo),
    }));
    const guiasP: GuiaRep[] = (guiasDe.get(id) ?? []).map((g) => ({
      guia: String(g.guia),
      numeroPedido: txt(g.numero_pedido),
      estado: txt(g.estado),
      grupo: g.estado_grupo as GrupoSalida,
      emision: dia(g.fecha_emision),
      fechaEstado: dia(g.fecha_estado),
      servicio: txt(g.servicio),
      proceso: txt(g.proceso),
      motivo: txt(g.ultimo_motivo),
    }));
    const prefactura: CobroPrefactura[] = guiasP.flatMap((g) => (prefacturaDe.get(g.guia) ?? []).map((c) => ({ guia: g.guia, fecha: dia(c.fecha), concepto: txt(c.concepto), valor: Number(c.valor) })));
    const salidas = salidasDe(reparto, guiasP, prefactura, tarifas);
    const variantes = new Set(variantesPedido(String(o.numero)));
    const informes = cobrosDb.filter((c) => (c.fuente === "servientrega" ? guiasP.some((g) => g.guia === c.referencia) : variantes.has(String(c.orden)) && deEstaTienda(c))).map(informe);
    const estado = String(o.estado_entrega);
    const totalShopify = Number(o.total ?? 0);
    const reembolsadoShopify = reembolsadoEnShopify({ estadoPago: txt(o.estado_pago), subtotal: Number(o.subtotal ?? 0), envio: Number(o.envio ?? 0), total: totalShopify });
    // «El cliente dice otro precio» (29 dic 2026, Ficha A4): la venta es el monto que aprobó atención al cliente; el original, la diferencia y el motivo quedan aparte.
    const precioChat = ajusteDePrecio(filasM, id);
    const total = precioChat ? Math.max(0, Math.round((totalShopify - precioChat.diferencia) * 100) / 100) : totalShopify;
    const entregada = reparto.filter((f) => f.grupo === "entregado").sort((a, b) => (b.fecha ?? "").localeCompare(a.fecha ?? ""))[0] ?? null;
    const acreditado = !!o.acreditado_en || pagoConfirmado({ estado_pago: o.estado_pago, pago_anticipado_en: o.pago_anticipado_en, acreditado_en: o.acreditado_en, etiquetas });
    const cierre = entregada?.fecha ? (cierreDe.get(`${nombreRepartidor(entregada.courier)}|${entregada.fecha}`) ?? null) : null;
    const cobro = cobroDe({
      estado,
      total,
      formaPago: txt(o.forma_pago_texto),
      acreditado,
      acreditadoEn: dia(o.acreditado_en),
      acreditadoBanco: txt(o.acreditado_banco),
      acreditadoReferencia: txt(o.acreditado_referencia),
      anticipado: !!o.pago_anticipado_en,
      pagoReportado:
        pagoSinAcreditar(etiquetas) ||
        !!pagoDeEntrega(
          total,
          filasM.map((m) => ({ estado_grupo: String(m.estado_grupo), forma_pago: txt(m.forma_pago), monto_cobrado: num(m.monto_cobrado), comprobantes: (m.comprobantes as string[] | null) ?? null })),
          guiasP.map((g) => ({ guia: g.guia, estado: g.estado, estado_grupo: g.grupo })),
        ),
      reparto,
      guias: guiasP,
      informes,
      depositoDirecto: parDeOrden.get(id) ?? null,
      cierre,
    });
    const casos: CasoRep[] = (casosDe.get(id) ?? []).map((c) => {
      const tipos = (c.tipos as string[] | null) ?? [];
      const desde = dia(c.fecha) ?? dia(c.creado_monday);
      const reembolso = num(c.reembolso);
      const debito = tipos.includes("reembolso") ? debitoDeReembolso({ monto: reembolso, desde }, debitos) : null;
      return {
        id: String(c.item_id),
        tipos,
        estado: txt(c.estado),
        motivo: txt(c.motivo),
        abierto: !c.archivado_en && !CASO_CERRADO.test(`${c.estado ?? ""} ${c.grupo ?? ""}`),
        detalle: [c.retirar && `Retirar: ${c.retirar}`, c.enviar && `Enviar: ${c.enviar}`, !reembolso && c.reembolso_texto, c.motivo].filter(Boolean).join(" · ").slice(0, 300) || null,
        reembolso,
        desde,
        debito: debito ? { fecha: debito.fecha, banco: debito.banco, referencia: debito.referencia } : null,
      };
    });
    const lineas: LineaRep[] = [...((o.ven_orden_lineas as Fila[] | null) ?? [])]
      .sort((a, b) => Number(a.linea) - Number(b.linea))
      .map((l) => {
        const skuId = skuDe(l);
        const p = skuId ? productoDe.get(skuId) : undefined;
        const costo = skuId && catalogo ? costoEn(catalogo, skuId, fecha) : null;
        return {
          producto: String(l.producto ?? ""),
          nombreSistema: txt(p?.nombre),
          codigo: txt(p?.codigo),
          sku: txt(l.sku),
          skuId,
          pedida: Number(l.cantidad ?? 0),
          vigente: l.cantidad_vigente === null || l.cantidad_vigente === undefined ? Number(l.cantidad ?? 0) : Number(l.cantidad_vigente),
          servicio: l.es_servicio === true,
          costoUnitario: costo === null ? null : Math.round(costo * 10_000) / 10_000,
          precio: num(l.precio),
        };
      });
    const movimientos = [...salidas.map((s) => s.fecha), ...guiasP.map((g) => g.fechaEstado), ...filasM.map((m) => dia(m.actualizado_monday)), dia(o.despachada_en)].filter((x): x is string => !!x).sort();
    const delInforme = informes.filter((i) => i.fuente === "servientrega");
    // Un pago en el informe manda; en ciudad, lo que el repartidor dice que cobró en efectivo.
    const cobrado = delInforme.length === 1 ? delInforme[0].monto : entregada && /EFECTIVO/i.test(entregada.formaPago ?? "") ? entregada.montoCobrado : null;
    const manual = Object.fromEntries(
      MANUALES.split(", ").map((k) => [k, k === "facturado" ? o[k] === true : /^(monto_|cambio_monto|cambio_envio)/.test(k) ? num(o[k]) : txt(o[k])]),
    ) as unknown as ManualRep;
    const aMano = (manual.monto_envio ?? 0) + (manual.monto_envio_se ?? 0);
    // Un reembolso sin retiro no espera devolución: el cliente se queda el producto.
    const sinRetiro = (casosDe.get(id) ?? []).some((c) => esEstadoSinRetiro(txt(c.estado))) || sinRetiroManual.has(llaveSinRetiro(String(o.numero)));
    const recibida = sinRetiro || recibidos.has(id) || guiasP.some((g) => g.grupo === "devuelto") || filasM.some((m) => esDesintegrado(txt(m.estado_asesores)) || /VERIFICAD/i.test(String(m.estado_asesores ?? "")));
    const confirmado = confirmadoAtc(etiquetas) || !!o.confirmada_en;
    const observaciones = abiertasDe.get(id) ?? 0;
    const ciclo = cicloDe({ estado, confirmado, cierreMes: txt(o.cierre_mes), devolucionRecibida: recibida, casosAbiertos: casos.filter((c) => c.abierto).length, salidas, cobro });
    return {
      id,
      numero: String(o.numero),
      fecha,
      cliente: txt(cliente.nombre),
      telefono: txt(cliente.telefono),
      provincia: txt(cliente.provincia),
      corregimiento: txt(cliente.corregimiento),
      direccion: txt(cliente.direccion),
      notas: txt(cliente.notas),
      zona: zonaDeEtiquetas(txt(o.etiquetas)),
      etiquetas,
      estado,
      estadoShopify: txt(o.estado_pago),
      total,
      precioChat,
      reembolsadoShopify,
      confirmadaEn: dia(o.confirmada_en),
      despachadaEn: dia(o.despachada_en ?? o.fecha_envio),
      entregadaEn: dia(o.entregada_en),
      devueltaEn: dia(o.fecha_devolucion),
      anticipadoPor: o.pago_anticipado_en ? (txt(o.pago_anticipado_por) ?? "—") : null,
      cierreMes: txt(o.cierre_mes),
      facturado: o.facturado === true,
      lineas,
      salidas,
      // Lo escrito a mano manda sobre la tarifa y la prefactura.
      costoEnvios: aMano > 0 ? aMano : costoDeSalidas(salidas),
      cobrosDeMas: cobrosDeMas(salidas, prefactura),
      casos,
      sinRetiro,
      cobro,
      ciclo,
      // Un pedido que ya entró a un cierre no se vuelve a revisar.
      alertas: o.cierre_mes
        ? observaciones > 0
          ? ["observacion"]
          : []
        : alertasDe(
            {
              estado,
              fecha,
              confirmado,
              entregadaEn: dia(o.entregada_en) ?? salidas.filter((s) => s.grupo === "entregado").at(-1)?.fecha ?? null,
              porCobrar: cobro.estado === "por_acreditar" || cobro.estado === "en_banco",
              esperaInforme: cobro.origen === "servientrega" && !delInforme.length,
              total,
              reembolsado: reembolsadoShopify,
              cobrado,
              // El mismo informe cargado dos veces no son dos cobros: se cuentan las referencias distintas.
              cobros: new Set(informes.map((i) => `${i.fuente}|${i.referencia}`)).size,
              sinCosto: costoProductos({ estado, lineas }) === null,
              conSalidas: salidas.length > 0,
              movidoEn: movimientos.at(-1) ?? null,
              contradice: ciclo.grupo === "revisar",
              observaciones,
            },
            hoy,
          ),
      manual,
      cierreMonto: cobro.origen === "cierre" ? (cierre?.monto ?? null) : null,
      observacionesAbiertas: observaciones,
    };
  });
  const cifra = (n: string) => Number(/(\d+)$/.exec(n)?.[1] ?? 0);
  return { pedidos: pedidos.sort((a, b) => cifra(b.numero) - cifra(a.numero) || b.fecha.localeCompare(a.fecha)), faltaMigracion, incompleto };
}

/** Sin costos ni márgenes, para quien no los ve: no se mandan al navegador. */
export const sinCostos = (pedidos: PedidoRep[]): PedidoRep[] =>
  pedidos.map((p) => ({ ...p, costoEnvios: null, manual: { ...p.manual, monto_envio: null, monto_envio_se: null }, alertas: p.alertas.filter((a) => a !== "sin_costo"), lineas: p.lineas.map((l) => ({ ...l, costoUnitario: null })), salidas: p.salidas.map((s) => ({ ...s, costo: null, fuente: null })) }));

/** Cómo quedó la última prefactura cargada: cuántas de sus guías son de un pedido y cuántas no. Null si no hay ninguna. */
export async function ultimaPrefactura(supabase: SupabaseClient): Promise<{ archivo: string; cuando: string; guias: number; conPedido: number } | null> {
  const { data: c } = await supabase.from("rep_cargas").select("id, archivo, subido_en").eq("tipo", "prefactura").order("subido_en", { ascending: false }).limit(1).maybeSingle();
  if (!c) return null;
  const { data: filas } = await traerTodasConError<{ guia: string }>((d, h) => supabase.from("rep_prefactura").select("guia").eq("carga_id", c.id).order("id").range(d, h));
  const guias = [...new Set((filas ?? []).map((f) => f.guia))];
  const con = await enTandas(guias, (t) => supabase.from("tienda_guias").select("guia").not("orden_id", "is", null).in("guia", t));
  return { archivo: String(c.archivo), cuando: String(c.subido_en), guias: guias.length, conPedido: new Set(con.map((g) => String(g.guia))).size };
}

/** Las guías que Servientrega cobró en dos prefacturas, de las últimas cargas. */
export async function guiasCobradasDosVeces(supabase: SupabaseClient): Promise<(GuiaRepetida & { archivo: string })[]> {
  const { data } = await supabase.from("rep_cargas").select("archivo, repetidas, subido_en").eq("tipo", "prefactura").order("subido_en", { ascending: false }).limit(12);
  const vistas = new Set<string>();
  return (data ?? []).flatMap((c) =>
    ((c.repetidas ?? []) as GuiaRepetida[]).flatMap((r) => {
      const k = [r.guia, ...[r.antes, String(c.archivo)].sort()].join("|");
      if (vistas.has(k)) return [];
      vistas.add(k);
      return [{ ...r, archivo: String(c.archivo) }];
    }),
  );
}

const COLS_OBS = "id, orden_id, sobre, responsable, texto, creado_por_nombre, creado_en, respuesta, respondida_por_nombre, respondida_en, resuelta_en, ven_ordenes!inner(numero, unidad_id, fin_unidades(nombre))";
const observacion = (o: Fila): ObservacionRep => {
  const orden = uno(o.ven_ordenes as Fila | Fila[] | null);
  return {
    id: String(o.id),
    ordenId: String(o.orden_id),
    numero: String(orden?.numero ?? ""),
    tienda: txt(uno(orden?.fin_unidades as Fila | Fila[] | null)?.nombre),
    sobre: o.sobre as ObservacionRep["sobre"],
    responsable: String(o.responsable),
    texto: String(o.texto),
    creadoPor: txt(o.creado_por_nombre),
    creadoEn: String(o.creado_en),
    respuesta: txt(o.respuesta),
    respondidaPor: txt(o.respondida_por_nombre),
    respondidaEn: txt(o.respondida_en),
    resueltaEn: txt(o.resuelta_en),
  };
};

/** Las observaciones sin resolver de esas tiendas, de la más vieja a la más nueva; con `responsable`, solo las suyas y sin contestar. */
export async function observacionesAbiertas(supabase: SupabaseClient, unidades: string[] | null, responsable?: "atc" | "despacho"): Promise<ObservacionRep[]> {
  if (unidades && !unidades.length) return [];
  let q = supabase.from("rep_observaciones").select(COLS_OBS).is("resuelta_en", null).order("creado_en").limit(500);
  if (unidades) q = q.in("ven_ordenes.unidad_id", unidades);
  if (responsable) q = q.eq("responsable", responsable).is("respondida_en", null);
  const { data, error } = await q;
  if (error) console.error("observaciones abiertas", error.message);
  return error ? [] : ((data ?? []) as unknown as Fila[]).map(observacion);
}

/** Todas las observaciones de un pedido, de la más nueva a la más vieja. */
export async function observacionesDe(supabase: SupabaseClient, ordenId: string): Promise<ObservacionRep[]> {
  const { data, error } = await supabase.from("rep_observaciones").select(COLS_OBS).eq("orden_id", ordenId).order("creado_en", { ascending: false });
  return error ? [] : ((data ?? []) as unknown as Fila[]).map(observacion);
}

export interface CambioRep {
  id: string;
  ordenId: string;
  numero: string;
  campo: string;
  antes: string | null;
  despues: string | null;
  motivo: string | null;
  quien: string | null;
  autorizo: string | null;
  cuando: string;
}

/** Los cambios a mano, del más nuevo al más viejo: de un pedido o de toda una tienda. */
export async function cambiosAMano(supabase: SupabaseClient, de: { ordenId: string } | { unidadId: string }, limite = 200): Promise<CambioRep[]> {
  const leer = (extra: string) => {
    const cols: string = `id, orden_id, campo, antes, despues, usuario_nombre, creado_en${extra}, ven_ordenes!inner(numero, unidad_id)`;
    const q = supabase.from("ven_orden_ediciones").select(cols).order("creado_en", { ascending: false }).limit(limite);
    return "ordenId" in de ? q.eq("orden_id", de.ordenId) : q.eq("ven_ordenes.unidad_id", de.unidadId);
  };
  let r = await leer(", motivo, autorizado_por");
  if (r.error) r = await leer("");
  return ((r.data ?? []) as unknown as Fila[]).map((m) => ({
    id: String(m.id),
    ordenId: String(m.orden_id),
    numero: String(uno(m.ven_ordenes as Fila | Fila[] | null)?.numero ?? ""),
    campo: String(m.campo),
    antes: txt(m.antes),
    despues: txt(m.despues),
    motivo: txt(m.motivo),
    quien: txt(m.usuario_nombre),
    autorizo: txt(m.autorizado_por),
    cuando: String(m.creado_en),
  }));
}

/** Los cambios a mano sin los del costo del envío. */
export const sinCambiosDeCosto = <T extends { campo: string }>(xs: readonly T[]): T[] => xs.filter((x) => !CAMPOS_DE_COSTO.has(x.campo));

export interface AutorizacionRep {
  id: string;
  ordenId: string;
  numero: string;
  campo: string;
  antes: string | null;
  valor: string | null;
  motivo: string;
  quien: string | null;
  cuando: string;
}

/** Los cambios de pedidos cerrados que esperan a Administración. */
export async function autorizacionesPendientes(supabase: SupabaseClient, unidadId: string): Promise<AutorizacionRep[]> {
  const { data, error } = await supabase
    .from("rep_autorizaciones")
    .select("id, orden_id, campo, antes, valor, motivo, pedido_por_nombre, pedido_en, ven_ordenes!inner(numero, unidad_id)")
    .eq("estado", "pendiente")
    .eq("ven_ordenes.unidad_id", unidadId)
    .order("pedido_en");
  return error
    ? []
    : ((data ?? []) as unknown as Fila[]).map((a) => ({
        id: String(a.id),
        ordenId: String(a.orden_id),
        numero: String(uno(a.ven_ordenes as Fila | Fila[] | null)?.numero ?? ""),
        campo: String(a.campo),
        antes: txt(a.antes),
        valor: a.valor === null || a.valor === undefined || a.valor === "" ? null : typeof a.valor === "boolean" ? (a.valor ? "Sí" : "No") : String(a.valor),
        motivo: String(a.motivo),
        quien: txt(a.pedido_por_nombre),
        cuando: String(a.pedido_en),
      }));
}

export interface LecturaFuente {
  fuente: string;
  cuando: string | null;
  detalle: string | null;
}
export interface CargaRep {
  id: string;
  tipo: "prefactura" | "pagos";
  archivo: string;
  filas: number;
  nuevas: number;
  total: number;
  quien: string | null;
  cuando: string;
}

/** Cuándo se leyó por última vez cada fuente de esa tienda y los archivos cargados. */
export async function lecturasYCargas(supabase: SupabaseClient, tienda: { id: string; nombre: string }): Promise<{ lecturas: LecturaFuente[]; cargas: CargaRep[] }> {
  const { data: tiendas } = await supabase.from("tiendas").select("id, nombre, ultima_revision_en");
  const t = (tiendas ?? []).find((x) => nombreComparable(String(x.nombre)) === nombreComparable(tienda.nombre));
  const [monday, siscore, pistoleo, cargas] = await Promise.all([
    supabase.from("mon_despachos").select("leido_en").order("leido_en", { ascending: false }).limit(1).maybeSingle(),
    t ? supabase.from("tienda_guias_lecturas").select("fin, estado").eq("tienda_id", t.id).eq("estado", "listo").order("fin", { ascending: false }).limit(1).maybeSingle() : Promise.resolve({ data: null }),
    t ? supabase.from("despacho_pistoleo").select("leido_en, leido_por_nombre").eq("tienda_id", t.id).is("anulado_en", null).order("leido_en", { ascending: false }).limit(1).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("rep_cargas").select("*").order("subido_en", { ascending: false }).limit(30),
  ]);
  return {
    lecturas: [
      { fuente: "Shopify", cuando: txt(t?.ultima_revision_en), detalle: null },
      { fuente: "Monday (ciudad)", cuando: txt((monday.data as Fila | null)?.leido_en), detalle: null },
      { fuente: "Servientrega", cuando: txt((siscore.data as Fila | null)?.fin), detalle: null },
      { fuente: "Pistoleo de despacho", cuando: txt((pistoleo.data as Fila | null)?.leido_en), detalle: txt((pistoleo.data as Fila | null)?.leido_por_nombre) },
    ],
    cargas: ((cargas.data ?? []) as Fila[]).map((c) => ({
      id: String(c.id),
      tipo: c.tipo as CargaRep["tipo"],
      archivo: String(c.archivo),
      filas: Number(c.filas),
      nuevas: Number(c.nuevas),
      total: Number(c.total),
      quien: txt(c.subido_por_nombre),
      cuando: String(c.subido_en),
    })),
  };
}
