import assert from "node:assert/strict";
import test from "node:test";
import { atajosFecha, faltaTexto, leerFechaProgramada, lineaProgramado, ordenarProgramados, resultadoDePedido, resumenProgramados, textoFecha } from "./programados";

test("fechas en palabras y cuánto falta", () => {
  assert.equal(textoFecha("2026-12-15", "2026-11-30"), "mar 15 dic");
  assert.equal(textoFecha("2027-01-15", "2026-11-30"), "vie 15 ene 2027");
  assert.equal(faltaTexto("2026-11-27", "2026-11-30"), "pasó hace 3 días");
  assert.equal(faltaTexto("2026-11-29", "2026-11-30"), "pasó ayer");
  assert.equal(faltaTexto("2026-11-30", "2026-11-30"), "hoy");
  assert.equal(faltaTexto("2026-12-01", "2026-11-30"), "mañana");
  assert.equal(faltaTexto("2026-12-15", "2026-11-30"), "en 15 días");
});

test("la fecha que se guarda: desde hoy y hasta un año", () => {
  assert.deepEqual(leerFechaProgramada("2026-12-15", "2026-11-30"), { fecha: "2026-12-15" });
  assert.deepEqual(leerFechaProgramada("2026-11-30", "2026-11-30"), { fecha: "2026-11-30" });
  assert.ok("error" in leerFechaProgramada("2026-11-29", "2026-11-30"));
  assert.ok("error" in leerFechaProgramada("2028-01-01", "2026-11-30"));
  assert.ok("error" in leerFechaProgramada("2026-02-30", "2026-01-10"));
  assert.ok("error" in leerFechaProgramada("15/12", "2026-11-30"));
  assert.ok("error" in leerFechaProgramada(null, "2026-11-30"));
});

test("atajos: el 15 y el 30 que vienen, una semana y el día 1 del mes que viene", () => {
  assert.deepEqual(
    atajosFecha("2026-11-30").map((a) => a.fecha),
    ["2026-12-15", "2026-12-30", "2026-12-07", "2026-12-01"],
  );
  // El 10 de febrero: el 15 de ese mes; el «30» es el 28 (último día).
  assert.deepEqual(atajosFecha("2027-02-10").slice(0, 2).map((a) => a.fecha), ["2027-02-15", "2027-02-28"]);
  // El 15 de diciembre: el 15 ya es hoy, así que el del mes que viene; el próximo mes es en enero del año siguiente.
  const dic = atajosFecha("2026-12-15");
  assert.equal(dic[0].fecha, "2027-01-15");
  assert.equal(dic[3].fecha, "2027-01-01");
});

test("cronología, orden, resultado y resumen", () => {
  assert.equal(lineaProgramado("2026-12-15", " para el 15 ", "2026-11-30"), "Novedad: el cliente lo quiere para el mar 15 dic — para el 15");
  assert.equal(lineaProgramado("2026-12-30", null, "2026-11-30", true), "Nueva fecha: el cliente lo quiere para el mié 30 dic");
  const filas = [
    { fecha: "2026-12-15", numero: "#1951", total: 32.9 },
    { fecha: "2026-11-27", numero: "#1938", total: 39.9 },
    { fecha: "2026-12-15", numero: "#148140", total: null },
    { fecha: "2026-12-03", numero: "#44610", total: 44.97 },
  ];
  assert.deepEqual(ordenarProgramados(filas).map((f) => f.numero), ["#1938", "#44610", "#1951", "#148140"]);
  assert.deepEqual(resumenProgramados(filas, "2026-11-30"), { total: 4, venta: 117.77, semana: 2 });
  assert.equal(resultadoDePedido({ cancelado: true, conNovedad: true }), "perdido");
  assert.equal(resultadoDePedido({ cancelado: false, conNovedad: true }), null);
  assert.equal(resultadoDePedido({ cancelado: false, conNovedad: false }), "recuperado");
});
