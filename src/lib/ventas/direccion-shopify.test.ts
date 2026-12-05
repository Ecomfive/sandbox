import assert from "node:assert/strict";
import test from "node:test";
import { restoDeLaDireccion, segundaLineaConDistrito } from "./direccion-shopify";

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
