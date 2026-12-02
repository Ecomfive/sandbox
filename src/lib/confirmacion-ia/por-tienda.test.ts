import assert from "node:assert/strict";
import test from "node:test";
import { unidadesConIa } from "./por-tienda";

test("solo las unidades de las tiendas con la IA encendida", () => {
  const tiendas = [
    { nombre: "Kenku", ia_confirma: true },
    { nombre: "Oferfy", ia_confirma: false },
    { nombre: "Nuvo", ia_confirma: null },
    { nombre: "ClickSi" },
  ];
  const unidades = [
    { id: "u1", nombre: "KENKU" },
    { id: "u2", nombre: "OFERFY PAN" },
    { id: "u3", nombre: "NUVO" },
    { id: "u4", nombre: "CLICKSI" },
  ];
  assert.deepEqual(unidadesConIa(tiendas, unidades), ["u1"]);
  assert.deepEqual(unidadesConIa([], unidades), []);
});
