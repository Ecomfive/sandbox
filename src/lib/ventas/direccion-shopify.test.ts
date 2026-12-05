import assert from "node:assert/strict";
import test from "node:test";
import { restoDeLaDireccion } from "./direccion-shopify";

test("al leer, la ciudad que se repite como distrito no se agrega a la dirección", () => {
  assert.equal(restoDeLaDireccion("David", "David"), "");
  assert.equal(restoDeLaDireccion("\u2060david", "David"), "");
  assert.equal(restoDeLaDireccion("Edificio Grid, Santiago", "Santiago"), "Edificio Grid");
  assert.equal(restoDeLaDireccion("Edificio Grid, San Francisco", "Santiago"), "Edificio Grid, San Francisco");
  assert.equal(restoDeLaDireccion("Casa 4, al lado de la escuela", "David"), "Casa 4, al lado de la escuela");
  assert.equal(restoDeLaDireccion(null, "Santiago"), "");
});
