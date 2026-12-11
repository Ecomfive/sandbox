import assert from "node:assert/strict";
import { test } from "node:test";
import { sinResultados } from "./metricas";
import { resultadoDeCampana, veredictoCon } from "./veredicto";

const r = (gasto: number, compras: number) => ({ ...sinResultados(), gasto, compras });

test("sin gasto o con poca data no se juzga, haya o no costos reales", () => {
  assert.equal(veredictoCon(r(0, 0), 10, -50), "sin_gasto");
  assert.equal(veredictoCon(r(40, 10), 10, -50), "poca_data");
});

test("sin costos reales se mide contra el tope, como antes", () => {
  assert.equal(veredictoCon(r(200, 30), 10), "deja");
  assert.equal(veredictoCon(r(200, 10), 10, null), "pierde");
  assert.deepEqual(resultadoDeCampana(r(200, 30), 10, null), { valor: 100, base: "tope" });
});

test("con costos reales manda la ganancia real, aunque el tope diga otra cosa", () => {
  // Dentro del tope, pero el producto no entrega: pierde.
  assert.equal(veredictoCon(r(200, 30), 10, -35.5), "pierde");
  // Sobre el tope, pero el producto deja margen de sobra: deja.
  assert.equal(veredictoCon(r(200, 10), 10, 80), "deja");
  assert.deepEqual(resultadoDeCampana(r(200, 10), 10, 80), { valor: 80, base: "costos" });
});

test("una ganancia que no es un número no cuenta como costo real", () => {
  assert.equal(resultadoDeCampana(r(200, 30), 10, Number.NaN).base, "tope");
});
