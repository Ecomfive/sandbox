import assert from "node:assert/strict";
import { test } from "node:test";
import { cambiaDireccion, leerOrdenarDireccion, pedidoOrdenarDireccion } from "./ordenar-direccion";

test("el pedido a la IA lleva solo la dirección, el corregimiento y la nota, y la lista de corregimientos de Panamá", () => {
  const p = pedidoOrdenarDireccion({ paisNombre: "Panamá", codigoPais: "PA", corregimiento: "bella vista", direccion: "casa azul frente al super", notaCliente: null });
  assert.match(p.texto, /bella vista/);
  assert.match(p.texto, /casa azul frente al super/);
  assert.match(p.texto, /\(sin nota\)/);
  assert.match(p.instrucciones, /Bella Vista/);
  assert.match(p.instrucciones, /No inventes/);
  assert.deepEqual(p.imagenes, []);
  assert.doesNotMatch(p.instrucciones + p.texto, /tel[eé]fono: |correo: /i);
});

test("sin lista del país, la IA solo trabaja con lo escrito", () => {
  const p = pedidoOrdenarDireccion({ paisNombre: "Costa Rica", codigoPais: "CR", corregimiento: null, direccion: "50 m norte de la iglesia", notaCliente: "tocar el timbre" });
  assert.doesNotMatch(p.instrucciones, /Corregimientos del distrito de Panamá/);
  assert.match(p.texto, /\(vacío\)/);
  assert.match(p.texto, /tocar el timbre/);
});

test("lee la respuesta aunque venga con texto alrededor, y la limpia", () => {
  const r = leerOrdenarDireccion('Aquí va:\n{"completa": true, "falta": [], "corregimiento": "  Bella  Vista ", "direccion": "Calle 50,   casa 12, frente al súper", "nota": "Ordené la dirección."}');
  assert.deepEqual(r, { completa: true, falta: [], corregimiento: "Bella Vista", direccion: "Calle 50, casa 12, frente al súper", nota: "Ordené la dirección." });
});

test("incompleta: dice qué falta; completa con faltantes o sin ellos se corrige", () => {
  const i = leerOrdenarDireccion('{"completa": false, "falta": ["número de casa", "una referencia"], "corregimiento": "", "direccion": "Calle 50", "nota": ""}');
  assert.equal(i?.completa, false);
  assert.deepEqual(i?.falta, ["número de casa", "una referencia"]);
  assert.equal(leerOrdenarDireccion('{"completa": true, "falta": ["calle"], "direccion": "Casa 3"}')?.completa, false, "no puede estar completa y faltar algo");
  assert.deepEqual(leerOrdenarDireccion('{"completa": false, "falta": [], "direccion": "Casa 3"}')?.falta, ["más datos para llegar"], "incompleta sin motivo");
});

test("una respuesta que no sirve se descarta", () => {
  for (const t of ["", "no sé", "{}", '{"completa": "si", "direccion": "Calle 1 casa 2"}', '{"completa": true, "direccion": "x"}', '{"completa": true,']) assert.equal(leerOrdenarDireccion(t), null, t);
});

test("el largo máximo se respeta", () => {
  const r = leerOrdenarDireccion(JSON.stringify({ completa: true, falta: [], corregimiento: "a".repeat(300), direccion: "b".repeat(600), nota: "c".repeat(900) }))!;
  assert.equal(r.direccion.length, 255);
  assert.equal(r.corregimiento.length, 120);
  assert.equal(r.nota.length, 200);
});

test("solo hay algo que usar si cambia la dirección o el corregimiento", () => {
  const actual = { direccion: "Calle 50, casa 12", corregimiento: "Bella Vista" };
  assert.equal(cambiaDireccion(actual, { direccion: "calle  50, casa 12", corregimiento: "bella vista" }), false);
  assert.equal(cambiaDireccion(actual, { direccion: "Calle 50, casa 12, frente al súper", corregimiento: "Bella Vista" }), true);
  assert.equal(cambiaDireccion(actual, { direccion: "Calle 50, casa 12", corregimiento: "" }), false, "sin corregimiento propuesto no cambia el que hay");
  assert.equal(cambiaDireccion(actual, { direccion: "Calle 50, casa 12", corregimiento: "Parque Lefevre" }), true);
});
