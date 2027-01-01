import assert from "node:assert/strict";
import test from "node:test";
import { cicloDe, type DatosCiclo } from "./ciclo";
import { alertasDe, type DatosAlerta } from "./alertas";
import { archivosQueSube, cobroDe, debitoDeReembolso, depositosPorAcreditar, type DatosCobro } from "./cobros";
import { comoTexto, editableDeFicha, motivoValido } from "./editables";
import { marcaDeCierre, mesElegido, mesesDeReporteria, mesesHasta, tiendasDeReporteria } from "./periodo";
import { leerPrefactura, validarFilaPrefactura, guiasRepetidas } from "./prefactura";
import { costosDelMes, filaDeTienda, margenDe, motivos, numerosFaltantes, reembolsadoEnShopify, reembolsosDe, rentaPorProducto, repartidosPorUnidades, totalTiendas } from "./resumen";
import type { LineaRep, PedidoRep } from "./tipos";
import { cobrosDeMas, costoDeSalidas, salidasDe, type FilaReparto, type GuiaRep } from "./salidas";

// Datos inventados.
const reparto = (o: Partial<FilaReparto>): FilaReparto => ({ itemId: "1", courier: "Ana", estado: "ENTREGADO", grupo: "entregado", fecha: "2026-12-03", formaPago: "EFECTIVO", montoCobrado: 30, comprobantes: 0, causa: null, ...o });
const guia = (o: Partial<GuiaRep>): GuiaRep => ({ guia: "9001", numeroPedido: "100", estado: "ENTREGADO", grupo: "entregado", emision: "2026-12-04", fechaEstado: "2026-12-06", servicio: null, proceso: null, motivo: null, ...o });
const cobro = (o: Partial<DatosCobro>): DatosCobro => ({
  estado: "entregada", total: 30, formaPago: null, acreditado: false, acreditadoEn: null, acreditadoBanco: null, acreditadoReferencia: null, anticipado: false, pagoReportado: false,
  reparto: [], guias: [], informes: [], depositoDirecto: null, cierre: null, ...o,
});
const ciclo = (o: Partial<DatosCiclo>): DatosCiclo => ({
  estado: "entregada", confirmado: true, cierreMes: null, devolucionRecibida: false, casosAbiertos: 0, salidas: salidasDe([reparto({})], [], [], new Map()), cobro: cobroDe(cobro({ reparto: [reparto({})] })),
  ...o,
});

test("solo las tres tiendas y los meses desde diciembre, con los importados aparte", () => {
  const t = tiendasDeReporteria([{ id: "c", nombre: "CLICKSI" }, { id: "k", nombre: "KENKU" }, { id: "o", nombre: "OFERFY PAN" }, { id: "x", nombre: "NUVO COSTA RICA" }]);
  assert.deepEqual(t, [{ id: "o", nombre: "Oferfy" }, { id: "k", nombre: "Kenku" }]);
  assert.deepEqual(mesesDeReporteria("2027-01-05"), ["2027-01", "2026-12", "2026-11", "2026-10", "2026-09"]);
  assert.equal(mesElegido("2025-01", "2026-12-22"), "2026-12");
  assert.equal(marcaDeCierre("2026-12"), "CIERRE DIC-2026");
  assert.deepEqual(mesesHasta("2027-02"), ["2026-12", "2027-01", "2027-02"]);
});

test("una fila por cada salida, con su tipo y su costo", () => {
  const s = salidasDe(
    [reparto({ itemId: "1", estado: "FALLIDO", grupo: "en_ruta", comprobantes: 0, fecha: "2026-12-02" }), reparto({ itemId: "2" }), reparto({ itemId: "3", formaPago: "CAMBIO", fecha: "2026-12-09" })],
    [],
    [],
    new Map(),
  );
  assert.deepEqual(s.map((x) => x.tipo), ["primera", "reentrega", "cambio"]);
  assert.deepEqual(s.map((x) => x.costo), [0, 3.65, 2]);
  assert.equal(costoDeSalidas(s), 5.65);
});

