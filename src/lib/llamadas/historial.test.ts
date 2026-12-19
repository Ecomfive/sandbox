import assert from "node:assert/strict";
import { test } from "node:test";
import { desfaseDeZona, emparejarLlamadas, filasHistorial, instanteZadarma, textoDuracion, textoZadarma } from "./historial";

test("la hora de la cuenta de Zadarma", () => {
  // Cuenta en UTC-6 (Costa Rica): son las 14:48 allá cuando son las 20:48 UTC.
  const desfase = desfaseDeZona({ unixtime: Date.UTC(2026, 11, 19, 20, 48, 0) / 1000, datetime: "2026-12-19 14:48:00" });
  assert.equal(desfase, -6 * 3600000);
  assert.equal(instanteZadarma("2026-12-19 14:48:03", desfase), Date.UTC(2026, 11, 19, 20, 48, 3));
  assert.equal(textoZadarma(Date.UTC(2026, 11, 19, 20, 48, 3), desfase), "2026-12-19 14:48:03");
  assert.equal(desfaseDeZona(null), 0);
});

test("cada llamada con su fila del historial", () => {
  const base = Date.UTC(2026, 11, 19, 20, 0, 0);
  const filas = filasHistorial(
    [
      { id: "a", callstart: "2026-12-19 20:00:20", to: "50688887777", billseconds: "0", disposition: "no answer" },
      { id: "b", callstart: "2026-12-19 20:00:25", to: "50688887777", billseconds: "95", disposition: "answered" },
      { id: "c", callstart: "2026-12-19 20:30:00", to: "50688887777", billseconds: "40", disposition: "answered" },
      { id: "d", callstart: "2026-12-19 20:01:00", to: "50611112222", billseconds: "10", disposition: "answered" },
    ],
    0,
  );
  const m = emparejarLlamadas(
    [
      { id: "L1", telefono: "8888-7777", solicitadaMs: base },
      { id: "L2", telefono: "+506 8888 7777", solicitadaMs: base + 29 * 60000 },
      { id: "L3", telefono: "6000-0000", solicitadaMs: base },
    ],
    filas,
  );
  assert.equal(m.get("L1")?.id, "b");
  assert.equal(m.get("L2")?.id, "c");
  assert.equal(m.has("L3"), false);
  assert.equal(textoDuracion(95), "1 min 35 s");
  assert.equal(textoDuracion(60), "hasta 1 min");
  assert.equal(textoDuracion(120), "1 a 2 min");
  assert.equal(textoDuracion(0), "");
});
