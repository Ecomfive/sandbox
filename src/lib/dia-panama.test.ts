import { test } from "node:test";
import assert from "node:assert/strict";
import { diaEnPanama, formatoFecha } from "./dia-panama";

test("diaEnPanama da lo mismo que toLocaleDateString en Panamá", () => {
  const base = Date.UTC(2026, 0, 1);
  for (let i = 0; i < 3000; i++) {
    const ms = base + i * 3_517_000;
    const esperado = new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Panama" });
    assert.equal(diaEnPanama(ms), esperado);
    assert.equal(diaEnPanama(new Date(ms).toISOString()), esperado);
  }
  assert.equal(diaEnPanama("2026-12-21T04:59:00Z"), "2026-12-20");
  assert.equal(diaEnPanama("2026-12-21T05:00:00Z"), "2026-12-21");
  assert.equal(diaEnPanama("no es fecha"), "Invalid Date");
});

test("formatoFecha da lo mismo que toLocale…String", () => {
  const o: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", timeZone: "America/Panama" };
  const o2: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", timeZone: "America/Panama" };
  for (let i = 0; i < 500; i++) {
    const d = new Date(Date.UTC(2026, 5, 1) + i * 7_919_000);
    assert.equal(formatoFecha(d, "es-PA", o), d.toLocaleTimeString("es-PA", o));
    assert.equal(formatoFecha(d.toISOString(), "es-PA", o2), d.toLocaleDateString("es-PA", o2));
  }
  assert.equal(formatoFecha("x", "es-PA", o), "Invalid Date");
});
