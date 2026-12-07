import assert from "node:assert/strict";
import { test } from "node:test";
import { conMemoDeLectura, unaVezPorLectura } from "./memo-lectura";

test("dentro de una lectura se pregunta una vez; en otra petición, otra vez", async () => {
  let veces = 0;
  const quien = () => unaVezPorLectura("sesion", async () => ++veces);
  const [a, b] = await conMemoDeLectura(async () => [await quien(), await quien()]);
  assert.deepEqual([a, b], [1, 1]);
  assert.equal(await conMemoDeLectura(quien), 2);
});

test("dos peticiones a la vez no se comparten la memoria", async () => {
  const quien = (nombre: string) =>
    conMemoDeLectura(async () => {
      await new Promise((r) => setTimeout(r, 5));
      return unaVezPorLectura("sesion", async () => nombre);
    });
  assert.deepEqual(await Promise.all([quien("ana"), quien("luis")]), ["ana", "luis"]);
});

test("fuera de una lectura no se guarda nada", async () => {
  let veces = 0;
  const contar = () => unaVezPorLectura("sesion", async () => ++veces);
  await contar();
  assert.equal(await contar(), 2);
});
