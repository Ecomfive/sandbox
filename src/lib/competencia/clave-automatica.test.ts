import assert from "node:assert/strict";
import { test } from "node:test";
import { claveDesdeNombre } from "./clave-automatica";

test("la clave sale de las 3 primeras palabras con sentido", () => {
  assert.equal(claveDesdeNombre("Organizador De Gorras Para Pared"), "organizador gorra pared");
  assert.equal(claveDesdeNombre("Maca Mens Power"), "maca men power");
});

test("sin números, medidas, paréntesis ni «2x1»", () => {
  assert.equal(claveDesdeNombre("Liposomal Nicotinamide Riboside + Resveratrol (900 mg, 80 Cap)"), "liposomal nicotinamide riboside");
  assert.equal(claveDesdeNombre("AdipoZero 2x1"), "adipozero");
  assert.equal(claveDesdeNombre("Kit Destornillador Magnetico 24 Pcs"), "destornillador magnetico");
});

test("un nombre sin palabras con sentido no da clave", () => {
  assert.equal(claveDesdeNombre("2x1 24"), null);
});
