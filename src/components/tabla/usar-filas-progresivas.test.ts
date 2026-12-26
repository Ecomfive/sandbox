import assert from "node:assert/strict";
import { test } from "node:test";
import { esLaMismaLista, FILAS_AL_INSTANTE, FILAS_POR_TANDA } from "./usar-filas-progresivas";

test("las tandas son chicas frente a una lista grande y la primera cabe al instante", () => {
  assert.ok(FILAS_AL_INSTANTE >= 50 && FILAS_AL_INSTANTE <= 200);
  assert.ok(FILAS_POR_TANDA >= 50 && FILAS_POR_TANDA <= 300);
  // 1.573 pedidos: la primera tanda al instante y el resto en pocas tandas.
  assert.ok(Math.ceil((1573 - FILAS_AL_INSTANTE) / FILAS_POR_TANDA) <= 12);
});

test("una lista leída otra vez con las mismas filas es la misma lista; otra tienda o un orden distinto no", () => {
  const clave = (f: { id: string }) => f.id;
  const a = Array.from({ length: 300 }, (_, i) => ({ id: "p" + i }));
  const otraCopia = a.map((f) => ({ ...f }));
  assert.equal(esLaMismaLista(a, otraCopia, clave), true);
  assert.equal(esLaMismaLista(a, a), true);
  assert.equal(esLaMismaLista(a, otraCopia), false, "sin clave solo vale la misma referencia");
  assert.equal(esLaMismaLista(a, otraCopia.slice(0, 299), clave), false, "otro largo");
  assert.equal(esLaMismaLista(a, [...otraCopia].reverse(), clave), false, "otro orden");
  assert.equal(esLaMismaLista(a, Array.from({ length: 300 }, (_, i) => ({ id: "q" + i })), clave), false, "otras filas");
  assert.equal(esLaMismaLista([], [], clave), true);
  assert.equal(esLaMismaLista([], [{ id: "x" }], clave), false);
});
