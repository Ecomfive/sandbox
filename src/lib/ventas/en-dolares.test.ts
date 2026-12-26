import assert from "node:assert/strict";
import { test } from "node:test";
import { enDolares, type TasasOrdenes } from "./en-dolares";

const tasas: TasasOrdenes = new Map([["cr", 442.927867], ["sin-tasa", null]]);

test("una orden en dólares queda igual", () => {
  assert.equal(enDolares(34.99, "pa", tasas), 34.99);
  assert.equal(enDolares("20.50", "pa", tasas), 20.5);
  assert.equal(enDolares(null, "pa", tasas), 0);
});

test("una orden en colones se divide entre la tasa de su día", () => {
  assert.equal(enDolares(19900, "cr", tasas), 44.93);
});

test("sin tasa no suma los colones", () => {
  assert.equal(enDolares(19900, "sin-tasa", tasas), 0);
});
