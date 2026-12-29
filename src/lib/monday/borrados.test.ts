import { test } from "node:test";
import assert from "node:assert/strict";
import { borradosEnMonday } from "./borrados";

test("lo que Monday borró o ya no devuelve se archiva", () => {
  // El 28/12: los ítems 150953 y CS22973 se unieron en uno nuevo y los viejos se borraron.
  assert.deepEqual(borradosEnMonday(["1", "2", "3"], [{ id: "1", state: "active" }, { id: "2", state: "deleted" }]), ["2", "3"]);
  assert.deepEqual(borradosEnMonday(["1", "2"], [{ id: "1", state: "active" }, { id: "2", state: "archived" }]), []);
});

test("si Monday no devuelve nada del lote, no se archiva por no estar (puede ser la clave)", () => {
  assert.deepEqual(borradosEnMonday(["1", "2"], []), []);
  assert.deepEqual(borradosEnMonday(["1", "2"], [{ id: "2", state: "deleted" }]), ["2"]);
});
