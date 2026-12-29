import { test } from "node:test";
import assert from "node:assert/strict";
import { coincideBusqueda, type PedidoBuscable } from "./buscar-pedido";

const pedido: PedidoBuscable = {
  numero: "150219",
  tienda: "OFERFY",
  tiendaTitulo: "Oferfy",
  productos: ["1× Tratamiento Tensor Instantáneo", "2× Spray Removedor de Lipomas"],
  cliente: { nombre: "Ana Pérez", telefono: "+507 6123-4548", direccion: "Calle 50, edificio Torres", corregimiento: "Las 24 de Diciembre" },
  pedidosEntrega: [
    { numero: "150219", tiendaTitulo: "Oferfy", lineas: [{ nombre: "Tratamiento Tensor" }] },
    { numero: "CS22678", tiendaTitulo: "ClickSi", lineas: [{ nombre: "Faja Reductora" }] },
  ],
};

test("vacío muestra todo", () => {
  assert.equal(coincideBusqueda(pedido, ""), true);
  assert.equal(coincideBusqueda(pedido, "   "), true);
});

test("por número, con o sin #, y por parte del número", () => {
  assert.equal(coincideBusqueda(pedido, "150219"), true);
  assert.equal(coincideBusqueda(pedido, "#150219"), true);
  assert.equal(coincideBusqueda(pedido, "0219"), true);
  assert.equal(coincideBusqueda(pedido, "cs22678"), true);
  assert.equal(coincideBusqueda(pedido, "999999"), false);
});

test("por producto, cliente, zona o tienda, sin tildes ni mayúsculas; cada palabra cuenta", () => {
  assert.equal(coincideBusqueda(pedido, "lipomas"), true);
  assert.equal(coincideBusqueda(pedido, "perez"), true);
  assert.equal(coincideBusqueda(pedido, "24 diciembre"), true);
  assert.equal(coincideBusqueda(pedido, "clicksi faja"), true);
  assert.equal(coincideBusqueda(pedido, "oferfy faja"), true);
  assert.equal(coincideBusqueda(pedido, "lipomas nuvo"), false);
});

test("por teléfono, aunque se escriba con espacios o sin guion", () => {
  assert.equal(coincideBusqueda(pedido, "61234548"), true);
  assert.equal(coincideBusqueda(pedido, "6123 4548"), true);
  assert.equal(coincideBusqueda(pedido, "4548"), true);
  assert.equal(coincideBusqueda(pedido, "7777"), false);
});

test("un pedido sin cliente ni entregas compartidas no se rompe", () => {
  const solo: PedidoBuscable = { numero: "45969", tienda: null, productos: [], cliente: null, pedidosEntrega: null };
  assert.equal(coincideBusqueda(solo, "45969"), true);
  assert.equal(coincideBusqueda(solo, "kenku"), false);
});
