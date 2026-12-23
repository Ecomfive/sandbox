import assert from "node:assert/strict";
import test from "node:test";
import { esEstadoSinRetiro, productoDelPedido, tiendaDeTexto } from "./reembolso-sin-retiro";

test("solo «No se retira aprobado por Administración» dispara el registro (sin importar tildes ni mayúsculas)", () => {
  assert.equal(esEstadoSinRetiro("No se retira aprobado por Administración"), true);
  assert.equal(esEstadoSinRetiro("no se retira aprobado por administracion"), true);
  assert.equal(esEstadoSinRetiro("Hecho"), false);
  assert.equal(esEstadoSinRetiro(null), false);
});

test("la tienda sale del nombre de la tienda del pedido o del texto de la solicitud", () => {
  assert.equal(tiendaDeTexto("KENKU PAN"), "Kenku");
  assert.equal(tiendaDeTexto(null, "NUVO O"), "Nuvo");
  assert.equal(tiendaDeTexto("CLICKSI"), "Clicksi");
  assert.equal(tiendaDeTexto("Tienda rara", null), null);
});

test("el producto se toma solo si el pedido trae uno, vinculado al inventario", () => {
  assert.deepEqual(productoDelPedido([{ sku_maestro_id: "a", cantidad: 2 }, { sku_maestro_id: null, cantidad: 1, es_servicio: true }]), { skuId: "a", unidades: 2 });
  assert.ok("motivo" in productoDelPedido([{ sku_maestro_id: "a", cantidad: 1 }, { sku_maestro_id: "b", cantidad: 1 }]));
  assert.ok("motivo" in productoDelPedido([{ sku_maestro_id: null, cantidad: 1 }]));
  assert.ok("motivo" in productoDelPedido([]));
  assert.deepEqual(productoDelPedido([{ sku_maestro_id: "a", cantidad: "0" }]), { skuId: "a", unidades: 1 });
});
