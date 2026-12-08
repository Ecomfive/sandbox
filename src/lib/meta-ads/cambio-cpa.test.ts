import assert from "node:assert/strict";
import { test } from "node:test";
import { cambioDeCpa, sinResultados } from "./metricas";

const con = (gasto: number, compras: number) => ({ ...sinResultados(), gasto, compras });

test("si una campaña mejoró o empeoró frente al periodo anterior", () => {
  assert.equal(cambioDeCpa(con(100, 10), con(100, 20)), "mejoro");
  assert.equal(cambioDeCpa(con(100, 10), con(100, 5)), "empeoro");
  assert.equal(cambioDeCpa(con(100, 10), con(103, 10)), "igual");
  assert.equal(cambioDeCpa(con(100, 10), con(50, 0)), "empeoro");
  assert.equal(cambioDeCpa(con(50, 0), con(50, 4)), "mejoro");
  assert.equal(cambioDeCpa(undefined, con(100, 10)), null);
  assert.equal(cambioDeCpa(con(100, 10), con(0, 0)), null);
});
