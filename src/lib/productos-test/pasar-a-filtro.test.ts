import assert from "node:assert/strict";
import test from "node:test";
import { prioridadFiltro, queVaAlFiltro } from "./pasar-a-filtro";

test("qué pasa a Filtro de productos: todo winner sin comprar, de un combo sus componentes que faltan (19 dic 2026)", () => {
  const base = { tipo: "simple", comprado: false, componentes: [] };
  // Producto Activo: pasa el test, como siempre.
  assert.deepEqual(queVaAlFiltro({ ...base, estadoTest: "testeando", clase: "fisico" }), { tipo: "test" });
  // Producto en Test: solo si el test es winner y no se ha comprado.
  assert.deepEqual(queVaAlFiltro({ ...base, estadoTest: "winner", clase: "test" }), { tipo: "test" });
  assert.deepEqual(queVaAlFiltro({ ...base, estadoTest: "enviado_a_compras", clase: "test" }), { tipo: "test" });
  assert.equal(queVaAlFiltro({ ...base, estadoTest: "testeando", clase: "test" }), null);
  assert.equal(queVaAlFiltro({ ...base, estadoTest: "winner", clase: "test", comprado: true }), null);
  // Inactivo o descontinuado: nada.
  assert.equal(queVaAlFiltro({ ...base, estadoTest: "winner", clase: "inactivo" }), null);
  assert.equal(queVaAlFiltro({ ...base, estadoTest: "winner", clase: "descontinuado" }), null);
  // Combo winner en Test: sus componentes que faltan por comprar (no los inactivos).
  const componentes = [
    { id: "a", clase: "fisico", comprado: true },
    { id: "b", clase: "test", comprado: false },
    { id: "c", clase: "fisico", comprado: false },
    { id: "d", clase: "inactivo", comprado: false },
  ];
  assert.deepEqual(queVaAlFiltro({ estadoTest: "winner", clase: "test", tipo: "combo", comprado: false, componentes }), { tipo: "componentes", ids: ["b", "c"] });
  // Con todos sus componentes comprados, el combo no pasa.
  assert.equal(queVaAlFiltro({ estadoTest: "winner", clase: "test", tipo: "combo", comprado: false, componentes: [{ id: "a", clase: "fisico", comprado: true }] }), null);
});

test("prioridad con que llega a Filtro: ALTA con CPA menor a $2, como en Test productos (19 dic 2026)", () => {
  assert.equal(prioridadFiltro(0.95), "alta");
  assert.equal(prioridadFiltro(1.99), "alta");
  assert.equal(prioridadFiltro(2.01), "normal");
  assert.equal(prioridadFiltro(5.46), "normal");
  assert.equal(prioridadFiltro(null), "normal");
});
