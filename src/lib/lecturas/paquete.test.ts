import assert from "node:assert/strict";
import { test } from "node:test";
import { desempacar, empacar } from "./paquete";

test("lo que viaja por /api/lecturas llega igual: fechas, mapas, conjuntos y nulos", () => {
  const dato = { cuando: new Date("2026-12-07T10:00:00Z"), mapa: new Map([["a", { n: 1 }]]), ids: new Set([1, 2]), nada: null, lista: [{ x: "y" }] };
  assert.deepEqual(desempacar(empacar(dato)), dato);
});

test("una respuesta vacía llega como null", () => {
  assert.equal(desempacar(empacar(undefined)), null);
});
