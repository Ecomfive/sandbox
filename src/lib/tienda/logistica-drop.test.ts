import assert from "node:assert/strict";
import { test } from "node:test";
import { DIAS_CON_TODO, diasAMirar, enElPeriodo } from "./logistica-drop";

const HOY = "2026-12-19";

test("cuántos días se traen: «Todo» mira un año y los demás periodos, hasta su primer día", () => {
  assert.equal(diasAMirar({ id: "todo", desde: "2020-01-01" }, HOY), DIAS_CON_TODO);
  assert.equal(diasAMirar({ id: "hoy", desde: HOY }, HOY), 1);
  assert.equal(diasAMirar({ id: "7", desde: "2026-12-13" }, HOY), 7);
  assert.equal(diasAMirar({ id: "mes-pasado", desde: "2026-11-01" }, HOY), 49);
  assert.equal(diasAMirar({ id: "rango", desde: "2026-12-01" }, HOY), 19);
});

test("un pedido cae en el periodo por su día de Panamá (uno de las 9 p. m. no se pasa al día siguiente)", () => {
  const dic18 = { desde: "2026-12-18", hasta: "2026-12-18" };
  // 18 dic 9:30 p. m. en Panamá = 19 dic 02:30 UTC.
  assert.equal(enElPeriodo("2026-12-19T02:30:00Z", dic18), true);
  assert.equal(enElPeriodo("2026-12-19T06:00:00Z", dic18), false);
  assert.equal(enElPeriodo("2026-12-18T05:00:00Z", dic18), true);
  assert.equal(enElPeriodo("2026-12-18T04:59:00Z", dic18), false);
  assert.equal(enElPeriodo("2026-10-14T12:00:00Z", { desde: "2020-01-01", hasta: HOY }), true);
});
