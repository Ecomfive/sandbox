import assert from "node:assert/strict";
import test from "node:test";
import { esDelEquipo, remitentesPermitidos } from "./remitentes";

/** Como en Vercel: las variables del servidor son las del Espacio 1. */
function con(ids: string) {
  process.env.INSTAGRAM_REMITENTES = ids;
  try {
    return remitentesPermitidos();
  } finally {
    delete process.env.INSTAGRAM_REMITENTES;
  }
}

test("remitentes: solo el equipo y los IDs válidos de INSTAGRAM_REMITENTES", () => {
  const p = con("123456789, abc, 987654321 ,, ../x");
  assert.equal(esDelEquipo("1830660511438138", p), true);
  assert.equal(esDelEquipo("123456789", p), true);
  assert.equal(esDelEquipo("987654321", p), true);
  assert.equal(esDelEquipo("abc", p), false);
  assert.equal(esDelEquipo("999", p), false);
  assert.equal(esDelEquipo("555555555", remitentesPermitidos({})), false);
  // En otro espacio, el equipo del Espacio 1 no cuenta: solo quien él puso.
  assert.deepEqual([...remitentesPermitidos({ INSTAGRAM_REMITENTES: "123456789" })], ["123456789"]);
});
