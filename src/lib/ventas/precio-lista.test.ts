import assert from "node:assert/strict";
import test from "node:test";
import { cambiosDePrecioLista, subtotalDeLista } from "./precio-lista";

test("el subtotal de lista es el de Shopify: líneas a su precio de lista, si la cuenta cierra con el descuento", () => {
  // NV2301 de Nuvo Costa Rica: ₡19.900 + ₡15.900, descuento ₡11.000, subtotal guardado (después del descuento) ₡24.800.
  const lineas = [{ cantidad: 1, precio_lista: 19900 }, { cantidad: 1, precio_lista: 15900 }];
  assert.equal(subtotalDeLista(lineas, 11000, 24800), 35800);
  // Sin descuento es el mismo número.
  assert.equal(subtotalDeLista([{ cantidad: 2, precio_lista: 10 }], 0, 20), 20);
  assert.equal(subtotalDeLista([{ cantidad: 2, precio_lista: 10 }], null, 20), 20);
});

test("el subtotal de lista no se inventa: falta el precio de una línea o la cuenta no cierra", () => {
  assert.equal(subtotalDeLista([{ cantidad: 1, precio_lista: 19900 }, { cantidad: 1, precio_lista: null }], 11000, 24800), null);
  assert.equal(subtotalDeLista([{ cantidad: 1, precio_lista: 19900 }, { cantidad: 1 }], 11000, 24800), null);
  // Un descuento de envío u otro que no cuadra con el subtotal: se deja el número guardado.
  assert.equal(subtotalDeLista([{ cantidad: 1, precio_lista: 19900 }, { cantidad: 1, precio_lista: 15900 }], 12000, 24800), null);
  assert.equal(subtotalDeLista([], 0, 0), null);
  assert.equal(subtotalDeLista([{ cantidad: 1, precio_lista: 10 }], 0, null), null);
});

test("los precios de lista que faltan o cambiaron, solo de pedidos de Shopify", () => {
  const guardadas = [
    { id: "a", origen_clave: "k1", origen: "shopify", lineas: [{ linea: 1, precio_lista: null }, { linea: 2, precio_lista: "15900.00" }] },
    { id: "b", origen_clave: "k2", origen: "matriz", lineas: [{ linea: 1, precio_lista: null }] },
  ];
  const ordenes: { origen_clave: string; precios_lista?: Record<number, number> }[] = [
    { origen_clave: "k1", precios_lista: { 1: 19900, 2: 15900 } },
    { origen_clave: "k2", precios_lista: { 1: 5 } },
    { origen_clave: "k3", precios_lista: { 1: 5 } },
    { origen_clave: "k1", precios_lista: undefined },
  ];
  // La línea 2 ya está; la de la Matriz y la que no existe no se tocan.
  assert.deepEqual(cambiosDePrecioLista(ordenes, guardadas), [{ orden_id: "a", linea: 1, precio_lista: 19900 }]);
});
