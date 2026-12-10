import { test } from "node:test";
import assert from "node:assert/strict";
import { idsARetirar, ingresosShopifyActivos } from "./ingresos-shopify";

const movs = [
  { id: "sep", periodo: "2026-09-01" },
  { id: "oct", periodo: "2026-10-01" },
  { id: "nov", periodo: "2026-11-01" },
  { id: "dic", periodo: "2026-12-01" },
  { id: "dic-conc", periodo: "2026-12-01" },
  { id: "ene", periodo: "2027-01-01" },
];

test("solo se retira desde el mes de control: sep–nov se quedan en el libro", () => {
  assert.deepEqual(idsARetirar(movs, "2026-12-01", new Set(), new Set()), ["dic", "dic-conc", "ene"]);
});

test("no se retira lo conciliado ni lo de un mes cerrado", () => {
  assert.deepEqual(idsARetirar(movs, "2026-12-01", new Set(["2027-01-01"]), new Set(["dic-conc"])), ["dic"]);
});

test("solo un activo: true escrito los enciende", () => {
  assert.equal(ingresosShopifyActivos({ activo: true }), true);
  assert.equal(ingresosShopifyActivos({ activo: "true" }), false);
  assert.equal(ingresosShopifyActivos(null), false);
});
