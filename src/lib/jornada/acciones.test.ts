import assert from "node:assert/strict";
import { test } from "node:test";
import { categoriaDeAccion, pedidoDeDetalle } from "./acciones";

test("cada acción cae en su tipo", () => {
  assert.equal(categoriaDeAccion("atc_confirmar"), "conf");
  assert.equal(categoriaDeAccion("atc_levantar_espera"), "conf");
  assert.equal(categoriaDeAccion("chat_tienda_mensaje"), "msj");
  assert.equal(categoriaDeAccion("etiquetas_shopify"), "etq");
  assert.equal(categoriaDeAccion("atc_anular"), "etq");
  assert.equal(categoriaDeAccion("editar_producto"), "otra");
});

test("el número de pedido sale del detalle", () => {
  assert.equal(pedidoDeDetalle("Kenku #1840: Confirmó el pedido"), "#1840");
  assert.equal(pedidoDeDetalle("Oferfy 148860: puso la zona"), "148860");
  assert.equal(pedidoDeDetalle("Retiro conciliado"), null);
  assert.equal(pedidoDeDetalle(null), null);
});
