import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { enlaceDeAviso, idsDeEnlace, MAX_RESALTADOS } from "./aviso-sku-enlace";

const A = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
const B = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c";
const T = "01a1dabc-d6d0-7bf6-878d-1a124b7e33ab";

describe("enlace de un aviso de SKU", () => {
  test("sin productos concretos lleva solo a la tienda", () => {
    assert.equal(enlaceDeAviso(T, [], false), `/tienda-tiendas/productos?tienda=${T}`);
  });
  test("con productos los pone en «abrir» y pide revisar solo si hay un aviso en rojo", () => {
    assert.equal(enlaceDeAviso(T, [A, B], false), `/tienda-tiendas/productos?tienda=${T}&abrir=${A},${B}`);
    assert.equal(enlaceDeAviso(T, [A], true), `/tienda-tiendas/productos?tienda=${T}&abrir=${A}&ver=revisar`);
  });
  test("lo que no tiene forma de id no entra al enlace ni se repite", () => {
    assert.deepEqual(idsDeEnlace(`${A},${A},no-es-un-id,<script>,${B}`), [A, B]);
    assert.equal(enlaceDeAviso(T, ["x", "y"], true), `/tienda-tiendas/productos?tienda=${T}`);
  });
  test("acepta el parámetro como lista y respeta el tope", () => {
    assert.deepEqual(idsDeEnlace([A, B]), [A, B]);
    assert.deepEqual(idsDeEnlace(undefined), []);
    const muchos = Array.from({ length: 40 }, (_, i) => `0190a1b2-c3d4-7e5f-8a9b-${String(i).padStart(12, "0")}`);
    assert.equal(idsDeEnlace(muchos.join(",")).length, MAX_RESALTADOS);
  });
});
