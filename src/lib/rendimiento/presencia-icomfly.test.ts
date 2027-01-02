import assert from "node:assert/strict";
import test from "node:test";
import { INTERVALO_PRESENCIA_MIN, leerConectados, minutoDeConsulta, minutosDePresencia } from "./presencia-icomfly";

test("de la respuesta del conector solo salen los correos, en minúsculas y sin repetir", () => {
  const r = leerConectados({ total: 3, empleados: [{ user_id: 1, nombre: "Ana", email: " Ana@Correo.com ", rol: "agent", ultimo_heartbeat: "x" }, { email: "ana@correo.com" }, { email: "otra@correo.com" }] });
  assert.deepEqual(r, ["ana@correo.com", "otra@correo.com"]);
});

test("lo que no es un correo o no viene en la forma esperada se ignora", () => {
  assert.deepEqual(leerConectados(null), []);
  assert.deepEqual(leerConectados({ empleados: "no" }), []);
  assert.deepEqual(leerConectados({ empleados: [{ email: 5 }, { email: "sin-arroba" }, { nombre: "x" }, null, { email: "a@b" }] }), []);
  assert.deepEqual(leerConectados({ empleados: [{ email: `${"a".repeat(200)}@b.com` }] }), []);
});

test("el minuto de una consulta lleva los segundos en cero", () => {
  assert.equal(minutoDeConsulta(new Date("2027-01-02T15:04:37.912Z")), "2027-01-02T15:04:00.000Z");
});

test("los minutos de presencia cuentan un intervalo por consulta distinta, también con dos tiendas en el mismo minuto", () => {
  assert.equal(minutosDePresencia([]), 0);
  assert.equal(minutosDePresencia([{ minuto: "2027-01-02T15:00:00.000Z" }, { minuto: "2027-01-02T15:05:00.000Z" }]), 2 * INTERVALO_PRESENCIA_MIN);
  assert.equal(minutosDePresencia([{ minuto: "2027-01-02T15:00:00.000Z" }, { minuto: "2027-01-02T15:00:00.000Z" }]), INTERVALO_PRESENCIA_MIN);
});
