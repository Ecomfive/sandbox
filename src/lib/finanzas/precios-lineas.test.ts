import assert from "node:assert/strict";
import test from "node:test";
import { cambiosDePrecio } from "./precios-lineas";
import { ordenDeShopify, precioDeLinea } from "./shopify";

const cruda = (linea: Record<string, unknown>) => ({ name: "#1", created_at: "2026-12-05T15:00:00Z", total_price: "50.00", subtotal_price: "50.00", line_items: [{ title: "Producto inventado", quantity: 2, sku: "1", ...linea }] });

test("el precio de una línea descuenta su parte del descuento", () => {
  assert.equal(precioDeLinea({ price: "30.00", quantity: 2, discount_allocations: [{ amount: "10.00" }] }), 25);
  assert.equal(precioDeLinea({ price: "0.00", quantity: 1 }), 0);
  assert.equal(precioDeLinea({ quantity: 1 }), null);
});

test("el precio viaja con la orden sin cambiar su huella: nada ya guardado se reescribe", () => {
  const sin = ordenDeShopify("TIENDA", cruda({}))!;
  const con = ordenDeShopify("TIENDA", cruda({ price: "25.00" }))!;
  assert.deepEqual([sin.precios, con.precios], [{}, { 1: 25 }]);
  assert.equal(sin.huella_contenido, con.huella_contenido);
});

test("solo se escribe el precio que falta o cambió, y nunca en un pedido de la Matriz", () => {
  const ordenes = [{ origen_clave: "a", precios: { 1: 25, 2: 5 } }, { origen_clave: "b", precios: { 1: 9 } as Record<number, number> }];
  const g = [
    { id: "A", origen_clave: "a", origen: "shopify", lineas: [{ linea: 1, precio: null }, { linea: 2, precio: "5.00" }, { linea: 3, precio: null }] },
    { id: "B", origen_clave: "b", origen: "matriz.xlsx", lineas: [{ linea: 1, precio: null }] },
  ];
  assert.deepEqual(cambiosDePrecio(ordenes, g), [{ orden_id: "A", linea: 1, precio: 25 }]);
});
