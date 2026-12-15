import assert from "node:assert/strict";
import test from "node:test";
import { ESTADOS_DE_ANUNCIO, filtroDeEstados } from "./sincronizar";

test("los resultados de Meta se piden también de los anuncios archivados y borrados", () => {
  assert.ok(ESTADOS_DE_ANUNCIO.includes("ARCHIVED"));
  assert.ok(ESTADOS_DE_ANUNCIO.includes("DELETED"));
  const [f] = JSON.parse(filtroDeEstados());
  assert.equal(f.field, "ad.effective_status");
  assert.equal(f.operator, "IN");
  assert.deepEqual(f.value, ESTADOS_DE_ANUNCIO);
});
