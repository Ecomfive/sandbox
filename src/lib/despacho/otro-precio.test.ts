import { test } from "node:test";
import assert from "node:assert/strict";
import { MOTIVO_PRECIO_CHAT, ajusteDePrecio, leerMonto, leerPrecioCliente, leerRespuestaPrecio, porCobrarConAprobado } from "./otro-precio";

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

test("la Reportería toma el precio aprobado del pedido que lo pidió", () => {
  const fila = { precio_estado: "aprobado", precio_orden_id: "o1", precio_original: 39.99, precio_aprobado: 34.99, precio_motivo: "Precio ofrecido en el chat", precio_resuelto_en: "2026-12-29T15:00:00Z" };
  assert.deepEqual(ajusteDePrecio([fila], "o1"), { original: 39.99, aprobado: 34.99, diferencia: 5, motivo: "Precio ofrecido en el chat" });
  assert.equal(ajusteDePrecio([fila], "o2"), null);
  assert.equal(ajusteDePrecio([{ ...fila, precio_estado: "no_aprobado" }], "o1"), null);
});

test("el aviso de otro precio le llega a los asesores de esa tienda; si no tiene, a quien ve todas", async () => {
  const { aQuienAvisarPrecio } = await import("./otro-precio");
  const kenku = "11111111-1111-4111-8111-111111111111";
  const nuvo = "22222222-2222-4222-8222-222222222222";
  const personas = [{ id: "supervisa", tiendas: null }, { id: "asesor-kenku", tiendas: [kenku] }, { id: "asesor-nuvo", tiendas: [nuvo] }];
  assert.deepEqual(aQuienAvisarPrecio(personas, kenku), ["asesor-kenku"]);
  assert.deepEqual(aQuienAvisarPrecio(personas, "33333333-3333-4333-8333-333333333333"), ["supervisa"]);
});
