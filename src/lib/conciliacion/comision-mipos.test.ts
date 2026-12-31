import assert from "node:assert/strict";
import { test } from "node:test";
import { claveDeMipos, comisionesDeMipos, enPartes, mismasPartes, tiendaPrincipal, type LineaMipos } from "./comision-mipos";

const linea = (id: string, descripcion: string, monto: number, referencia = "111222", fecha = "2026-12-01"): LineaMipos => ({ id, descripcion, monto, referencia, fecha });

test("la comisión y su ITBMS van a la tienda de su depósito, por la liquidación", () => {
  const lineas = [
    linea("d1", "90000001 AFI LIQ63000111", 100),
    linea("d2", "90000001 AFI LIQ63000222", 80),
    linea("c1", "90000001 COM LIQ63000111", -2.3),
    linea("i1", "90000001 ITBMS L63000111", -0.16),
    linea("c2", "90000001 COM LIQ63000222", -1.84),
  ];
  const r = comisionesDeMipos(lineas, new Map([["d1", new Map([["oferfy", 10_000]])]]));
  assert.deepEqual(r.map((x) => [x.linea.id, x.partes]), [["c1", [{ unidadId: "oferfy", porcentaje: 100 }]], ["i1", [{ unidadId: "oferfy", porcentaje: 100 }]]]);
});

test("con Clave se unen por referencia y día, y esperan a que se conozcan todas las ventas de ese día", () => {
  const lineas = [linea("v1", "VTA-OCEANS(MPH)", 39.99, "0555"), linea("v2", "VTA-OCEANS(MPH)", 20, "555"), linea("c", "COM-OCEANS(MPH)", -0.91, "555"), linea("otro", "COM-OCEANS(MPH)", -0.5, "555", "2026-12-02")];
  assert.equal(comisionesDeMipos(lineas, new Map([["v1", new Map([["kenku", 3999]])]])).length, 0);
  const r = comisionesDeMipos(lineas, new Map([["v1", new Map([["kenku", 3999]])], ["v2", new Map([["oferfy", 2000]])]]));
  assert.deepEqual(r.map((x) => x.linea.id), ["c"]);
  assert.equal(tiendaPrincipal(r[0].partes), "kenku");
});

test("un depósito de dos tiendas reparte por lo que vendió cada una y suma 100", () => {
  const p = enPartes(new Map([["a", 3333], ["b", 3333], ["c", 3334]]));
  assert.equal(Math.round(p.reduce((s, x) => s + x.porcentaje, 0) * 10_000), 1_000_000);
  assert.ok(mismasPartes(p, [...p].reverse()));
  assert.ok(!mismasPartes(p, enPartes(new Map([["a", 1]]))));
});

test("otras comisiones del banco no se tocan", () => {
  assert.equal(claveDeMipos(linea("x", "COM ACH BEL CTE COMERCIAL", -0.5)), null);
  assert.equal(claveDeMipos(linea("x", "ITBMS TRANSFERENCIA", -0.5)), null);
});
