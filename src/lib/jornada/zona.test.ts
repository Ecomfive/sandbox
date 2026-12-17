import assert from "node:assert/strict";
import { test } from "node:test";
import { cicloDeSemana, cicloDelDia, diaDeSemana, dur, fechaEnZona, hm, horaDeMinutos, inicioDelDia, lunesDe, minutoDelDia, minutosDeHora, partirTramos, sumarDias } from "./zona";

test("la hora de Venezuela va una hora más adelante que la de Panamá", () => {
  // 13:00 UTC = 9:00 en Venezuela (UTC−4) y 8:00 en Panamá (UTC−5).
  assert.equal(minutoDelDia("2026-12-14T13:00:00Z", "America/Caracas"), 9 * 60);
  assert.equal(minutoDelDia("2026-12-14T13:00:00Z", "America/Panama"), 8 * 60);
  assert.equal(fechaEnZona("2026-12-15T03:30:00Z", "America/Caracas"), "2026-12-14");
  assert.equal(fechaEnZona("2026-12-15T04:30:00Z", "America/Caracas"), "2026-12-15");
  assert.equal(fechaEnZona("2026-12-15T04:30:00Z", "America/Panama"), "2026-12-14");
});

test("el inicio de un día y las semanas", () => {
  assert.equal(new Date(inicioDelDia("2026-12-14", "America/Caracas")).toISOString(), "2026-12-14T04:00:00.000Z");
  assert.equal(new Date(inicioDelDia("2026-12-14", "America/Panama")).toISOString(), "2026-12-14T05:00:00.000Z");
  assert.equal(diaDeSemana("2026-12-14"), 0); // lunes
  assert.equal(lunesDe("2026-12-17"), "2026-12-14");
  assert.equal(lunesDe("2026-12-20"), "2026-12-14");
  assert.equal(sumarDias("2026-12-30", 3), "2027-01-02");
});

test("la rotación se alterna cada lunes", () => {
  assert.equal(cicloDeSemana("2026-12-14", "2026-12-14", 2), 0);
  assert.equal(cicloDeSemana("2026-12-21", "2026-12-14", 2), 1);
  assert.equal(cicloDeSemana("2026-12-28", "2026-12-14", 2), 0);
  assert.equal(cicloDeSemana("2026-12-07", "2026-12-14", 2), 1);
  assert.equal(cicloDeSemana("2026-12-21", "2026-12-14", 1), 0);
  assert.equal(cicloDeSemana("2026-12-21", null, 2), 0);
});

test("un tramo que cruza la medianoche se parte en dos días", () => {
  const dias = partirTramos([{ desde: "2026-12-15T03:30:00Z", hasta: "2026-12-15T04:30:00Z" }], "America/Caracas");
  assert.deepEqual(dias.get("2026-12-14"), [[1410, 1440]]);
  assert.deepEqual(dias.get("2026-12-15"), [[0, 30]]);
});

test("horas y duraciones", () => {
  assert.equal(hm(475), "7:55");
  assert.equal(dur(67), "1 h 07 min");
  assert.equal(dur(60), "1 h");
  assert.equal(dur(5), "5 min");
  assert.equal(minutosDeHora("07:30"), 450);
  assert.equal(minutosDeHora("25:00"), null);
  assert.equal(minutosDeHora("7"), null);
  assert.equal(horaDeMinutos(450), "07:30");
});

test("antes del cambio rige el horario anterior", () => {
  // La rotación de Nuvo empieza el lunes 14 dic 2026.
  assert.equal(cicloDelDia("2026-12-11", "2026-12-07", "2026-12-14", 2, "2026-12-14"), 2);
  assert.equal(cicloDelDia("2026-12-13", "2026-12-07", "2026-12-14", 2, "2026-12-14"), 2);
  assert.equal(cicloDelDia("2026-12-14", "2026-12-14", "2026-12-14", 2, "2026-12-14"), 0);
  assert.equal(cicloDelDia("2026-12-21", "2026-12-21", "2026-12-14", 2, "2026-12-14"), 1);
  assert.equal(cicloDelDia("2026-12-11", "2026-12-07", null, 1, null), 0);
});

test("un horario escrito en hora de Venezuela se ve una hora antes en hora de Panamá, y al revés (17 dic 2026)", async () => {
  const { desfaseEntreZonas, horaEnOtraZona } = await import("./zona");
  assert.equal(desfaseEntreZonas("America/Caracas", "America/Panama"), -60);
  assert.equal(desfaseEntreZonas("America/Panama", "America/Caracas"), 60);
  assert.equal(desfaseEntreZonas("America/Caracas", "America/Caracas"), 0);
  // 8:00 de Venezuela = 7:00 de Panamá.
  assert.equal(horaEnOtraZona(8 * 60, "America/Caracas", "America/Panama"), 7 * 60);
  assert.equal(horaEnOtraZona(7 * 60, "America/Panama", "America/Caracas"), 8 * 60);
  assert.equal(horaEnOtraZona(null, "America/Caracas", "America/Panama"), null);
  // Sin salirse del día.
  assert.equal(horaEnOtraZona(30, "America/Caracas", "America/Panama"), 0);
  assert.equal(horaEnOtraZona(1430, "America/Panama", "America/Caracas"), 1439);
});
