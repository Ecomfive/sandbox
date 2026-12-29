import { test } from "node:test";
import assert from "node:assert/strict";
import { planParcial, repartirEnCentavos } from "./entrega-parcial";

test("el envío se reparte al centavo sin pasarse", () => {
  assert.deepEqual(repartirEnCentavos(3.65, 2), [1.83, 1.82]);
  assert.deepEqual(repartirEnCentavos(5, 2), [2.5, 2.5]);
  assert.deepEqual(repartirEnCentavos(3.65, 3), [1.22, 1.22, 1.21]);
  assert.deepEqual(repartirEnCentavos(3.65, 1), [3.65]);
  assert.deepEqual(repartirEnCentavos(3.65, 0), []);
});

const pedidos = [
  { ordenId: "a", numero: "151189", cobra: 34.99 },
  { ordenId: "b", numero: "151296", cobra: 49.98 },
];

test("entrega en parte: lo entregado, lo que se cobra y lo que vuelve con su motivo", () => {
  const r = planParcial(pedidos, ["a"], { b: { motivo: "no_quiere", fecha: null } }, "2026-12-29", "2027-02-27");
  assert.ok(!("error" in r));
  assert.equal(r.porCobrar, 34.99);
  assert.equal(r.numero, "151189");
  assert.equal(r.devueltos[0].pedido.numero, "151296");
  assert.equal(r.devueltos[0].fecha, null);
  const otro = planParcial(pedidos, ["b"], { a: { motivo: "otro_dia", fecha: "2026-12-31" } }, "2026-12-29", "2027-02-27");
  assert.ok(!("error" in otro) && otro.devueltos[0].fecha === "2026-12-31");
});

test("entrega en parte: errores", () => {
  assert.match((planParcial(pedidos, [], {}, "2026-12-29", "2027-02-27") as { error: string }).error, /Marca lo que entregaste/);
  assert.match((planParcial(pedidos, ["a", "b"], {}, "2026-12-29", "2027-02-27") as { error: string }).error, /Entregué todo/);
  assert.match((planParcial(pedidos, ["a"], {}, "2026-12-29", "2027-02-27") as { error: string }).error, /qué dijo el cliente/);
  assert.match((planParcial(pedidos, ["a"], { b: { motivo: "otro_dia", fecha: "2026-12-29" } }, "2026-12-29", "2027-02-27") as { error: string }).error, /para cuándo/);
});
