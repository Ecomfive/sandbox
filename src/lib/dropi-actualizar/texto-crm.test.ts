import assert from "node:assert/strict";
import test from "node:test";
import { textoCrm } from "./ingerir-pedidos";

test("textoCrm: dice cuántos pedidos cambiaron en el CRM, y nada si esa parte falló", () => {
  assert.equal(textoCrm(null), "");
  assert.equal(textoCrm(0), " · el CRM ya estaba al día");
  assert.equal(textoCrm(1), " · 1 pedido nuevo o con cambios en el CRM");
  assert.equal(textoCrm(310), " · 310 pedidos nuevos o con cambios en el CRM");
});
