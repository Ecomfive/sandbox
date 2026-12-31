import assert from "node:assert/strict";
import test from "node:test";
import { esOrigenDeMarca, ORIGENES_DE_MARCA, textoDeOrigen } from "./origen-marca";

test("solo se aceptan los orígenes conocidos", () => {
  for (const o of ORIGENES_DE_MARCA) assert.equal(esOrigenDeMarca(o), true);
  assert.equal(esOrigenDeMarca("otro"), false);
  assert.equal(esOrigenDeMarca(null), false);
  assert.equal(esOrigenDeMarca(undefined), false);
});

test("cada origen tiene su texto y uno desconocido no dice nada", () => {
  for (const o of ORIGENES_DE_MARCA) assert.notEqual(textoDeOrigen(o), "");
  assert.equal(textoDeOrigen("chat"), "dentro del chat");
  assert.equal(textoDeOrigen("lista"), "con el botón de la lista");
  assert.equal(textoDeOrigen(null), "");
  assert.equal(textoDeOrigen("xyz"), "");
});
