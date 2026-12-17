import { test } from "node:test";
import assert from "node:assert/strict";
import { coincideClave, leerClaves, patronBusqueda, proponer } from "./donde-se-vende";

test("la clave exige todas sus palabras, sin acentos ni plurales", () => {
  const c = leerClaves("ceylan, canela de ceilan");
  assert.equal(coincideClave("Canela de Ceilán 60 cápsulas", c), true);
  assert.equal(coincideClave("Ceylán Cinnamon", c), true);
  assert.equal(coincideClave("Canela en polvo", c), false);
});

test("«-palabra» saca los que no son del tipo", () => {
  const c = leerClaves("maca -shampoo -aceite");
  assert.equal(coincideClave("Triple Maca 60 cápsulas", c), true);
  assert.equal(coincideClave("Karseell Maca Power Shampoo", c), false);
  assert.equal(coincideClave("Macadamia", c), false);
});

test("«D3+K2», «D3K2» y «K2 y D3» son lo mismo", () => {
  const c = leerClaves("d3 k2");
  for (const n of ["Vitamina D3+K2", "D3K2 gotas", "Grden K2 y D3"]) assert.equal(coincideClave(n, c), true, n);
  assert.equal(coincideClave("Vitamina D3 1000", c), false);
});

test("sin clave no coincide nada", () => {
  assert.equal(coincideClave("Maca", leerClaves("")), false);
});

test("el patrón usa la palabra más larga con comodines", () => {
  assert.equal(patronBusqueda(["canela", "de", "ceylan"]), "%c___l_%");
  assert.equal(patronBusqueda(["d3", "k2"]), "%d3%");
});

test("la propuesta", () => {
  assert.equal(proponer(false, 0), "falta_leer");
  assert.equal(proponer(true, 0), "pedir_prueba");
  assert.equal(proponer(true, 2), "revisar");
});
