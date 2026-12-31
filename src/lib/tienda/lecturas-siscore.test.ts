import assert from "node:assert/strict";
import test from "node:test";
import { diasQueCaben, extensionSinVentanas, HORAS_PARA_RECUPERAR, informeCortado, lecturaPorRecuperar, segundosRestantes, textoDeTiempo, VIVA_MS } from "./lecturas-siscore";

const ahora = Date.parse("2026-12-31T15:00:00Z");
const hace = (ms: number) => new Date(ahora - ms).toISOString();

test("una lectura cerrada como error y sin guardar se intenta recuperar", () => {
  assert.equal(lecturaPorRecuperar({ estado: "error", resumen: null, inicio: hace(3_600_000), avance_en: hace(3_000_000) }, ahora), true);
});

test("una lectura ya guardada o terminada no se toca", () => {
  assert.equal(lecturaPorRecuperar({ estado: "listo", resumen: { guias: 10 }, inicio: hace(3_600_000), avance_en: null }, ahora), false);
  assert.equal(lecturaPorRecuperar({ estado: "error", resumen: { guias: 10 }, inicio: hace(3_600_000), avance_en: null }, ahora), false);
});

test("una lectura en curso solo se recupera cuando dejó de avanzar", () => {
  assert.equal(lecturaPorRecuperar({ estado: "corriendo", resumen: null, inicio: hace(30 * 60_000), avance_en: hace(60_000) }, ahora), false);
  assert.equal(lecturaPorRecuperar({ estado: "corriendo", resumen: null, inicio: hace(30 * 60_000), avance_en: hace(VIVA_MS + 1000) }, ahora), true);
  assert.equal(lecturaPorRecuperar({ estado: "corriendo", resumen: null, inicio: hace(VIVA_MS + 1000), avance_en: null }, ahora), true);
});

test("una lectura vieja ya no se busca", () => {
  assert.equal(lecturaPorRecuperar({ estado: "error", resumen: null, inicio: hace((HORAS_PARA_RECUPERAR + 1) * 3_600_000), avance_en: null }, ahora), false);
  assert.equal(lecturaPorRecuperar({ estado: "error", resumen: null, inicio: "no es una fecha", avance_en: null }, ahora), false);
});

test("cuánto falta, al ritmo que lleva", () => {
  const inicio = ahora - 60_000;
  assert.equal(segundosRestantes(100, 400, inicio, ahora), 180);
  assert.equal(segundosRestantes(0, 400, inicio, ahora), null);
  assert.equal(segundosRestantes(400, 400, inicio, ahora), null);
  assert.equal(segundosRestantes(10, 400, ahora - 2000, ahora), null);
  assert.equal(segundosRestantes(10, 0, inicio, ahora), null);
});

test("el tiempo que falta, en palabras", () => {
  assert.equal(textoDeTiempo(3), "unos 5 s");
  assert.equal(textoDeTiempo(42), "unos 45 s");
  assert.equal(textoDeTiempo(61), "unos 2 min");
  assert.equal(textoDeTiempo(180), "unos 3 min");
  assert.equal(textoDeTiempo(7500), "más de 2 h");
});

test("la extensión que pide el informe por ventanas es la 0.16.3 o más", () => {
  assert.equal(extensionSinVentanas("0.16.2"), true);
  assert.equal(extensionSinVentanas("0.9.9"), true);
  assert.equal(extensionSinVentanas("0.16.3"), false);
  assert.equal(extensionSinVentanas("0.17.0"), false);
  assert.equal(extensionSinVentanas("1.0.0"), false);
  assert.equal(extensionSinVentanas(null), true);
});

test("cuántos días caben en un informe de 3000 guías", () => {
  assert.equal(diasQueCaben(35), 68);
  assert.equal(diasQueCaben(10), 120);
  assert.equal(diasQueCaben(0), 120);
  assert.equal(diasQueCaben(200), 30);
});

test("un informe con justo el tope y sin ventanas está cortado", () => {
  assert.equal(informeCortado(3000, null), true);
  assert.equal(informeCortado(2985, 1), true);
  assert.equal(informeCortado(3000, 7), false);
  assert.equal(informeCortado(2400, null), false);
});
