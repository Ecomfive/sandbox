import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { esMovimientoDeTienda, ORIGEN_DE_TIENDA, PREFIJO_DE_REVERSA } from "./movimientos-de-tienda";

test("un movimiento de tienda o su reversa no es interno; lo demás sí", () => {
  assert.equal(esMovimientoDeTienda({ origen: "pedido", referencia: "Shopify #45949" }), true);
  assert.equal(esMovimientoDeTienda({ origen: "manual", referencia: "Reversa Shopify #45761" }), true);
  assert.equal(esMovimientoDeTienda({ origen: "manual", referencia: "Reversa 2 Shopify #45761" }), true);
  assert.equal(esMovimientoDeTienda({ origen: "manual", referencia: "Reversa de una reserva sin liberar" }), true);
  assert.equal(esMovimientoDeTienda({ origen: "conteo", referencia: "Levantamiento" }), false);
  assert.equal(esMovimientoDeTienda({ origen: "manual", referencia: null }), false);
  assert.equal(esMovimientoDeTienda({ origen: "compra", referencia: "OC-0101" }), false);
  assert.equal(esMovimientoDeTienda({ origen: "manual", referencia: "Corrección" }), false);
});

test("la ficha de Inventario pide a la base solo los movimientos internos (con la misma regla)", () => {
  const fuente = readFileSync("src/app/(app)/inventario/stock-actions.ts", "utf8");
  assert.ok(fuente.includes(`.neq("origen", ORIGEN_DE_TIENDA)`));
  assert.ok(fuente.includes("referencia.is.null,referencia.not.like.${PREFIJO_DE_REVERSA}*"));
});
