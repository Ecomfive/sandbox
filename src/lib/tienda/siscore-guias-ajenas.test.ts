import assert from "node:assert/strict";
import test from "node:test";
import { guiaDeOtraTienda, soloLasDelPedido } from "./siscore-guias-ajenas";

const KENKU = "tienda-kenku";
const OFERFY = "tienda-oferfy";
const CR = "tienda-cr";
const U_KENKU = "unidad-kenku";
const U_KENKU_2 = "unidad-kenku-2";
const U_OFERFY = "unidad-oferfy";
const deKenku = new Set([U_KENKU]);
const sinUnidad = new Set<string>();

test("una guía nueva (sin fila guardada) se guarda", () => {
  assert.equal(guiaDeOtraTienda(undefined, KENKU, deKenku), false);
  assert.equal(guiaDeOtraTienda(null, KENKU, deKenku), false);
});

test("la misma tienda vuelve a leer sus guías: se actualizan", () => {
  assert.equal(guiaDeOtraTienda({ tiendaId: KENKU, ordenId: "o1", unidadOrden: U_KENKU }, KENKU, deKenku), false);
  assert.equal(guiaDeOtraTienda({ tiendaId: KENKU, ordenId: null, unidadOrden: null }, KENKU, deKenku), false);
});

test("la misma tienda sin unidad de Finanzas conocida (tienda nueva, nombre que no coincide) sigue guardando sus guías con pedido", () => {
  assert.equal(guiaDeOtraTienda({ tiendaId: KENKU, ordenId: "o1", unidadOrden: U_KENKU }, KENKU, sinUnidad), false);
  assert.equal(guiaDeOtraTienda({ tiendaId: KENKU, ordenId: "o1", unidadOrden: null }, KENKU, sinUnidad), false);
  // Guardada con la misma tienda: es de la misma tienda aunque la unidad de su pedido no coincida.
  assert.equal(guiaDeOtraTienda({ tiendaId: KENKU, ordenId: "o2", unidadOrden: U_OFERFY }, KENKU, deKenku), false);
});

test("una guía sin tienda (quedó así antes del 25 nov) se guarda", () => {
  assert.equal(guiaDeOtraTienda({ tiendaId: null, ordenId: null, unidadOrden: null }, KENKU, deKenku), false);
  // Con pedido de la unidad de la tienda, o con un pedido que no se pudo ubicar, o sin unidad conocida: no es claro que sea de otra.
  assert.equal(guiaDeOtraTienda({ tiendaId: null, ordenId: "o1", unidadOrden: U_KENKU }, KENKU, deKenku), false);
  assert.equal(guiaDeOtraTienda({ tiendaId: null, ordenId: "o3", unidadOrden: null }, KENKU, deKenku), false);
  assert.equal(guiaDeOtraTienda({ tiendaId: null, ordenId: "o2", unidadOrden: U_OFERFY }, KENKU, sinUnidad), false);
});

test("una guía guardada con otra tienda no se toca", () => {
  assert.equal(guiaDeOtraTienda({ tiendaId: OFERFY, ordenId: "o2", unidadOrden: U_OFERFY }, KENKU, deKenku), true);
  assert.equal(guiaDeOtraTienda({ tiendaId: OFERFY, ordenId: null, unidadOrden: null }, KENKU, deKenku), true);
  // De una tienda de otro país (que la persona no ve), con o sin unidad conocida.
  assert.equal(guiaDeOtraTienda({ tiendaId: CR, ordenId: null, unidadOrden: null }, KENKU, deKenku), true);
  assert.equal(guiaDeOtraTienda({ tiendaId: CR, ordenId: "o4", unidadOrden: null }, KENKU, sinUnidad), true);
});

test("una guía sin tienda unida a un pedido de otra unidad conocida no se toca", () => {
  assert.equal(guiaDeOtraTienda({ tiendaId: null, ordenId: "o2", unidadOrden: U_OFERFY }, KENKU, deKenku), true);
});

test("una tienda que coincide con dos unidades activas acepta los pedidos de cualquiera de las dos", () => {
  const dos = new Set([U_KENKU, U_KENKU_2]);
  assert.equal(guiaDeOtraTienda({ tiendaId: null, ordenId: "o1", unidadOrden: U_KENKU }, KENKU, dos), false);
  assert.equal(guiaDeOtraTienda({ tiendaId: null, ordenId: "o5", unidadOrden: U_KENKU_2 }, KENKU, dos), false);
  assert.equal(guiaDeOtraTienda({ tiendaId: null, ordenId: "o2", unidadOrden: U_OFERFY }, KENKU, dos), true);
});

test("«Actualizar este pedido» solo deja las guías de ese pedido", () => {
  const guias = [{ guia: "7224151768" }, { guia: "7224151769" }, { guia: "9999999999" }];
  assert.deepEqual(soloLasDelPedido(guias, new Set(["7224151768"])), [{ guia: "7224151768" }]);
  assert.deepEqual(soloLasDelPedido(guias, new Set()), []);
  assert.equal(soloLasDelPedido(guias, null), guias);
  assert.equal(soloLasDelPedido(guias, undefined), guias);
});
