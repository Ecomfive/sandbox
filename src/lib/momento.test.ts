import { strict as assert } from "node:assert";
import { test } from "node:test";
import { formatearFechaHora, formatearFechaHoraCompleta, formatearMomento } from "./formato";

test("una fecha con zona se pasa a la hora del país", () => {
  for (const iso of ["2026-12-22T13:21:00Z", "2026-12-22T13:21:00.123456+00:00", "2026-12-22 13:21:00+00"]) {
    assert.equal(formatearMomento(iso, "PA"), formatearFechaHoraCompleta("2026-12-22T13:21:00Z", "PA"), iso);
    assert.match(formatearMomento(iso, "PA"), /08:21/);
  }
});

test("sin zona ya es hora local y una fecha sola se queda en fecha", () => {
  assert.equal(formatearMomento("2026-12-22T13:21", "PA"), formatearFechaHora("2026-12-22T13:21"));
  assert.equal(formatearMomento("2026-12-22", "PA"), formatearFechaHora("2026-12-22"));
  assert.equal(formatearMomento(null, "PA"), "—");
});
