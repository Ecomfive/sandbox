import assert from "node:assert/strict";
import { test } from "node:test";
import type { LineaVista, PedidoVista, TransaccionVista } from "./cobros-tiendas-datos";
import { coincide, conPagoIncompleto, filaDeLinea, filaDeTransaccion, mezclaDeTiendas, observacionEscrita, opcionesDeDiferencia, origenDeFila, repartirEntrada } from "./cobros-vista";

const pedido = (x: Partial<PedidoVista> = {}): PedidoVista => ({ id: "p1", propina: 0, propinaPara: null, propinaSemana: null, parcial: false, falta: 0, ordenId: "o1", numero: "149286", tienda: "Oferfy", unidadId: "u", mes: "2026-12", esperado: 32.98, cobrado: 32.98, acreditado: true, error: null, pagado: false, propuesto: false, por: "Cruce automático", motivo: null, comprobanteId: null, ...x });
const linea = (x: Partial<LineaVista> = {}): LineaVista => ({ id: "l1", cuentaId: "c", fecha: "2026-12-13", monto: 65.96, descripcion: "DEPOSITO", referencia: "AB-1", estado: "conciliado", metodo: "cierre", motivo: "Cierre de July Calle del 12/12, Kenku: el cierre, la boleta y el banco dicen $65.96", avisos: [], tienda: "Kenku", ajuste: null, tipoIngreso: null, delExcel: false, por: "Cruce automático", conPropuesta: false, comprobantes: [], pedidos: [pedido()], cobros: 0, informe: null, ...x });
const cobro = (x: Partial<TransaccionVista> = {}): TransaccionVista => ({ id: "t1", fuente: "yappy", fecha: "2026-12-11", hora: null, referencia: "ABCDE-11112222", ultimos4: null, comentario: "2 pedidos", monto: 65.96, lineaId: "l1", pedidos: [], motivo: null, ...x });

test("la observación dice de dónde salió lo que cruzó el sistema", () => {
  assert.equal(filaDeLinea(linea(), "Banco General").observacion, "Cierre de July Calle del 12/12");
  assert.equal(filaDeLinea(linea({ metodo: "servientrega", informe: "2026-12-15" }), "x").observacion, "Informe de Servientrega del 15/12");
  assert.equal(filaDeLinea(linea({ metodo: "transferencia" }), "x").observacion, "Comprobante del asesor en el pedido #149286");
  assert.equal(filaDeTransaccion(cobro({ pedidos: [pedido({ comprobanteId: "k" })] })).observacion, "Comprobante del asesor en el pedido #149286");
  assert.equal(filaDeTransaccion(cobro({ pedidos: [pedido({ comprobanteId: "k" })] }), new Map([["k", "reparto"]])).observacion, "Comprobante del repartidor en el pedido #149286");
  assert.equal(filaDeTransaccion(cobro({ fuente: "mipos", pedidos: [pedido()] })).observacion, "El cobro trae el pedido #149286");
});

test("lo que se hizo a mano se ve tal como se escribió, con todos sus pedidos", () => {
  const l = filaDeLinea(linea({ metodo: "a_mano", por: "Carmen", motivo: "Conciliada a mano · MANUAL / pagó dos pedidos" }), "x");
  assert.deepEqual([l.estado, l.observacion], ["manual", "MANUAL / pagó dos pedidos"]);
  const t = filaDeTransaccion(cobro({ pedidos: [pedido({ por: "Carmen", motivo: "MANUAL / un solo Yappy" }), pedido({ ordenId: "o2", numero: "2031", tienda: "Kenku", por: "Carmen", motivo: "MANUAL / un solo Yappy" })] }));
  assert.deepEqual([t.estado, t.observacion, t.tienda, t.pedidos.length], ["manual", "MANUAL / un solo Yappy", "Oferfy y Kenku", 2]);
  // Un ajuste que aceptó una persona no es del sistema, aunque el método sea el del cierre.
  assert.equal(filaDeLinea(linea({ por: "Carmen", motivo: "Conciliada con un ajuste · faltó $1" }), "x").observacion, "faltó $1");
  assert.equal(filaDeLinea(linea({ estado: "otro_ingreso", metodo: null, por: "Carmen", tipoIngreso: "Venta externa", motivo: "en la oficina" }), "x").observacion, "Venta externa: en la oficina");
});

test("lo que falta es «por revisar» y los pedidos propuestos no se dan por suyos", () => {
  const l = filaDeLinea(linea({ estado: "por_revisar", por: null, pedidos: [pedido({ propuesto: true })], motivo: "Faltan $2.00" }), "x");
  assert.deepEqual([l.estado, l.pedidos.length, l.observacion], ["por_revisar", 0, "Faltan $2.00"]);
  assert.equal(filaDeLinea(linea({ estado: "sin_cruzar", por: null }), "x").estado, "por_revisar");
  assert.equal(filaDeTransaccion(cobro({ lineaId: null })).observacion, "Su depósito todavía no aparece en el banco");
  assert.equal(filaDeTransaccion(cobro()).estado, "por_revisar");
});

