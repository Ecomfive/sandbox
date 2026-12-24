import assert from "node:assert/strict";
import test from "node:test";
import { MAX_VIEJAS, armarViejas, diaPanama } from "./viejas";

test("armarViejas: solo números y fechas válidas, sin terminadas ni repetidas, con tope", () => {
  const lista = armarViejas([
    { referencia_externa: "100", fecha: "2026-09-02", estado: "EN TRANSITO" },
    { referencia_externa: "100", fecha: "2026-09-02", estado: "EN TRANSITO" },
    { referencia_externa: "101", fecha: "2026-09-03T10:00:00Z", estado: "novedad" },
    { referencia_externa: "102", fecha: "2026-09-03", estado: "ENTREGADO" },
    { referencia_externa: "103", fecha: "2026-09-03", estado: " devolucion " },
    { referencia_externa: "ABC", fecha: "2026-09-03", estado: "NOVEDAD" },
    { referencia_externa: "104", fecha: "ayer", estado: "NOVEDAD" },
    { referencia_externa: "105", fecha: "2026-09-04", estado: null },
  ]);
  assert.deepEqual(lista, [[100, "2026-09-02"], [101, "2026-09-03"], [105, "2026-09-04"]]);
  const muchas = Array.from({ length: MAX_VIEJAS + 50 }, (_, i) => ({ referencia_externa: String(i + 1), fecha: "2026-09-02", estado: "NOVEDAD" }));
  assert.equal(armarViejas(muchas).length, MAX_VIEJAS);
});

test("armarViejas: una devolución sin confirmar por la bodega se vuelve a leer; la confirmada o sin leer, no", () => {
  const f = (n: string, c: unknown) => ({ referencia_externa: n, fecha: "2026-10-10", estado: "DEVOLUCION", devolucion_confirmada: c });
  assert.deepEqual(armarViejas([f("1", false), f("2", true), f("3", null)]), [[1, "2026-10-10"]]);
});

test("diaPanama: la fecha de Panamá, no la de UTC", () => {
  // 02:00 UTC del 20 dic = 21:00 del 19 dic en Panamá.
  assert.equal(diaPanama(0, Date.UTC(2026, 11, 20, 2)), "2026-12-19");
  assert.equal(diaPanama(30, Date.UTC(2026, 11, 20, 2)), "2026-11-19");
});
