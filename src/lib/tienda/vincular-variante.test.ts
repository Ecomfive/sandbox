import assert from "node:assert/strict";
import test from "node:test";
import { buscadorPorSku } from "./vincular-variante";

test("un SKU con la barra mal puesta se une a su producto, no al del N.º que parece", () => {
  const buscar = buscadorPorSku([
    { id: "a", codigo: "7DAYS/GOTAS/HONGOS", numero: 4, padreId: null },
    { id: "b", codigo: "OTRO/PRODUCTO", numero: 47, padreId: null },
  ]);
  assert.equal(buscar("0004/7DAYS/GOTAS/HONGOS"), "a");
  assert.equal(buscar("00047/DAYS/GOTAS/HONGOS"), "a");
  assert.equal(buscar("0047/OTRO/PRODUCTO"), "b");
});
