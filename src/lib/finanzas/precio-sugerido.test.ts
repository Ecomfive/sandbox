import { test } from "node:test";
import assert from "node:assert/strict";
import { compraAnterior, sugerirPrecio } from "./precio-sugerido";

const h = [{ precio: 5.5, desde: "2026-11-01", por: null }];
const base = { costo: 4.6, llegada: "2026-12-20", historial: h, anterior: { id: "a", llegada: "2026-11-10", costo: 4 }, suplemento: false };

test("con precio previo mantiene el margen en dólares", () => {
  assert.deepEqual(sugerirPrecio(base), { precio: 6.1, motivo: "margen de la compra anterior: $1.50" });
});
test("un margen que da pérdida no se repite", () => {
  assert.equal(sugerirPrecio({ ...base, anterior: { id: "a", llegada: "2026-11-10", costo: 6 } })?.precio, 6.6);
});
test("sin precio previo, por tipo y costo", () => {
  const n = { ...base, historial: [], anterior: null };
  assert.equal(sugerirPrecio({ ...n, suplemento: true, costo: 4.99 })?.precio, 6.99);
  assert.equal(sugerirPrecio({ ...n, suplemento: true, costo: 5 })?.precio, 6.2);
  assert.equal(sugerirPrecio({ ...n, costo: 8 })?.precio, 10);
});
test("no inventa precio antes del primero cargado ni cambia el de esa misma fecha", () => {
  assert.equal(sugerirPrecio({ ...base, llegada: "2026-10-01" }), null);
  assert.equal(sugerirPrecio({ ...base, llegada: "2026-11-01" })?.precio, 5.5);
  assert.equal(sugerirPrecio({ ...base, costo: 0 }), null);
});
test("la compra anterior es la última que llegó antes", () => {
  const c = [{ id: "1", llegada: "2026-10-01", costo: 3 }, { id: "2", llegada: "2026-11-01", costo: 4 }, { id: "3", llegada: "2026-12-01", costo: 5 }, { id: "4", llegada: null, costo: 9 }];
  assert.equal(compraAnterior(c, { id: "3", llegada: "2026-12-01" })?.id, "2");
  assert.equal(compraAnterior(c, { id: "1", llegada: "2026-10-01" }), null);
});
