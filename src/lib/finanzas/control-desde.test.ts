import assert from "node:assert/strict";
import test from "node:test";
import { CONTROL_DESDE, controlDesdeDe, mesControlado } from "./control-desde";
import { ingresosShopifyActivos } from "./ingresos-shopify";

test("control del libro: diciembre de 2026 si no hay nada guardado o es inválido", () => {
  assert.equal(controlDesdeDe(null), CONTROL_DESDE);
  assert.equal(controlDesdeDe({ mes: "2026-12-15" }), CONTROL_DESDE);
  assert.equal(controlDesdeDe({ mes: "2027-01-01" }), "2027-01-01");
});

test("control del libro: ni lo anterior ni los meses cerrados", () => {
  const cerrados = new Set(["2027-01-01"]);
  assert.equal(mesControlado("2026-11-01", CONTROL_DESDE, cerrados), false);
  assert.equal(mesControlado("2026-12-01", CONTROL_DESDE, cerrados), true);
  assert.equal(mesControlado("2027-01-01", CONTROL_DESDE, cerrados), false);
});

test("ingresos de Shopify al libro: solo con un activo: true escrito", () => {
  assert.equal(ingresosShopifyActivos(null), false);
  assert.equal(ingresosShopifyActivos({}), false);
  assert.equal(ingresosShopifyActivos({ activo: "si" }), false);
  assert.equal(ingresosShopifyActivos({ activo: true }), true);
});