test("Servientrega cobra más veces de las que salió", () => {
  const una = { guia: "9001", fecha: "2026-12-04", concepto: "FLETE", valor: 4 };
  const s = salidasDe([], [guia({})], [una, una], new Map());
  assert.equal(s[0].costo, 8);
  assert.equal(cobrosDeMas(s, [una, una]), 1);
  assert.equal(cobrosDeMas(s, [una, { ...una, concepto: "SEGURO" }]), 0);
  assert.equal(salidasDe([], [guia({})], [], new Map())[0].costo, null);
});

test("el cobro dice de dónde viene, dónde está y quién lo tiene", () => {
  const sinCierre = cobroDe(cobro({ reparto: [reparto({})] }));
  assert.deepEqual([sinCierre.origen, sinCierre.responsable, sinCierre.traba], ["cierre", "seguimiento", "Ana no tiene cierre del 03/12"]);
  assert.equal(cobroDe(cobro({ reparto: [reparto({})], cierre: { estado: "validado" } })).responsable, "conciliacion");
  assert.equal(cobroDe(cobro({ guias: [guia({})] })).responsable, "seguimiento");
  assert.equal(cobroDe(cobro({ reparto: [reparto({ formaPago: "TRANSFERENCIA" })] })).responsable, "atc");
  assert.equal(cobroDe(cobro({ reparto: [reparto({})], depositoDirecto: { fecha: "2026-12-05", banco: "X", referencia: "1" } })).estado, "en_banco");
  assert.equal(cobroDe(cobro({ estado: "en_transito" })).estado, "no_aplica");
  // Pagado por adelantado es una marca aparte y se acredita aunque no se haya entregado; entregado, manda la entrega.
  const ant = cobroDe(cobro({ estado: "en_transito", anticipado: true }));
  assert.deepEqual([ant.marca, ant.estado], ["anticipado", "por_acreditar"]);
  assert.equal(cobroDe(cobro({ anticipado: true })).marca, "entregado");
  assert.equal(cobroDe(cobro({ anticipado: true, acreditado: true })).marca, "acreditado");
  assert.equal(cobroDe(cobro({ acreditado: true })).estado, "acreditado");
});

test("el ciclo se cierra con la entrega y el dinero, no antes", () => {
  assert.deepEqual(cicloDe(ciclo({})), { grupo: "falta", paso: "Entregado por acreditar" });
  assert.equal(cicloDe(ciclo({ cobro: cobroDe(cobro({ acreditado: true })) })).grupo, "cerrado");
  assert.equal(cicloDe(ciclo({ cobro: cobroDe(cobro({ acreditado: true })), casosAbiertos: 1 })).grupo, "falta");
  assert.equal(cicloDe(ciclo({ estado: "en_transito" })).grupo, "revisar");
  const ruta = salidasDe([reparto({ estado: "RECOLECTADO", grupo: "en_ruta" })], [], [], new Map());
  assert.equal(cicloDe(ciclo({ estado: "en_transito", salidas: ruta })).grupo, "en_camino");
  assert.deepEqual(cicloDe(ciclo({ estado: "pendiente", salidas: [], confirmado: false })), { grupo: "en_camino", paso: "Por confirmar" });
  assert.equal(cicloDe(ciclo({ estado: "no_gestionada", salidas: [] })).paso, "No gestionado (no salió)");
  const volvio = salidasDe([reparto({ estado: "RECHAZADO", grupo: "rechazado" })], [], [], new Map());
  assert.equal(cicloDe(ciclo({ estado: "devuelta", salidas: volvio })).grupo, "falta");
  assert.equal(cicloDe(ciclo({ estado: "devuelta", salidas: volvio, devolucionRecibida: true })).grupo, "cerrado");
  assert.equal(cicloDe(ciclo({ estado: "cancelada", salidas: [] })).grupo, "cerrado");
});

