import assert from "node:assert/strict";
import { test } from "node:test";
import { leerLectura } from "./lectura-comprobante";

const HOY = "2026-12-26";
const leer = (o: Record<string, unknown>) => leerLectura(`Aquí va:\n${JSON.stringify(o)}`, HOY);

test("lee los datos del comprobante y descarta lo que no tiene forma", () => {
  const r = leer({ tipo: "mipos", monto: "$1,037.98", fecha: "2026-12-02", hora: "9:05", autorizacion: 123456, ultimos4: "**** 4321", orden: "150511", inmediata: "sí" });
  assert.ok(!("error" in r));
  assert.deepEqual([r.monto, r.fecha, r.hora, r.autorizacion, r.ultimos4, r.inmediata], [1037.98, "2026-12-02", "09:05", "123456", "4321", false]);
});

test("una fecha futura, vieja o imposible queda vacía", () => {
  for (const f of ["2027-01-01", "2024-01-01", "2026-13-40", "02/12/2026"]) {
    const r = leer({ tipo: "deposito", monto: 10, fecha: f });
    assert.ok(!("error" in r));
    assert.equal(r.fecha, null, f);
  }
});

test("sin monto, o si no es un comprobante, da el motivo", () => {
  assert.ok("error" in leer({ tipo: "yappy", monto: null }));
  assert.ok("error" in leer({ tipo: "gato", monto: 5 }));
  assert.ok("error" in leerLectura("no puedo", HOY));
});
