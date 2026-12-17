import assert from "node:assert/strict";
import { test } from "node:test";
import { guiaDelPack, nombrePackX2, normalizarDatosPackX2, valoresPackX2, yaEsPack } from "./pack-x2";

test("valores del pack x2: costo × 2, un solo fulfillment y precio × 2 menos ese fulfillment", () => {
  // El ejemplo del equipo: suelto a $9.99, costo $2.50, fulfillment $1.50.
  assert.deepEqual(valoresPackX2({ precio: 9.99, costo: 2.5, fulfillment: 1.5 }), { precio: 18.48, costo: 5, fulfillment: 1.5 });
  assert.deepEqual(valoresPackX2({ precio: 12, costo: 3.25, fulfillment: 1.5 }), { precio: 22.5, costo: 6.5, fulfillment: 1.5 });
  // En otra moneda el fulfillment es el del país, no 1.50.
  assert.deepEqual(valoresPackX2({ precio: 5499, costo: 1200, fulfillment: 1125 }), { precio: 9873, costo: 2400, fulfillment: 1125 });
});

test("sin precio, costo o fulfillment no se calcula; un precio que queda en cero o menos tampoco", () => {
  assert.equal(valoresPackX2({ precio: null, costo: 1, fulfillment: 1.5 }), null);
  assert.equal(valoresPackX2({ precio: 5, costo: null, fulfillment: 1.5 }), null);
  assert.equal(valoresPackX2({ precio: 5, costo: 1, fulfillment: null }), null);
  assert.equal(valoresPackX2({ precio: 0.75, costo: 1, fulfillment: 1.5 }), null);
  assert.equal(valoresPackX2({ precio: Number.NaN, costo: 1, fulfillment: 1.5 }), null);
});

test("el nombre del pack cabe en los 40 caracteres de Dropi y se corta en una palabra entera", () => {
  assert.equal(nombrePackX2("Crema Nida"), "Pack x2 Crema Nida");
  assert.equal(nombrePackX2("  Crema   Nida "), "Pack x2 Crema Nida");
  for (const n of ["Aceite de orégano en cápsulas blandas 300 mg", "Extracto de ajo negro fermentado premium", "A".repeat(80)]) {
    const r = nombrePackX2(n);
    assert.ok(r.length <= 40, r);
    assert.ok(r.startsWith("Pack x2 "), r);
  }
  assert.equal(nombrePackX2("Aceite de orégano en cápsulas blandas 300 mg"), "Pack x2 Aceite de orégano en cápsulas");
});

test("un pack o combo no se ofrece otra vez en pack", () => {
  assert.equal(yaEsPack("Crema Nida"), false);
  assert.equal(yaEsPack("Pack x2 Crema Nida"), true);
  assert.equal(yaEsPack("Crema Nida 2x1"), true);
  assert.equal(yaEsPack("COMBO Crema y Jabón"), true);
});

test("el nombre de la guía: el SKU del compuesto o el que le tocaría, si cabe", () => {
  assert.equal(guiaDelPack("CREMA/NIDA", "PACK/CREMA/NIDA"), "PACK/CREMA/NIDA");
  assert.equal(guiaDelPack("CREMA/NIDA", null), "PACK/CREMA/NIDA");
  assert.equal(guiaDelPack(null, null), null);
  assert.equal(guiaDelPack("X".repeat(60), null), null);
});

test("los datos del cambio se revisan: solo valen los de un pack x2 completo", () => {
  const ok = { pack: 2, nombre: "Pack x2 Crema Nida", nombreGuia: "PACK/CREMA/NIDA", costo: 5, fulfillment: 1.5, comboId: "0192b1de-6a3a-7c11-9d3e-1f6f6f6f6f6f", temporal: 100 };
  assert.deepEqual(normalizarDatosPackX2(ok), ok);
  for (const d of [null, {}, { b280: true }, { ...ok, pack: 3 }, { ...ok, nombre: "" }, { ...ok, nombre: "x".repeat(41) }, { ...ok, costo: -1 }, { ...ok, fulfillment: "1" }]) assert.equal(normalizarDatosPackX2(d), null);
  assert.equal(normalizarDatosPackX2({ ...ok, comboId: "no-es-uuid", nombreGuia: "x".repeat(50), temporal: 0 })?.comboId, null);
  assert.equal(normalizarDatosPackX2({ ...ok, nombreGuia: "x".repeat(50) })?.nombreGuia, null);
  assert.equal(normalizarDatosPackX2({ ...ok, temporal: 0 })?.temporal, 100);
});
