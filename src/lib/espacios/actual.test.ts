import { test } from "node:test";
import assert from "node:assert/strict";
import { elegirEspacio } from "./actual";
import { ESPACIO_1_ID } from "./constantes";

const E2 = "22222222-2222-4222-8222-222222222222";
const E3 = "33333333-3333-4333-8333-333333333333";
const filas = [
  { id: E2, nombre: "Tiendas Latam 2", rolId: "r2" },
  { id: ESPACIO_1_ID, nombre: "Tiendas Latam | Mi Reto Digital", rolId: "r1" },
];

test("sin cookie entra al Espacio 1 si es miembro", () => assert.equal(elegirEspacio(filas, undefined)?.id, ESPACIO_1_ID));
test("la cookie de un espacio donde es miembro manda", () => assert.equal(elegirEspacio(filas, E2)?.rolId, "r2"));
test("una cookie de un espacio al que NO pertenece se ignora", () => assert.equal(elegirEspacio(filas, E3)?.id, ESPACIO_1_ID));
test("una cookie rara se ignora", () => assert.equal(elegirEspacio(filas, "'; drop table x; --")?.id, ESPACIO_1_ID));
test("sin Espacio 1 entra al primero por nombre", () => assert.equal(elegirEspacio([filas[0]], undefined)?.id, E2));
test("sin ningún espacio no hay espacio", () => assert.equal(elegirEspacio([], E2), null));
test("el selector solo lista los suyos", () => assert.deepEqual(elegirEspacio([filas[0]], E3)?.todos.map((t) => t.id), [E2]));
