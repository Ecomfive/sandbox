import { test } from "node:test";
import assert from "node:assert/strict";
import { bloqueoAlMarcar, bloqueoAlQuitar, codAlQuitar, noSeCobra, prepagoDeFila, type PedidoParaMarcar } from "./pago-anticipado";

const PEDIDO: PedidoParaMarcar = { pago_anticipado_en: null, acreditado_en: null, cierre_mes: null, cod_cobrado: null, estado_entrega: "pendiente" };
const FILA = { estado: null, formaPago: null, cobrado: null };

test("no se cobra lo pagado en Shopify ni lo marcado como pagado anticipado", () => {
  assert.equal(noSeCobra({ estado_pago: "PENDING", pago_anticipado_en: null }), false);
  assert.equal(noSeCobra({ estado_pago: "PENDING", pago_anticipado_en: "2026-12-28T15:00:00Z" }), true);
  assert.equal(noSeCobra({ estado_pago: "PAID", pago_anticipado_en: null }), true);
  assert.equal(noSeCobra({ estado_pago: "partially_paid" }), false);
  assert.equal(noSeCobra(null), false);
});

test("marcar exige el comprobante y que nadie haya cobrado ni acreditado", () => {
  assert.equal(bloqueoAlMarcar(PEDIDO, false, 1), null);
  assert.match(bloqueoAlMarcar(PEDIDO, false, 0)!, /comprobante/);
  assert.match(bloqueoAlMarcar(PEDIDO, true, 1)!, /acreditado/);
  assert.match(bloqueoAlMarcar({ ...PEDIDO, cierre_mes: "CIERRE DIC-2026" }, false, 1)!, /acreditado/);
  assert.match(bloqueoAlMarcar({ ...PEDIDO, cod_cobrado: 32.9 }, false, 1)!, /\$32\.90/);
  assert.match(bloqueoAlMarcar({ ...PEDIDO, estado_entrega: "cancelada" }, false, 1)!, /anulado/);
  assert.match(bloqueoAlMarcar({ ...PEDIDO, pago_anticipado_en: "x" }, false, 1)!, /ya está marcado/);
});

test("quitar la marca: no si Shopify ya dice «Pagado» ni si se acreditó", () => {
  const marcado = { ...PEDIDO, pago_anticipado_en: "2026-12-28T15:00:00Z" };
  assert.equal(bloqueoAlQuitar(marcado, false, "PENDING"), null);
  assert.match(bloqueoAlQuitar(marcado, false, "PAID")!, /Shopify/);
  assert.match(bloqueoAlQuitar(marcado, true, "PENDING")!, /acreditado/);
  assert.match(bloqueoAlQuitar(PEDIDO, false, "PENDING")!, /no está marcado/);
});

test("al quitarla, un contra entrega se vuelve a cobrar entero", () => {
  assert.equal(codAlQuitar({ metodo_pago: "efectivo", total: "32.90", estado_entrega: "pendiente" }), 32.9);
  assert.equal(codAlQuitar({ metodo_pago: "otro", total: 32.9, estado_entrega: "pendiente" }), null);
  assert.equal(codAlQuitar({ metodo_pago: "efectivo", total: 32.9, estado_entrega: "cancelada" }), null);
});

test("la fila del repartidor: todo, parte o nada", () => {
  const pagados = new Set(["a", "b"]);
  assert.equal(prepagoDeFila(FILA, ["a"], pagados), "todo");
  assert.equal(prepagoDeFila(FILA, ["a", "b"], pagados), "todo");
  assert.equal(prepagoDeFila(FILA, ["a", "c"], pagados), "parte");
  assert.equal(prepagoDeFila(FILA, ["c"], pagados), null);
  assert.equal(prepagoDeFila(FILA, [], pagados), null);
  // Un complemento o un cambio del mismo pedido se cobra aparte.
  assert.equal(prepagoDeFila({ ...FILA, formaPago: "COMPLEMENTO" }, ["a"], pagados), null);
  // Lo que el repartidor ya cobró se respeta.
  assert.equal(prepagoDeFila({ estado: "ENTREGADO", formaPago: "EFECTIVO", cobrado: 20 }, ["a"], pagados), null);
  assert.equal(prepagoDeFila({ estado: "ENTREGADO", formaPago: "YAPPY", cobrado: null }, ["a"], pagados), null);
  assert.equal(prepagoDeFila({ estado: "ENTREGADO", formaPago: "PREVIO PAGO", cobrado: null }, ["a"], pagados), "todo");
});
