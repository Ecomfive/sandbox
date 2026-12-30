import assert from "node:assert/strict";
import { test } from "node:test";
import type { LineaVista, PedidoVista, TransaccionVista } from "./cobros-tiendas-datos";
import { coincide, filaDeLinea, filaDeTransaccion, mezclaDeTiendas, observacionEscrita, origenDeFila } from "./cobros-vista";

const pedido = (x: Partial<PedidoVista> = {}): PedidoVista => ({ ordenId: "o1", numero: "149286", tienda: "Oferfy", unidadId: "u", mes: "2026-12", esperado: 32.98, cobrado: 32.98, acreditado: true, error: null, pagado: false, propuesto: false, por: "Cruce automático", motivo: null, comprobanteId: null, ...x });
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
