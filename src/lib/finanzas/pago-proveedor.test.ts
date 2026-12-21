import assert from "node:assert/strict";
import { test } from "node:test";
import { codigoPagoProveedor, revisarLineasProveedor } from "./pago-proveedor";

const existen = new Set(["fin:a", "fin:b", "fin:c"]);

test("código del pago al proveedor", () => {
  assert.equal(codigoPagoProveedor(7), "PROV-0007");
  assert.equal(codigoPagoProveedor(null), "PROV");
});

test("revisarLineasProveedor: suma el total de las órdenes del mismo pago", () => {
  const r = revisarLineasProveedor([{ clave: "fin:a", monto: "1950.5" }, { clave: "fin:b", monto: 1000 }], existen, new Map());
  assert.deepEqual(r, { lineas: [{ clave: "fin:a", monto: 1950.5 }, { clave: "fin:b", monto: 1000 }], total: 2950.5 });
});

test("revisarLineasProveedor: rechaza vacíos, repetidas, sin monto, inexistentes y las que ya están en otro pago", () => {
  assert.ok("error" in revisarLineasProveedor([], existen, new Map()));
  assert.ok("error" in revisarLineasProveedor([{ clave: "fin:a", monto: 1 }, { clave: "fin:a", monto: 2 }], existen, new Map()));
  assert.ok("error" in revisarLineasProveedor([{ clave: "fin:a", monto: 0 }], existen, new Map()));
  assert.ok("error" in revisarLineasProveedor([{ clave: "fin:z", monto: 5 }], existen, new Map()));
  const r = revisarLineasProveedor([{ clave: "fin:c", monto: 5 }], existen, new Map([["fin:c", "PROV-0002"]]), () => "ECOM01-0001");
  assert.deepEqual(r, { error: "ECOM01-0001 ya está en el pago al proveedor PROV-0002: quítala de ahí primero." });
});
