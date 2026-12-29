import assert from "node:assert/strict";
import { test } from "node:test";
import { conMarca, sinMarca, type Marcable } from "./marca-comprado";

const gafa: Marcable = { estado: "no", comprado: false, pareceA: "Lo vendemos en Dropi: «P-DR LENTES TR90 +1.00»", tipoRef: null, marcado: null };

test("marcarlo lo deja como «Ya comprado» y deshacer lo devuelve a como estaba", () => {
  const m = conMarca(gafa, "Hernán");
  assert.equal(m.estado, "tenemos");
  assert.equal(m.comprado, true);
  assert.equal(m.pareceA, null);
  assert.equal(m.marcado?.por, "Hernán");
  assert.deepEqual(sinMarca(m), gafa);
  const privado: Marcable = { ...gafa, estado: "privado", pareceA: null };
  assert.deepEqual(sinMarca(conMarca(privado, "Hernán")), privado);
});

test("lo que solo estaba en Producto o en un test también se puede marcar, y conserva de dónde sale", () => {
  const enProducto: Marcable = { estado: "tenemos", comprado: false, pareceA: null, tipoRef: "producto", marcado: null };
  const m = conMarca(enProducto, "Hernán");
  assert.equal(m.comprado, true);
  assert.equal(m.tipoRef, "producto");
  assert.deepEqual(sinMarca(m), enProducto);
});

test("lo que el sistema ya reconoce no cambia, y marcar dos veces no pierde cómo estaba", () => {
  const nuestro: Marcable = { estado: "nuestro", comprado: true, pareceA: null, tipoRef: null, marcado: null };
  assert.equal(conMarca(nuestro, "Hernán"), nuestro);
  assert.equal(sinMarca(nuestro), nuestro);
  assert.deepEqual(sinMarca(conMarca(conMarca(gafa, "Hernán"), "Luis")), gafa);
});
