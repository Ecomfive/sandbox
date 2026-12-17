import assert from "node:assert/strict";
import { test } from "node:test";
import { renglonesCompensacion, revisarCargo, revisarTransferencia, saldoDelPar, saldosEntreTiendas, type MovTiendas } from "./cuentas-tiendas";

const mov = (o: Partial<MovTiendas>): MovTiendas => ({ id: "x", acreedor: "kenku", deudor: "oferfy", tipo: "cargo", fecha: "2026-12-01", monto: 100, concepto: null, movimientoId: null, grupo: null, ...o });

test("saldos: cada par cruza sus dos deudas y dice cuánto se puede compensar", () => {
  const movs = [mov({ monto: 300 }), mov({ acreedor: "oferfy", deudor: "kenku", monto: 120 }), mov({ tipo: "transferencia", monto: 50 })];
  const [s] = saldosEntreTiendas(movs);
  // Oferfy le debe 250 a Kenku y Kenku 120 a Oferfy: neto, Oferfy debe 130.
  assert.equal(s.debe, "oferfy");
  assert.equal(s.aQuien, "kenku");
  assert.equal(s.neto, 130);
  assert.equal(s.compensable, 120);
  const r = renglonesCompensacion(s);
  assert.equal(r.length, 2);
  const despues = saldoDelPar([...movs, ...r.map((x, i) => mov({ id: `c${i}`, tipo: "compensacion", ...x }))], "kenku", "oferfy");
  assert.equal(despues.neto, 130);
  assert.equal(despues.compensable, 0);
});

test("transferencia: no pasa de lo que se debe y sale de una cuenta a otra", () => {
  const s = saldoDelPar([mov({ monto: 200 })], "oferfy", "kenku");
  assert.deepEqual(revisarTransferencia(s, "200", "a", "b"), { monto: 200 });
  assert.ok("error" in revisarTransferencia(s, 201, "a", "b"));
  assert.ok("error" in revisarTransferencia(s, 100, "a", "a"));
  assert.ok("error" in revisarTransferencia(saldoDelPar([], "a", "b"), 10, "a", "b"));
  assert.equal(saldoDelPar([mov({ monto: 200 }), mov({ tipo: "transferencia", monto: 200 })], "kenku", "oferfy").debe, null);
});

test("cargo a mano: dos tiendas distintas, monto y concepto", () => {
  assert.ok("error" in revisarCargo("a", "a", 10, "luz"));
  assert.ok("error" in revisarCargo("a", "b", 0, "luz"));
  assert.ok("error" in revisarCargo("a", "b", 10, ""));
  assert.deepEqual(revisarCargo("a", "b", "10,5", "Luz de la bodega"), { monto: 10.5, concepto: "Luz de la bodega" });
});
