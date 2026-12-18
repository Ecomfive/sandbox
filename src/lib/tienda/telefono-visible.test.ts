import assert from "node:assert/strict";
import { test } from "node:test";
import { formatearTelefono, telefonoDeTexto } from "./telefono-visible";

test("lo que escribe una persona se vuelve un teléfono con país, o null si no lo parece", () => {
  assert.equal(telefonoDeTexto("6464-1958", "PA"), "+50764641958");
  assert.equal(telefonoDeTexto("+507 6464 1958", "PA"), "+50764641958");
  assert.equal(telefonoDeTexto("507 64641958", "PA"), "+50764641958");
  assert.equal(telefonoDeTexto("8754-3212", "CR"), "+50687543212");
  assert.equal(telefonoDeTexto("123", "PA"), null);
  assert.equal(telefonoDeTexto("hola", "PA"), null);
  assert.equal(telefonoDeTexto("", "PA"), null);
  assert.equal(telefonoDeTexto(null, "PA"), null);
  assert.equal(telefonoDeTexto("6464-1958 ext 2", "PA"), null);
});

test("el teléfono se ve con espacios y guion como se lee", () => {
  assert.equal(formatearTelefono("+50764641958"), "+507 6464-1958");
  assert.equal(formatearTelefono("+50687543212"), "+506 8754-3212");
  assert.equal(formatearTelefono("+525512345678"), "+52 55 1234 5678");
  assert.equal(formatearTelefono("+584121234567"), "+584 121 234 567");
  assert.equal(formatearTelefono(null), "");
});