test("el débito de un reembolso es del mismo monto y posterior al caso", () => {
  const d = [{ fecha: "2026-12-01", monto: -25, banco: null, referencia: null }, { fecha: "2026-12-12", monto: -25, banco: "B", referencia: "7" }];
  assert.equal(debitoDeReembolso({ monto: 25, desde: "2026-12-10" }, d)?.referencia, "7");
  assert.equal(debitoDeReembolso({ monto: 26, desde: "2026-12-10" }, d), null);
});

test("la prefactura se reconoce por sus títulos y conserva la guía cobrada dos veces", () => {
  const l = leerPrefactura([["SERVIENTREGA"], ["Fecha", "N° Guía", "Servicio", "Valor Total"], ["04/12/2026", "9001", "Entrega", 4.5], ["04/12/2026", "9001", "Entrega", 4.5], [null, "TOTAL", null, 9]])!;
  assert.equal(l.filas.length, 2);
  assert.equal(l.total, 9);
  assert.notEqual(l.filas[0].huella, l.filas[1].huella);
  assert.ok(l.filas.every((f) => validarFilaPrefactura(f)));
  assert.equal(leerPrefactura([["Guía", "Código de consignación", "Valor recaudar", "Total"], ["9001", "5", 30, 30]]), null);
  assert.equal(validarFilaPrefactura({ guia: "<x>", valor: 1 }), null);
  // Los títulos de la prefactura real: trae «Valor Recaudar» (no es el informe de pagos) y se cobra «Total Neto».
  const real = leerPrefactura([
    ["RELACION PREFACTURA"],
    ["Guia", "Fecha", "Servicio", "Valor_decl", "Valor Recaudar", "Flete Neto", "Sobreflete", "%recaudo", "ITBMS", "Total Neto", "Numero_factura", "Estado"],
    ["7001", "04/12/2026", "NORMAL", 25, 34.99, 4, 0.2, 1, 0.36, 5.56, "#25031", "Entrega App"],
    [null, null, null, null, null, null, null, null, null, 5.56, null, null],
  ])!;
  assert.deepEqual([real.filas.length, real.total, real.descartadas], [1, 5.56, 0]);
});

test("lo que se edita lleva motivo y nunca el estado ni lo verificado", () => {
  assert.equal(editableDeFicha("estado_entrega"), null);
  assert.equal(editableDeFicha("verificado"), null);
  assert.ok(editableDeFicha("monto_envio"));
  assert.equal(motivoValido("  "), null);
  assert.equal(motivoValido(" Servientrega corrigió la factura "), "Servientrega corrigió la factura");
  assert.equal(comoTexto(null), null);
});

test("los números de pedido que faltan", () => {
  assert.deepEqual(numerosFaltantes(["#100", "#101", "#104"]), [102, 103]);
  assert.deepEqual(numerosFaltantes([]), []);
});

test("las alertas de un pedido se suman y no cambian su punto del ciclo", () => {
  const hoy = "2026-12-24";
  const d = (o: Partial<DatosAlerta>): DatosAlerta => ({ estado: "entregada", fecha: "2026-12-10", confirmado: true, entregadaEn: "2026-12-22", porCobrar: true, esperaInforme: false, total: 30, reembolsado: 0, cobrado: 30, cobros: 1, sinCosto: false, conSalidas: true, movidoEn: "2026-12-20", contradice: false, observaciones: 0, ...o });
  assert.deepEqual(alertasDe(d({}), hoy), []);
  assert.deepEqual(alertasDe(d({ entregadaEn: "2026-12-16", cobrado: 34.99, sinCosto: true, observaciones: 1 }), hoy), ["sin_acreditar", "cobro_distinto", "sin_costo", "observacion"]);
  assert.deepEqual(alertasDe(d({ cobrado: 29.6 }), hoy), []);
  // Servientrega espera su informe semanal: 2 días más 7.
  assert.deepEqual(alertasDe(d({ entregadaEn: "2026-12-16", esperaInforme: true }), hoy), []);
  assert.deepEqual(alertasDe(d({ entregadaEn: "2026-12-14", esperaInforme: true }), hoy), ["sin_acreditar"]);
  // Se cobró entero y después Shopify devolvió 10: no es un cobro de más.
  assert.deepEqual(alertasDe(d({ total: 20, reembolsado: 10 }), hoy), []);
  assert.deepEqual(alertasDe(d({ estado: "pendiente", confirmado: false, conSalidas: false, movidoEn: null, fecha: "2026-12-22" }), hoy), ["sin_atender"]);
  assert.deepEqual(alertasDe(d({ estado: "pendiente", confirmado: false, conSalidas: false, movidoEn: null, fecha: "2026-12-23" }), hoy), []);
  assert.deepEqual(alertasDe(d({ estado: "en_transito", movidoEn: "2026-12-17" }), hoy), ["sin_moverse"]);
});

