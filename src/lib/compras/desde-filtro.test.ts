import { test } from "node:test";
import assert from "node:assert/strict";
import { compraLlevaProducto, sugeridoDesdeFiltro } from "./desde-filtro";

const SKU = "01a1364c-e3a9-756d-ab58-433660420bfb";

test("sugeridoDesdeFiltro: producto, cantidad y costo cuando están", () => {
  assert.deepEqual(sugeridoDesdeFiltro({ sku_maestro_id: SKU, qty_producto: 1008, precio_unitario: "7.35" }), { skuId: SKU, cantidad: 1008, costo: 7.35 });
});

test("sugeridoDesdeFiltro: sin cantidad ni precio deja los campos vacíos", () => {
  assert.deepEqual(sugeridoDesdeFiltro({ sku_maestro_id: SKU, qty_producto: null, precio_unitario: null }), { skuId: SKU, cantidad: 0, costo: null });
  assert.deepEqual(sugeridoDesdeFiltro({ sku_maestro_id: SKU, qty_producto: 0, precio_unitario: 0 }), { skuId: SKU, cantidad: 0, costo: null });
});

test("sugeridoDesdeFiltro: sin producto elegido no hay compra que abrir", () => {
  assert.equal(sugeridoDesdeFiltro({ sku_maestro_id: null, qty_producto: 10, precio_unitario: 1 }), null);
  assert.equal(sugeridoDesdeFiltro({ sku_maestro_id: "no-es-uuid", qty_producto: 10, precio_unitario: 1 }), null);
});

test("compraLlevaProducto: el producto o una de sus variantes", () => {
  assert.equal(compraLlevaProducto(SKU, [], [SKU]), true);
  assert.equal(compraLlevaProducto(SKU, ["v1"], [null, "v1"]), true);
  assert.equal(compraLlevaProducto(SKU, ["v1"], ["otro"]), false);
  assert.equal(compraLlevaProducto(SKU, [], []), false);
});
