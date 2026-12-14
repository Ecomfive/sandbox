import assert from "node:assert/strict";
import { test } from "node:test";
import { alcanceDeRendimiento } from "./alcance";

test("un administrador ve a todo el equipo", () => {
  assert.equal(alcanceDeRendimiento(true, ["rendimiento"]), "todo");
});

test("quien supervisa la jornada y tiene Rendimiento ve solo a los asesores", () => {
  assert.equal(alcanceDeRendimiento(false, ["rendimiento", "tienda-jornada", "tienda-pedidos"]), "asesores");
});

test("sin los dos permisos no se abre", () => {
  assert.equal(alcanceDeRendimiento(false, ["rendimiento"]), "ninguno");
  assert.equal(alcanceDeRendimiento(false, ["tienda-jornada"]), "ninguno");
  assert.equal(alcanceDeRendimiento(false, []), "ninguno");
});
