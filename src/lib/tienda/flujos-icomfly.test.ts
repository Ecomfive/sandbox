import assert from "node:assert/strict";
import test from "node:test";
import { compilarFlujos, esDeUnFlujo, idsDeFlujos, textosDeFlujo } from "./flujos-icomfly";

test("los ids de los flujos salen de la primera lista de la respuesta, sea cual sea su llave", () => {
  assert.deepEqual(idsDeFlujos({ ok: true, reglas: [{ id: 12, nombre: "A" }, { flujo_id: "x9" }, { nombre: "sin id" }] }), [12, "x9"]);
  assert.deepEqual(idsDeFlujos([{ id: 1 }, { id: 1 }, { id: 2 }]), [1, 2]);
  assert.deepEqual(idsDeFlujos({ ok: true }), []);
  assert.equal(idsDeFlujos({ flujos: Array.from({ length: 80 }, (_, i) => ({ id: i + 1 })) }, 5).length, 5);
});

test("los textos de un flujo se buscan en todos sus nodos, solo en llaves de texto y con tres palabras o más", () => {
  const flujo = {
    ok: true,
    flujo: {
      nombre: "Recompra · Agradecimiento",
      nodos: [
        { tipo: "mensaje", mensaje: "¡Muchas gracias por tu compra, que tengas un excelente día! 😊👋" },
        { tipo: "imagen", caption: "Hola {{nombre}}, tu pedido va en camino" },
        { tipo: "espera", horas: 2, mensaje: "ok" },
        { tipo: "plantilla", plantilla: "recompra_30_dias" },
      ],
    },
  };
  assert.deepEqual(textosDeFlujo(flujo), ["¡Muchas gracias por tu compra, que tengas un excelente día! 😊👋", "Hola {{nombre}}, tu pedido va en camino"]);
});

test("un mensaje que dice lo mismo que un flujo es del flujo, sin importar tildes, mayúsculas ni emojis", () => {
  const flujos = compilarFlujos(["¡Muchas gracias por tu compra, que tengas un excelente día! 😊👋"]);
  assert.equal(esDeUnFlujo("¡Muchas gracias por tu compra, que tengas un excelente día! 😊👋", flujos), true);
  assert.equal(esDeUnFlujo("muchas gracias por tu compra que tengas un excelente dia", flujos), true);
  assert.equal(esDeUnFlujo("Muchas gracias por tu compra, Víctor", flujos), false);
  assert.equal(esDeUnFlujo("", flujos), false);
});

test("lo que el flujo rellena (nombre, producto) se toma como un comodín", () => {
  const flujos = compilarFlujos(["Hola {{nombre}}, tu pedido de {{producto}} va en camino 🚚", "Hola {1}, ¿ya recibiste tu pedido?"]);
  assert.equal(esDeUnFlujo("Hola María José, tu pedido de Crema Facial va en camino 🚚", flujos), true);
  assert.equal(esDeUnFlujo("Hola Luis, ¿ya recibiste tu pedido?", flujos), true);
  assert.equal(esDeUnFlujo("Hola Luis, tu pedido ya llegó", flujos), false);
});

test("un texto corto o sin palabras fijas no se usa: valdría para cualquier mensaje", () => {
  assert.equal(compilarFlujos(["Gracias", "ok listo", "{{nombre}} {{producto}} {{pedido}}"]).length, 0);
  assert.equal(esDeUnFlujo("gracias", compilarFlujos(["Gracias"])), false);
});
