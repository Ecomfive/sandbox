import assert from "node:assert/strict";
import { test } from "node:test";
import { periodoDePedidos, ultimoDiaDeMes } from "./periodo-pedidos";

test("periodo-pedidos: un mes va del 1 al último día", () => {
  assert.equal(ultimoDiaDeMes("2026-09-01"), "2026-09-30");
  assert.equal(ultimoDiaDeMes("2028-02-01"), "2028-02-29");
  const p = periodoDePedidos({ mes: "2026-09-01" }, "2026-12-19");
  assert.deepEqual([p.modo, p.desde, p.hasta], ["mes", "2026-09-01", "2026-09-30"]);
});

test("periodo-pedidos: sin nada elegido vale el mes en curso", () => {
  const p = periodoDePedidos({}, "2026-12-19");
  assert.deepEqual([p.modo, p.mes, p.desde, p.hasta], ["mes", "2026-12-01", "2026-12-01", "2026-12-31"]);
});

test("periodo-pedidos: el rango personalizado se respeta y un mes mal escrito se ignora", () => {
  const p = periodoDePedidos({ desde: "2026-09-05", hasta: "2026-09-12" }, "2026-12-19");
  assert.deepEqual([p.modo, p.mes, p.desde, p.hasta], ["personalizado", null, "2026-09-05", "2026-09-12"]);
  assert.equal(periodoDePedidos({ mes: "septiembre" }, "2026-12-19").mes, "2026-12-01");
});
