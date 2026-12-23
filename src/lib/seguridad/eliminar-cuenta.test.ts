import assert from "node:assert/strict";
import test from "node:test";
import { correoDeCuentaEliminada, esCorreoDeCuentaEliminada, esErrorPorHistorial, nombreConservado } from "./eliminar-cuenta";

test("el correo de una cuenta eliminada no existe, es único por cuenta y se reconoce", () => {
  const a = correoDeCuentaEliminada("0198e5c2-1111-7aaa-bbbb-ccccdddd0001");
  const b = correoDeCuentaEliminada("0198e5c2-1111-7aaa-bbbb-ccccdddd0002");
  assert.match(a, /^eliminada-[0-9a-f]{32}@eliminada\.invalid$/);
  assert.notEqual(a, b);
  assert.equal(esCorreoDeCuentaEliminada(a), true);
  assert.equal(esCorreoDeCuentaEliminada("persona@gmail.com"), false);
  assert.equal(esCorreoDeCuentaEliminada(null), false);
});

test("el historial sigue con su nombre y, sin nombre, con su correo de antes", () => {
  assert.equal(nombreConservado({ nombre: " Susana ", email: "s@x.com" }), "Susana");
  assert.equal(nombreConservado({ nombre: null, email: "s@x.com" }), "s@x.com");
  assert.equal(nombreConservado({ nombre: "  ", email: "s@x.com" }), "s@x.com");
});

test("solo el error por historial pasa a eliminarse por dentro", () => {
  assert.equal(esErrorPorHistorial("Database error deleting user"), true);
  assert.equal(esErrorPorHistorial("User not found"), false);
  assert.equal(esErrorPorHistorial(undefined), false);
});
