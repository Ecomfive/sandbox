import { test } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_PRECIO_CHAT, leerMonto, leerPrecioCliente, leerRespuestaPrecio, porCobrarConAprobado } from "./otro-precio";

test("el precio que dice el cliente", () => {
  assert.equal(leerMonto("$34,99"), 34.99);
  assert.equal(leerMonto("abc"), null);
  assert.deepEqual(leerPrecioCliente("34.99", 39.99), { precio: 34.99 });
  assert.match((leerPrecioCliente("39.99", 39.99) as { error: string }).error, /cobra eso/);
  assert.match((leerPrecioCliente("", 39.99) as { error: string }).error, /Escribe/);
});

test("la respuesta de atención al cliente", () => {
  const p = { cliente: 34.99, original: 39.99 };
  assert.deepEqual(leerRespuestaPrecio("aprobar", null, null, p), { aprobado: 34.99, motivo: MOTIVO_PRECIO_CHAT });
  assert.deepEqual(leerRespuestaPrecio("no", null, "", p), { aprobado: null, motivo: null });
  assert.deepEqual(leerRespuestaPrecio("otro", "37", "Se le dio 5 % por la demora", p), { aprobado: 37, motivo: "Se le dio 5 % por la demora" });
  assert.match((leerRespuestaPrecio("otro", "37", "", p) as { error: string }).error, /motivo/);
  assert.match((leerRespuestaPrecio("otro", "40", "x y z", p) as { error: string }).error, /No aprobar/);
});

test("el por cobrar baja solo la diferencia", () => {
  assert.equal(porCobrarConAprobado(39.99, 39.99, 34.99), 34.99);
  // Dos pedidos en el mismo envío: 39.99 + 25 = 64.99; el de 39.99 queda en 34.99.
  assert.equal(porCobrarConAprobado(64.99, 39.99, 34.99), 59.99);
});