const linea = (o: Partial<LineaRep>): LineaRep => ({ producto: "Crema", nombreSistema: null, codigo: null, sku: "1/CREMA", skuId: "s1", pedida: 1, vigente: 1, servicio: false, costoUnitario: 2, precio: 30, ...o });
const pedido = (o: Partial<PedidoRep>): PedidoRep =>
  ({ id: "p1", numero: "#100", estado: "entregada", total: 30, reembolsadoShopify: 0, etiquetas: [], lineas: [linea({})], salidas: salidasDe([reparto({})], [], [], new Map()), costoEnvios: 3.65, casos: [], facturado: false, cierreMonto: null, cobro: cobroDe(cobro({ reparto: [reparto({})] })), ...o }) as PedidoRep;

test("el resultado resta el reembolso de lo entregado y las tiendas suman", () => {
  const caso = { id: "c", tipos: ["reembolso"], estado: "PAGADO", motivo: null, abierto: false, detalle: null, reembolso: 10, desde: null, debito: null };
  assert.equal(margenDe(pedido({})), 24.35);
  assert.equal(margenDe(pedido({ casos: [caso] })), 14.35);
  assert.equal(margenDe(pedido({ casos: [{ ...caso, estado: "CANCELADO" }] })), 24.35);
  // Devuelto: no hubo venta, así que el reembolso no se resta otra vez.
  assert.equal(margenDe(pedido({ estado: "devuelta", casos: [caso] })), -3.65);
  const devuelto = pedido({ id: "p2", estado: "devuelta", etiquetas: ["MOT-RECHAZADO"], salidas: salidasDe([], [guia({ grupo: "devuelto" })], [], new Map()) });
  const a = filaDeTienda("Nuvo", [pedido({}), devuelto], true);
  assert.deepEqual([a.entregadosPor.ciudad, a.devueltosPor.servientrega, a.ventas, a.dinero?.margen], [1, 1, 30, 20.7]);
  const t = totalTiendas([a, filaDeTienda("Oferfy", [pedido({ facturado: true })], true)]);
  assert.deepEqual([t.pedidos, t.entregados, t.facturados, t.dinero?.margen], [3, 2, 1, 45.05]);
  assert.equal(totalTiendas([filaDeTienda("Nuvo", [], false)]).dinero, null);
  assert.deepEqual(motivos([devuelto, pedido({ estado: "cancelada", etiquetas: ["mot-rechazado"] })]), [{ motivo: "MOT-RECHAZADO", anulados: 1, devueltos: 1 }]);
});

test("lo reembolsado en Shopify no se resta dos veces", () => {
  assert.equal(reembolsadoEnShopify({ estadoPago: "PARTIALLY_REFUNDED", subtotal: 27, envio: 3, total: 20 }), 10);
  assert.equal(reembolsadoEnShopify({ estadoPago: "PAID", subtotal: 27, envio: 3, total: 20 }), 0);
  const caso = { id: "c", tipos: ["reembolso"], estado: "PAGADO", motivo: null, abierto: false, detalle: null, reembolso: 10, desde: null, debito: null };
  // El mismo reembolso en Shopify y en Cambios y reembolsos: el total ya viene en 20.
  assert.equal(margenDe(pedido({ total: 20, reembolsadoShopify: 10, casos: [caso] })), 14.35);
  // 6 en Shopify y 4 más por Yappy: solo faltan 4.
  assert.equal(reembolsosDe(pedido({ total: 24, reembolsadoShopify: 6, casos: [caso] })), 4);
  // Reembolsado entero: no queda venta de donde restar.
  assert.equal(reembolsosDe(pedido({ total: 0, reembolsadoShopify: 0, casos: [caso] })), 0);
});

