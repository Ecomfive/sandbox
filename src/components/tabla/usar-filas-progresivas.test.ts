import assert from "node:assert/strict";
import { test } from "node:test";
import { FILAS_AL_INSTANTE, FILAS_POR_TANDA } from "./usar-filas-progresivas";

test("las tandas son chicas frente a una lista grande y la primera cabe al instante", () => {
  assert.ok(FILAS_AL_INSTANTE >= 50 && FILAS_AL_INSTANTE <= 200);
  assert.ok(FILAS_POR_TANDA >= 50 && FILAS_POR_TANDA <= 300);
  // 1.573 pedidos: la primera tanda al instante y el resto en pocas tandas.
  assert.ok(Math.ceil((1573 - FILAS_AL_INSTANTE) / FILAS_POR_TANDA) <= 12);
});
