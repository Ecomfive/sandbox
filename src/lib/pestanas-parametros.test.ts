import assert from "node:assert/strict";
import { test } from "node:test";
import { hrefDePestana } from "./pestanas";

test("al cambiar de pestaña en Anuncios Meta se conserva la cuenta y el periodo, y nada más", () => {
  const actual = new URLSearchParams("cuenta=abc&periodo=30&abrir=campana1&faltan=1");
  assert.equal(hrefDePestana("/anuncios-meta/productos", "/anuncios-meta", actual), "/anuncios-meta/productos?cuenta=abc&periodo=30");
  assert.equal(hrefDePestana("/anuncios-meta/productos", "/anuncios-meta", new URLSearchParams()), "/anuncios-meta/productos");
  assert.equal(hrefDePestana("/compras/dashboard", "/compras", actual), "/compras/dashboard");
});
