import assert from "node:assert/strict";
import test from "node:test";
import { alternarEstado, descripcionFiltro, estadosDeParametro, hrefPedidos } from "./filtro-url";

test("filtro-url: los estados de la dirección salen sin vacíos ni repetidos", () => {
  assert.deepEqual(estadosDeParametro(["A", " A ", "", "B"]), ["A", "B"]);
  assert.deepEqual(estadosDeParametro(undefined), []);
  assert.deepEqual(estadosDeParametro("ENTREGADO"), ["ENTREGADO"]);
});

test("filtro-url: pulsar un estado lo suma y pulsar otra vez lo quita", () => {
  assert.deepEqual(alternarEstado(["A"], "B"), ["A", "B"]);
  assert.deepEqual(alternarEstado(["A", "B"], "A"), ["B"]);
});

test("filtro-url: el enlace lleva el período, los estados y la alerta elegida", () => {
  assert.equal(hrefPedidos({}, [], null), "/pedidos-dropi");
  assert.equal(hrefPedidos({ mes: "2026-09-01" }, ["ENTREGADO", "EN REPARTO"], "sin_pago"), "/pedidos-dropi?mes=2026-09-01&estado=ENTREGADO&estado=EN+REPARTO&alerta=sin_pago");
});

test("filtro-url: la franja nombra los estados y la alerta con su nombre del Seguimiento", () => {
  assert.equal(descripcionFiltro(["ENTREGADO"], "Entregada sin pago"), "«ENTREGADO» + «Entregada sin pago»");
  assert.equal(descripcionFiltro([], null), "");
});
