import assert from "node:assert/strict";
import { test } from "node:test";
import { leerNotaNueva, lineaCambioNota, MAX_NOTA_SHOPIFY, mismaNota, normalizarNota } from "./nota-shopify";

test("normalizarNota y mismaNota ignoran saltos de línea de Windows y espacios en los extremos", () => {
  assert.equal(normalizarNota("  hola\r\nmundo \r"), "hola\nmundo");
  assert.ok(mismaNota("Entregar en la tarde\r\n", "  Entregar en la tarde"));
  assert.ok(mismaNota(null, ""));
  assert.ok(!mismaNota("Entregar en la tarde", "Entregar en la mañana"));
});

test("leerNotaNueva acepta texto (también vacío, para borrar) y rechaza lo que no es texto o pasa del tope", () => {
  assert.deepEqual(leerNotaNueva("  Llamar antes de ir \n"), { nota: "Llamar antes de ir" });
  assert.deepEqual(leerNotaNueva(""), { nota: "" });
  assert.ok("error" in leerNotaNueva(42));
  assert.ok("error" in leerNotaNueva(null));
  assert.ok("error" in leerNotaNueva("x".repeat(MAX_NOTA_SHOPIFY + 1)));
  assert.ok("nota" in leerNotaNueva("x".repeat(MAX_NOTA_SHOPIFY)));
});

test("lineaCambioNota dice qué quedó y cómo era, o que se borró", () => {
  assert.equal(lineaCambioNota("Llamar antes", "Llamar antes de las 5"), "Nota de Shopify cambiada: «Llamar antes de las 5» (antes: «Llamar antes»)");
  assert.equal(lineaCambioNota(null, "Dejar con el vigilante"), "Nota de Shopify cambiada: «Dejar con el vigilante» (antes: sin nota)");
  assert.equal(lineaCambioNota("Dejar con el vigilante", ""), "Nota de Shopify borrada (antes: «Dejar con el vigilante»)");
  assert.equal(lineaCambioNota("a\nb", "c\r\nd"), "Nota de Shopify cambiada: «c / d» (antes: «a / b»)");
  assert.ok(lineaCambioNota("x".repeat(900), "y".repeat(900)).length < 700);
});
