import assert from "node:assert/strict";
import { test } from "node:test";
import { leerPlantillas, limpiarPlantilla, marcasDesconocidas, mensajeContacto } from "./mensajes-contacto";

const D = { cliente: "ANA PÉREZ", delivery: "Luis", tienda: "Kenku", numero: "#9001", lineas: [{ nombre: "Crema de prueba", cantidad: 2 }], cobrar: 34.99 };

test("sin plantilla de la tienda sale el mensaje de siempre, con los datos del pedido", () => {
  assert.equal(mensajeContacto({}, D), "Hola Ana, soy Luis, el delivery de Kenku. Hoy le llevo su pedido #9001 (2 Crema de prueba). Son $34.99 al recibir. ¿A qué hora le queda bien recibirlo?");
});

test("cada tienda usa la suya, aunque el nombre venga en mayúsculas", () => {
  const p = leerPlantillas({ Nuvo: "Hola {cliente}\nPedido {pedido}. {cobro}", Kenku: "Kenku: {pedido}", Otra: "no" });
  assert.deepEqual(Object.keys(p).sort(), ["Kenku", "Nuvo"]);
  assert.equal(mensajeContacto(p, { ...D, tienda: "NUVO" }), "Hola Ana\nPedido 9001. Son $34.99 al recibir.");
  assert.equal(mensajeContacto(p, D), "Kenku: 9001");
  // En otro espacio valen solo sus tiendas.
  const otro = leerPlantillas({ "TIENDA NUEVA": "Pedido {pedido}", Kenku: "no" }, ["TIENDA NUEVA"]);
  assert.deepEqual(Object.keys(otro), ["TIENDA NUEVA"]);
  assert.equal(mensajeContacto(otro, { ...D, tienda: "Tienda Nueva" }), "Pedido 9001");
});

test("sin nombre no queda un hueco; pagado no pide cobro; en espera no dice nada del pago", () => {
  assert.match(mensajeContacto({}, { ...D, cliente: null }), /^Hola, soy Luis/);
  assert.match(mensajeContacto({}, { ...D, cobrar: 0 }), /Ya está pagado\./);
  assert.doesNotMatch(mensajeContacto({}, { ...D, cobrar: 0, sinCobro: true }), /pagado|recibir\./);
});

test("avisa de una marca que no existe y limpia los espacios", () => {
  assert.deepEqual(marcasDesconocidas("Hola {nombre}, {cliente} {nombre}"), ["{nombre}"]);
  assert.equal(limpiarPlantilla("  Hola   {cliente} \r\n\r\n\r\n\r\nchao "), "Hola {cliente}\n\nchao");
});
