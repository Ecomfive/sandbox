import assert from "node:assert/strict";
import test from "node:test";
import { activarAlRecibir, dejadoAPropositoDe } from "./activar-al-recibir";

test("lo que una persona dejó Inactivo o Descontinuado cuenta como decidido a propósito", () => {
  assert.equal(dejadoAPropositoDe("Inactivo"), true);
  assert.equal(dejadoAPropositoDe("Inactivo (desde Compras)"), true);
  assert.equal(dejadoAPropositoDe("Descontinuado"), true);
  assert.equal(dejadoAPropositoDe("Activo"), false);
  assert.equal(dejadoAPropositoDe("Activo (desde Compras)"), false);
  assert.equal(dejadoAPropositoDe("Test"), false);
  assert.equal(dejadoAPropositoDe(null), false);
  assert.equal(dejadoAPropositoDe(undefined), false);
});

test("un producto Inactivo sin cambios de estado suyos se activa al recibirlo", () => {
  assert.equal(activarAlRecibir("inactivo", []), true);
});

test("uno que estuvo Activo y nadie lo dejó Inactivo en su historial también se activa", () => {
  assert.equal(activarAlRecibir("inactivo", ["Test", "Activo"]), true);
});

test("uno que una persona pasó a Inactivo o a Descontinuado se queda como lo decidió", () => {
  assert.equal(activarAlRecibir("inactivo", ["Activo", "Inactivo"]), false);
  assert.equal(activarAlRecibir("inactivo", ["Descontinuado", "Activo"]), false);
});

test("Descontinuado, Test y Activo no se tocan", () => {
  assert.equal(activarAlRecibir("descontinuado", []), false);
  assert.equal(activarAlRecibir("test", []), false);
  assert.equal(activarAlRecibir("fisico", []), false);
  assert.equal(activarAlRecibir(null, []), false);
});