test("la lupa busca por confirmación, monto o pedido", () => {
  const f = { referencia: "ABCDE-11112222", monto: 1265.96, pedidos: [{ numero: "149286" }] };
  for (const q of ["", "abcde", "11112222", "#149286", "9286", "1265.96", "$1,265.96", "1265,96", "1265", "1,265"]) assert.ok(coincide(f, q), q);
  for (const q of ["265.96", "126", "zzz", "1265.97"]) assert.ok(!coincide(f, q), q);
});

test("la observación pide algo más que «MANUAL /», y Nuvo no se junta con las otras", () => {
  assert.ok(!observacionEscrita("MANUAL / ") && !observacionEscrita("manual /  a") && observacionEscrita("MANUAL / pagó dos"));
  assert.equal(mezclaDeTiendas(["Oferfy", "Kenku", "Oferfy"]), null);
  assert.ok(mezclaDeTiendas(["Nuvo", "Kenku"]) && !mezclaDeTiendas(["Nuvo"]));
});

test("la observación del sistema lleva a donde se concilió", () => {
  const comps = new Map([["c1", { cierreId: "z1" }], ["c2", { cierreId: null }]]);
  assert.deepEqual(origenDeFila(filaDeLinea(linea({ metodo: "cierre", comprobantes: ["c1"] }), "x"), comps), { a: "cierre", cierreId: "z1" });
  assert.deepEqual(origenDeFila(filaDeLinea(linea({ metodo: "transferencia", comprobantes: ["c2"], pedidos: [pedido()] }), "x"), comps).a, "pedido");
  assert.deepEqual(origenDeFila(filaDeLinea(linea({ metodo: "servientrega", pedidos: [pedido()] }), "x"), comps), { a: "detalle" });
  assert.deepEqual(origenDeFila(filaDeLinea(linea({ estado: "por_revisar" }), "x"), comps), { a: "detalle" });
});

test("cuando entra otra cosa que lo que vale el pedido, la persona dice qué es", () => {
  assert.deepEqual(opcionesDeDiferencia(2.01, 1), ["propina", "diferencia"]);
  assert.deepEqual(opcionesDeDiferencia(0.01, 1), [], "centavos de más: redondeo, no se pregunta");
  assert.deepEqual(opcionesDeDiferencia(-0.8, 1), ["parcial", "diferencia"], "lo que falta se ve aunque sean centavos");
  assert.deepEqual(opcionesDeDiferencia(2.01, 2), [], "con varios pedidos no se sabe de cuál es");
});

test("la propina va aparte y el pago que no completa deja el pedido incompleto", () => {
  const o = (x: object = {}) => ({ id: "o", numero: "1", tienda: "Kenku", total: 34.99, falta: 34.99, ...x });
  assert.deepEqual(repartirEntrada([o()], 37, null, "c"), { diferencia: 2.01 });
  const p = repartirEntrada([o()], 37, "propina", "c");
  assert.ok("pedidos" in p);
  assert.deepEqual([p.pedidos[0].cobrado, p.pedidos[0].propina, p.ajuste], [34.99, 2.01, 0]);
  const parte = repartirEntrada([o({ total: 32.9, falta: 32.9 })], 32.1, "parcial", "c");
  assert.ok("pedidos" in parte);
  assert.deepEqual([parte.pedidos[0].cobrado, parte.pedidos[0].parcial, parte.ajuste], [32.1, true, 0]);
  const resto = repartirEntrada([o({ total: 32.9, falta: 0.8 })], 0.8, null, "d");
  assert.ok("pedidos" in resto);
  assert.deepEqual([resto.pedidos[0].cobrado, resto.pedidos[0].esperado], [0.8, 32.9], "el segundo pago completa la venta sin diferencia");
  const redondeo = repartirEntrada([o({ total: 29.99, falta: 29.99 })], 30, "diferencia", null);
  assert.ok("pedidos" in redondeo);
  assert.deepEqual([redondeo.pedidos[0].cobrado, redondeo.ajuste], [30, 0.01]);
  assert.ok("error" in repartirEntrada([o()], 35, "propina", null), "un centavo no es propina");
  assert.ok("error" in repartirEntrada([o(), o({ id: "x" })], 80, "propina", null));
});

test("el pago incompleto se ve primero, con lo que falta", () => {
  assert.equal(conPagoIncompleto([pedido({ numero: "3", parcial: true, falta: 0.8 })], "El cobro trae el pedido #3"), "Pago incompleto: a #3 le faltan $0.80 · El cobro trae el pedido #3");
  assert.equal(conPagoIncompleto([pedido()], null), null);
});
