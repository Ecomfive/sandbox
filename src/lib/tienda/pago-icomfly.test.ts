import assert from "node:assert/strict";
import test from "node:test";
import { armarCambioDeMetodo, esContraEntrega, metodoDePagoDe, valorDeMetodo } from "./pago-icomfly";

const esquema = (props: Record<string, unknown>) => ({ name: "actualizar_pedido", inputSchema: { type: "object", properties: props } });

test("esContraEntrega reconoce el método que se cobra al recibir", () => {
  assert.ok(esContraEntrega("Contraentrega"));
  assert.ok(esContraEntrega("Contra Entrega"));
  assert.ok(!esContraEntrega("Transferencia"));
  assert.ok(!esContraEntrega(null));
});

test("metodoDePagoDe lo busca en la respuesta de detalle_pedido", () => {
  assert.equal(metodoDePagoDe({ encontrado: true, pedido: { id: 5, metodo_pago: "Contraentrega" } }), "Contraentrega");
  assert.equal(metodoDePagoDe({ pedido: { pago: { payment_method: " Transferencia " } } }), "Transferencia");
  assert.equal(metodoDePagoDe({ pedido: { id: 1 } }), null);
  assert.equal(metodoDePagoDe("texto"), null);
});

test("valorDeMetodo usa el de la lista del esquema o el nombre de siempre", () => {
  assert.equal(valorDeMetodo(undefined, "adelantado"), "Transferencia");
  assert.equal(valorDeMetodo(["Contraentrega", "Nequi", "Transferencia"], "adelantado"), "Transferencia");
  assert.equal(valorDeMetodo(["Contraentrega", "Pagado adelantado"], "adelantado"), "Pagado adelantado");
  assert.equal(valorDeMetodo(["Contraentrega", "Efectivo"], "adelantado"), null);
  assert.equal(valorDeMetodo(["Contraentrega", "Transferencia"], "contra_entrega"), "Contraentrega");
  assert.equal(valorDeMetodo(undefined, "contra_entrega"), "Contraentrega");
});

test("armarCambioDeMetodo manda solo el id del pedido y el método", () => {
  const r = armarCambioDeMetodo(esquema({ order_id: { type: "string" }, payment_method: { type: "string" }, shipping_address: { type: "string" } }), { pedidoId: "77", quiere: "adelantado" });
  assert.deepEqual(r, { args: { order_id: "77", payment_method: "Transferencia" } });
  const e = armarCambioDeMetodo(esquema({ order_id: {}, notas: {} }), { pedidoId: "77", quiere: "adelantado" });
  assert.match((e as { error: string }).error, /parámetros: order_id, notas/);
  const sin = armarCambioDeMetodo(esquema({ order_id: {}, metodo_pago: { enum: ["Contraentrega", "Efectivo"] } }), { pedidoId: "9", quiere: "adelantado" });
  assert.match((sin as { error: string }).error, /no tiene un método de pago/);
});
