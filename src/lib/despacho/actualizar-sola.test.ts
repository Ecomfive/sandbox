import assert from "node:assert/strict";
import { test } from "node:test";
import { CADA_MONDAY_MS, CADA_SISTEMA_MS, tocaActualizar } from "./actualizar-sola";

const T = 1_800_000_000_000;

test("recién actualizada no pide nada", () => {
  assert.equal(tocaActualizar(T, T, T), null);
  assert.equal(tocaActualizar(T + CADA_SISTEMA_MS - 1, T, T), null);
});

test("al minuto pide la ruta al sistema, sin leer Monday", () => {
  assert.equal(tocaActualizar(T + CADA_SISTEMA_MS, T, T), "sistema");
  assert.equal(tocaActualizar(T + CADA_SISTEMA_MS, T, T + 30_000), null);
});

test("leer Monday cuenta como haber pedido la ruta", () => {
  assert.equal(tocaActualizar(T + CADA_SISTEMA_MS, T + 30_000, T), null);
});

test("a los cinco minutos lee Monday aunque la ruta se haya pedido hace poco", () => {
  assert.equal(tocaActualizar(T + CADA_MONDAY_MS, T, T + CADA_MONDAY_MS - 1_000), "monday");
});
