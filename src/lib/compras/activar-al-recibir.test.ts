import assert from "node:assert/strict";
import test from "node:test";
import { activarAlRecibir, ESTADOS_QUE_SE_ACTIVAN } from "./activar-al-recibir";

test("Inactivo, Descontinuado y Test pasan a Activo al recibirse", () => {
  assert.equal(activarAlRecibir("inactivo"), true);
  assert.equal(activarAlRecibir("descontinuado"), true);
  assert.equal(activarAlRecibir("test"), true);
});

test("un producto Activo no se toca, ni un estado que no existe", () => {
  assert.equal(activarAlRecibir("fisico"), false);
  assert.equal(activarAlRecibir("otro"), false);
  assert.equal(activarAlRecibir(""), false);
  assert.equal(activarAlRecibir(null), false);
  assert.equal(activarAlRecibir(undefined), false);
});

test("no se cuela una propiedad heredada como si fuera un estado", () => {
  assert.equal(activarAlRecibir("toString"), false);
  assert.equal(activarAlRecibir("constructor"), false);
});

test("cada estado que se activa tiene su nombre para la auditoría", () => {
  assert.deepEqual(ESTADOS_QUE_SE_ACTIVAN, { inactivo: "Inactivo", descontinuado: "Descontinuado", test: "Test" });
});
