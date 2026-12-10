import assert from "node:assert/strict";
import { test } from "node:test";
import { errorAlRestaurar, filaParaRestaurar, motivoNoRestaura, quienBorro } from "./borrados";

const b = { movimientoId: "m1", periodo: "2026-12-01", origenClave: "clave-1" };
const vacio = new Set<string>();

test("quién borró: el sistema, el editor SQL u otro rol", () => {
  assert.match(quienBorro("service_role"), /El sistema/);
  assert.match(quienBorro("postgres"), /editor SQL/);
  assert.equal(quienBorro("otro"), "Rol «otro»");
  assert.equal(quienBorro(null), "Sin dato");
});

test("se puede devolver si no está en el libro, el mes está abierto y nadie lo volvió a crear", () => {
  assert.equal(motivoNoRestaura(b, vacio, vacio, vacio), null);
  assert.match(motivoNoRestaura(b, new Set(["m1"]), vacio, vacio)!, /Ya está/);
  assert.match(motivoNoRestaura(b, vacio, vacio, new Set(["2026-12-01"]))!, /cerrado/);
  assert.match(motivoNoRestaura(b, vacio, new Set(["clave-1"]), vacio)!, /duplicaría/);
  assert.match(motivoNoRestaura({ ...b, periodo: null }, vacio, vacio, vacio)!, /mes/);
  // Sin clave de origen no hay con qué comparar: se deja devolver.
  assert.equal(motivoNoRestaura({ ...b, origenClave: null }, vacio, new Set(["clave-1"]), vacio), null);
});

test("la fila vuelve con su mismo id y sin la fecha de actualización", () => {
  const f = filaParaRestaurar({ id: "m1", periodo: "2026-12-01", unidad_id: "u1", monto: 10, descripcion: "x", actualizado_en: "2026-12-01T00:00:00Z", origen_clave: null });
  assert.deepEqual(f, { id: "m1", periodo: "2026-12-01", unidad_id: "u1", monto: 10, descripcion: "x", origen_clave: null });
  assert.equal(filaParaRestaurar(null), null);
  assert.equal(filaParaRestaurar([]), null);
  assert.equal(filaParaRestaurar({ id: "m1", periodo: "2026-12-01" }), null);
});

test("el error de la base se dice en palabras", () => {
  assert.match(errorAlRestaurar('insert or update on table "fin_movimientos" violates foreign key constraint'), /ya no existen/);
  assert.match(errorAlRestaurar("duplicate key value violates unique constraint"), /igual/);
  assert.match(errorAlRestaurar("Could not find the 'x' column"), /a mano/);
});
