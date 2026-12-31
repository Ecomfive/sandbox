import { test } from "node:test";
import assert from "node:assert/strict";
import { archivadosSinCerrar, borradosEnMonday } from "./borrados";

test("lo que Monday borró o ya no devuelve se archiva", () => {
  // El 28/12: los ítems 150953 y CS22973 se unieron en uno nuevo y los viejos se borraron.
  assert.deepEqual(borradosEnMonday(["1", "2", "3"], [{ id: "1", state: "active" }, { id: "2", state: "deleted" }]), ["2", "3"]);
  assert.deepEqual(borradosEnMonday(["1", "2"], [{ id: "1", state: "active" }, { id: "2", state: "archived" }]), []);
});

test("lo que Monday tiene archivado y quedó sin cerrar se archiva; lo cerrado y lo de hoy, no", () => {
  const f = (item_id: string, estado: string | null, fecha_despacho = "2026-12-28") => ({ item_id, estado, fecha_despacho });
  const filas = [f("1", "RECOLECTADO"), f("2", null), f("3", "ENTREGADO"), f("4", "FALLIDO"), f("5", "RECOLECTADO", "2026-12-31"), f("6", "RECOLECTADO")];
  const archivado = (id: string) => ({ id, state: "archived" });
  assert.deepEqual(archivadosSinCerrar(filas, [...["1", "2", "3", "4", "5"].map(archivado), { id: "6", state: "active" }], "2026-12-31"), ["1", "2"]);
  assert.deepEqual(archivadosSinCerrar(filas, [], "2026-12-31"), []);
});

test("si Monday no devuelve nada del lote, no se archiva por no estar (puede ser la clave)", () => {
  assert.deepEqual(borradosEnMonday(["1", "2"], []), []);
  assert.deepEqual(borradosEnMonday(["1", "2"], [{ id: "2", state: "deleted" }]), ["2"]);
});
