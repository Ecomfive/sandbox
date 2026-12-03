import assert from "node:assert/strict";
import test from "node:test";
import { esTareaRepetida, leerTareasIA, pedidoTareas, MAX_TAREAS_IA } from "./tareas-ia";

const m = (direccion: "entrante" | "saliente", texto: string) => ({ id: texto, direccion, tipo: "texto", texto, momento: "2026-12-03T10:00:00Z" });

test("el pedido lleva quién dijo qué, las tareas ya anotadas y sin teléfonos", () => {
  const p = pedidoTareas([m("entrante", "me pasa la ficha del tinnidrop? mi numero 6123-4567"), m("saliente", "ya la pido")], ["Avisarle cuando llegue el aceite"]);
  assert.match(p.texto, /Cliente: me pasa la ficha del tinnidrop\? mi numero \[número\]/);
  assert.match(p.texto, /Equipo: ya la pido/);
  assert.match(p.texto, /- Avisarle cuando llegue el aceite/);
  assert.match(p.instrucciones, /Ante la duda, no hay tarea/);
});

test("lee las tareas que devuelve la IA y descarta lo que no sirve", () => {
  const r = leerTareasIA('Claro:\n{"tareas":[{"titulo":"Mandar la ficha técnica del Tinnidrop.","detalle":"La pidió"},{"titulo":"ok"},{"titulo":"Avisarle cuando llegue el retinol"},{"titulo":"Una tercera que sobra"}]}');
  assert.equal(r.length, MAX_TAREAS_IA);
  assert.equal(r[0].titulo, "Mandar la ficha técnica del Tinnidrop");
  assert.deepEqual(leerTareasIA("no hay nada"), []);
  assert.deepEqual(leerTareasIA('{"tareas":[]}'), []);
  assert.deepEqual(leerTareasIA("{roto"), []);
});

test("no repite una tarea ya anotada, aunque esté dicha de otra forma", () => {
  const anotadas = ["Mandar ficha tecnica del tinnidrop", "Avisarle a Ricardo cuando llegue el Retinol Celimax"];
  assert.ok(esTareaRepetida("Enviarle la ficha técnica del Tinnidrop", anotadas));
  assert.ok(esTareaRepetida("Avisar cuando llegue el retinol celimax", anotadas));
  assert.ok(!esTareaRepetida("Mandar video del colágeno", anotadas));
  assert.ok(!esTareaRepetida("Preparar cotización de la tabla de titanio", anotadas));
});
