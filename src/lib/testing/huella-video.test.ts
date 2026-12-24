import assert from "node:assert/strict";
import { test } from "node:test";
import { huellaDeVideo, mismoVideo } from "./huella-video";

const escena = (semilla: number, n: number) => Array.from({ length: n }, (_, i) => Math.round(900 + 150 * Math.sin(i * 0.7 + semilla) + 90 * Math.sin(i * semilla * 1.3)));

test("el mismo video comprimido de nuevo, sin el final o corrido un segundo es el mismo", () => {
  const a = escena(2, 140);
  assert.equal(mismoVideo(a, a), true);
  assert.equal(mismoVideo(a, a.map((x) => Math.round(x * 0.97) - 12)), true);
  assert.equal(mismoVideo(a, a.slice(0, 90)), true);
  assert.equal(mismoVideo(a, a.slice(4)), true);
});

test("otro video, uno muy corto o uno que no se pudo leer no cuentan como repetidos", async () => {
  assert.equal(mismoVideo(escena(2, 140), escena(5, 140)), false);
  assert.equal(mismoVideo(escena(2, 10), escena(2, 10)), false);
  assert.equal(mismoVideo([], []), false);
  assert.deepEqual(await huellaDeVideo(new Uint8Array([1, 2, 3])), []);
});
