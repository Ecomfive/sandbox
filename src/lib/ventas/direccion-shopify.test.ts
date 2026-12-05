import assert from "node:assert/strict";
import test from "node:test";
import { agregarDistrito, restoDeLaDireccion, segundaLineaConDistrito } from "./direccion-shopify";

test("en Panamá la segunda línea lleva el distrito, igual a la ciudad; fuera de Panamá queda vacía", () => {
  assert.equal(segundaLineaConDistrito("PA", " David "), "\u2060David");
  assert.equal(segundaLineaConDistrito("CR", "Escazú"), "");
  assert.equal(segundaLineaConDistrito("PA", null), "");
});

test("al leer, el distrito que repite la ciudad no se agrega a la dirección", () => {
  assert.equal(restoDeLaDireccion("\u2060David", "David"), "");
  assert.equal(restoDeLaDireccion("david", "David"), "");
  assert.equal(restoDeLaDireccion("Edificio Grid", "Santiago"), "Edificio Grid");
  assert.equal(restoDeLaDireccion("Edificio Grid \u2060San Francisco", "Santiago"), "Edificio Grid, San Francisco");
  assert.equal(restoDeLaDireccion(null, "Santiago"), "");
});

test("al entrar un pedido se agrega el distrito sin perder la referencia, una sola vez y solo en Panamá", () => {
  assert.equal(agregarDistrito("PA", null, "David"), "⁠David");
  const con = agregarDistrito("PA", "Edificio Grid", "Santiago")!;
  assert.equal(con, "Edificio Grid ⁠Santiago");
  assert.equal(restoDeLaDireccion(con, "Santiago"), "Edificio Grid");
  assert.equal(agregarDistrito("PA", con, "Santiago"), null);
  assert.equal(agregarDistrito("CR", "Casa 1", "Escazú"), null);
  assert.equal(agregarDistrito("PA", "Casa 1", ""), null);
});
