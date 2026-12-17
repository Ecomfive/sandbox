import assert from "node:assert/strict";
import { test } from "node:test";
import { tiendaDelAsesor } from "./automaticos";

const tiendas = [
  { id: "t-kenku", nombre: "Kenku" },
  { id: "t-oferfy", nombre: "Oferfy" },
  { id: "t-nuvo", nombre: "Nuvo" },
];

test("la tienda de una asesora sale de las unidades que tiene permitidas (17 dic 2026)", () => {
  assert.equal(tiendaDelAsesor([{ id: "u1", nombre: "OFERFY PAN" }], tiendas), "t-oferfy");
  assert.equal(tiendaDelAsesor([{ id: "u2", nombre: "KENKU" }], tiendas), "t-kenku");
  assert.equal(tiendaDelAsesor([{ id: "u3", nombre: "NUVO PAN" }], tiendas), "t-nuvo");
});

test("con varias unidades se toma la primera tienda por su orden, y sin coincidencia no se adivina", () => {
  assert.equal(
    tiendaDelAsesor(
      [
        { id: "u1", nombre: "NUVO PAN" },
        { id: "u2", nombre: "KENKU" },
      ],
      tiendas,
    ),
    "t-kenku",
  );
  assert.equal(tiendaDelAsesor([{ id: "u9", nombre: "OTRA EMPRESA" }], tiendas), null);
  assert.equal(tiendaDelAsesor([], tiendas), null);
});
