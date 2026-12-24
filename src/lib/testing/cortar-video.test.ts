import assert from "node:assert/strict";
import { test } from "node:test";
import { segundoDeCorte } from "./cortar-video";
import type { Hallazgo } from "./revision-video";

const h = (segundo: number | null, tipo: Hallazgo["tipo"] = "oferta"): Hallazgo => ({ tipo, texto: "ENVIO GRATIS", donde: "texto en pantalla", segundo });

test("corta un poco antes del primer hallazgo del final", () => {
  assert.equal(segundoDeCorte([h(20), h(18), h(21)], 23), 16.5);
  assert.equal(segundoDeCorte([h(46), h(50)], 52), 44.5);
});

test("un «1:06» escrito como 106 se entiende si el video dura menos", () => {
  assert.equal(segundoDeCorte([h(106)], 71), 64.5);
  assert.equal(segundoDeCorte([h(105)], 91), 63.5);
  assert.equal(segundoDeCorte([h(105)], 119), 103.5);
  assert.equal(segundoDeCorte([h(190)], 71), null);
});

test("no corta si quedaría muy corto, si algo no tiene segundo o si no hay hallazgos", () => {
  assert.equal(segundoDeCorte([h(9)], 30), null);
  assert.equal(segundoDeCorte([h(20), h(null)], 30), null);
  assert.equal(segundoDeCorte([], 30), null);
  assert.equal(segundoDeCorte([h(40)], 30), null);
});
