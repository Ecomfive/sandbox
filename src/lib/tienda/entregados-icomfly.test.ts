import assert from "node:assert/strict";
import { test } from "node:test";
import { numerosDePagina } from "./entregados-icomfly";

test("saca los números de pedido de una página y si hay otra", () => {
  const r = numerosDePagina({ total: 2, pedidos: [{ id: 1, order_number: "nv1979", status: "Entregado" }, { id: 2, shopify_display_number: "#NV1980" }, { id: 3, order_number: "con espacios raros" }], paginacion: { hay_mas: true } });
  assert.deepEqual(r, { numeros: ["NV1979", "NV1980"], hayMas: true });
});

test("una respuesta rara o vacía da cero números y sin más páginas", () => {
  assert.deepEqual(numerosDePagina(null), { numeros: [], hayMas: false });
  assert.deepEqual(numerosDePagina({ pedidos: [] }), { numeros: [], hayMas: false });
  assert.deepEqual(numerosDePagina("x"), { numeros: [], hayMas: false });
});
