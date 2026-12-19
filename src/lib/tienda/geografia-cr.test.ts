import { test } from "node:test";
import assert from "node:assert/strict";
import { GEOGRAFIA_CR, cantonCR, distritoCR, distritosCR, provinciaCR, provinciaDeCanton } from "./geografia-cr";

test("la geografía es la de Drop: 7 provincias y 84 cantones", () => {
  assert.equal(Object.keys(GEOGRAFIA_CR).length, 7);
  assert.equal(Object.values(GEOGRAFIA_CR).reduce((n, c) => n + Object.keys(c).length, 0), 84);
});

test("encuentra el nombre exacto sin importar tildes ni mayúsculas", () => {
  assert.equal(provinciaCR("limon"), "Limón");
  assert.equal(cantonCR("Puntarenas", "esparza"), "Esparza");
  assert.equal(distritoCR("Puntarenas", "Esparza", "espiritu  santo"), "Espíritu Santo");
  assert.equal(distritoCR("Puntarenas", "Esparza", "Pavas"), null);
  assert.equal(cantonCR("Cartago", "Esparza"), null);
});

test("los distritos van sin repetir", () => {
  const d = distritosCR("Alajuela", "Grecia");
  assert.equal(new Set(d).size, d.length);
});

test("la provincia de un cantón solo si es única", () => {
  assert.equal(provinciaDeCanton("Esparza"), "Puntarenas");
  assert.equal(provinciaDeCanton("San Rafael"), "Heredia");
  assert.equal(provinciaDeCanton("Desamparados"), "San José");
});
