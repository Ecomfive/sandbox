import assert from "node:assert/strict";
import test from "node:test";
import { debePreguntarIA, HORAS_SIN_VOLVER_A_PREGUNTAR } from "./ia-chat";

const ahora = Date.parse("2026-12-23T18:00:00Z");

test("se pregunta si la IA sigue activa y nadie ha decidido", () => {
  assert.equal(debePreguntarIA({ botPausado: false, decididoEn: null, ahora }), true);
});

test("no se pregunta si la IA ya está apagada", () => {
  assert.equal(debePreguntarIA({ botPausado: true, decididoEn: null, ahora }), false);
});

test("una respuesta reciente vale unas horas; pasado el plazo se vuelve a preguntar", () => {
  assert.equal(debePreguntarIA({ botPausado: false, decididoEn: ahora - 3_600_000, ahora }), false);
  assert.equal(debePreguntarIA({ botPausado: false, decididoEn: ahora - (HORAS_SIN_VOLVER_A_PREGUNTAR + 1) * 3_600_000, ahora }), true);
});
