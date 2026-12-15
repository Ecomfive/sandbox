import assert from "node:assert/strict";
import { test } from "node:test";
import { esApto, hallazgosGuardados, leerRevision, pedidoRevisionVideo, textoHallazgo } from "./revision-video";

test("sin hallazgos es apto", () => {
  assert.deepEqual(leerRevision('{"hallazgos":[]}'), { revision: "apto", hallazgos: [] });
});

test("con un país o una oferta no es apto, y se limpian los hallazgos", () => {
  const r = leerRevision(
    '```json\n{"hallazgos":[{"tipo":"Pais","texto":"  envío a todo   México ","donde":"texto en pantalla","segundo":4.4},{"tipo":"oferta","texto":"2x1","segundo":"12"},{"tipo":"pais","texto":"envío a todo México"},{"tipo":"clima","texto":"soleado"},{"tipo":"precio","texto":""}]}\n```',
  );
  assert.ok(r);
  assert.equal(r.revision, "no_apto");
  assert.deepEqual(r.hallazgos, [
    { tipo: "pais", texto: "envío a todo México", donde: "texto en pantalla", segundo: 4 },
    { tipo: "oferta", texto: "2x1", donde: null, segundo: 12 },
  ]);
});

test("una respuesta que no es JSON no se toma como apta", () => {
  assert.equal(leerRevision("El video está bien."), null);
  assert.equal(leerRevision('{"otra":1}'), null);
});

test("solo apto y apto a mano se eligen", () => {
  assert.equal(esApto("apto"), true);
  assert.equal(esApto("apto_a_mano"), true);
  assert.equal(esApto("no_apto"), false);
  assert.equal(esApto(null), false);
});

test("los hallazgos guardados se vuelven a validar y se leen en español", () => {
  const h = hallazgosGuardados([{ tipo: "precio", texto: "$499", segundo: 65 }, { tipo: "x", texto: "y" }]);
  assert.equal(h.length, 1);
  assert.equal(textoHallazgo(h[0]), "Precio o moneda: «$499» (1:05)");
  assert.deepEqual(hallazgosGuardados(null), []);
});

test("el pedido nombra el producto y los cinco tipos", () => {
  const p = pedidoRevisionVideo("Masajeador de cuello");
  assert.ok(p.includes("Masajeador de cuello"));
  for (const t of ["pais:", "precio:", "oferta:", "contacto:", "marca:"]) assert.ok(p.includes(t), t);
  // El país de origen del producto (el «USA» del empaque) no cuenta (Hernán, 15 dic 2026).
  assert.match(p, /NO cuenta el país de origen/);
});