test("sin precio por línea el reparto se avisa y un regalo no se lleva venta", () => {
  const dos = (precio: number | null) => pedido({ total: 30, costoEnvios: 0, lineas: [linea({}), linea({ producto: "Té", skuId: "s2", precio })] });
  assert.equal(repartidosPorUnidades([dos(null), dos(10), pedido({ lineas: [linea({ precio: null })] })]), 1);
  assert.equal(rentaPorProducto([dos(null)])[0].venta, 15);
  assert.deepEqual(rentaPorProducto([dos(0)]).map((x) => [x.producto, x.venta]), [["Té", 0], ["Crema", 30]]);
});

test("la rentabilidad por producto reparte la venta por precio y el envío prioritario es un cargo", () => {
  const p = pedido({ total: 40, costoEnvios: 4, lineas: [linea({}), linea({ producto: "Té", skuId: "s2", precio: 10, costoUnitario: 1 }), linea({ producto: "Envío prioritario", skuId: null, servicio: true, precio: 5, costoUnitario: null })] });
  const r = rentaPorProducto([p]);
  assert.deepEqual(r.map((x) => [x.producto, x.venta, x.envios, x.margen]), [["Té", 10, 1, 8], ["Crema", 30, 3, 25]]);
  const c = costosDelMes([p]);
  assert.deepEqual(c.map((x) => x.estado), ["con_costo", "con_costo", "cargo"]);
  assert.equal(c.at(-1)?.sinCosto, 0);
});

test("los pedidos por acreditar se juntan por el cierre del repartidor", () => {
  const g = depositosPorAcreditar([pedido({ cierreMonto: 60 }), pedido({ id: "p2", numero: "#101" }), pedido({ id: "p3", cobro: cobroDe(cobro({ acreditado: true })) })]);
  assert.deepEqual([g.length, g[0].nombre, g[0].pedidos.length, g[0].esperado, g[0].cierre], [1, "Cierre · Ana · 03/12", 2, 60, 60]);
});

test("quien concilia sube el informe de pagos aunque vea la Reportería en solo lectura", () => {
  const q = (editar: boolean, acreditar: boolean, conCostos = true, veTodas = true) => archivosQueSube({ permisos: { editar, acreditar }, conCostos, veTodas });
  assert.equal(q(false, true), "pagos");
  assert.equal(q(false, true, false), "pagos");
  assert.equal(q(true, false), "todo");
  assert.equal(q(true, true), "todo");
  assert.equal(q(true, true, false), "pagos");
  assert.equal(q(false, false), null);
  assert.equal(q(false, true, false, false), null);
});

test("una guía que ya venía en otra prefactura se señala; volver a subir el mismo archivo, no", () => {
  const f = (guia: string, valor: number, huella: string) => ({ guia, valor, huella, fecha: "2026-11-28", concepto: null, numeroPedido: "#1" });
  const antes = [{ guia: "A1000", valor: 5, huella: "a#1", archivo: "nov.xlsx" }];
  assert.deepEqual(guiasRepetidas([f("A1000", 5, "a#1"), f("B1000", 6, "b#1")], antes, "dic.xlsx"), [{ guia: "A1000", pedido: "#1", valor: 5, antes: "nov.xlsx", valorAntes: 5 }]);
  assert.deepEqual(guiasRepetidas([f("A1000", 5.5, "c#1")], antes, "dic.xlsx").map((g) => g.valor), [5.5]);
  assert.deepEqual(guiasRepetidas([f("A1000", 5, "a#1")], antes, "otro nombre.xlsx"), []);
  assert.deepEqual(guiasRepetidas([f("A1000", 5, "a#1"), f("B1000", 6, "b#1")], antes, "nov (1).xlsx"), []);
});
