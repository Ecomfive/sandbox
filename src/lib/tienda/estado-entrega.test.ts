import assert from "node:assert/strict";
import test from "node:test";
import { contradiceEntrega, esCierreSinEntrega, esRechazoEnTexto, situacionDeEntrega } from "./estado-entrega";

test("RECOLECTADO es que el delivery tiene el paquete: nunca entregado", () => {
  const r = situacionDeEntrega({ grupo: "en_ruta", estado: "RECOLECTADO" });
  assert.equal(r.situacion, "con_delivery");
  assert.equal(esCierreSinEntrega({ grupo: "en_ruta", estado: "RECOLECTADO" }), false);
});

test("POSPUESTO y FALLIDO siguen en ruta pero dicen qué hacer", () => {
  assert.deepEqual([situacionDeEntrega({ grupo: "en_ruta", estado: "POSPUESTO" }).situacion, situacionDeEntrega({ grupo: "en_ruta", estado: "POSPUESTO" }).gestion], ["pospuesto", "reprogramar"]);
  assert.equal(situacionDeEntrega({ grupo: "en_ruta", estado: "FALLIDO", causa: "no responde" }).situacion, "fallido");
});

test("un POSPUESTO o FALLIDO cuyo comentario dice que el cliente rechazó es un rechazo, para cancelar", () => {
  const r = situacionDeEntrega({ grupo: "en_ruta", estado: "POSPUESTO", causa: "Cliente rechazó el pedido" });
  assert.equal(r.situacion, "rechazado");
  assert.equal(r.gestion, "cancelar");
  assert.equal(situacionDeEntrega({ grupo: "en_ruta", estado: "FALLIDO", causa: "el cliente devuelve el pedido porque el precio no es correcto" }).situacion, "rechazado");
  assert.equal(situacionDeEntrega({ grupo: "en_ruta", estado: "POSPUESTO", causa: "para el viernes" }).situacion, "pospuesto", "una fecha no es un rechazo");
  assert.equal(esRechazoEnTexto("se cancela directo a la caja"), false, "cobrar en caja no es rechazar");
});

test("lo que Monday manda a rechazado o devuelto, y DESINTEGRADO de los asesores, no sigue «en ruta»", () => {
  assert.equal(situacionDeEntrega({ grupo: "rechazado", estado: "RECHAZADO" }).situacion, "rechazado");
  assert.equal(situacionDeEntrega({ grupo: "rechazado", estado: "DEVUELTO" }).situacion, "devuelto");
  assert.equal(situacionDeEntrega({ grupo: "en_ruta", estado: "POSPUESTO", asesores: "DESINTEGRADO" }).situacion, "devuelto");
  assert.equal(esCierreSinEntrega({ grupo: "en_ruta", estado: "FALLIDO", asesores: "RECHAZADO" }), true);
});

test("Servientrega: devuelta es devuelto; «destinatario rechaza el envío» es rechazo; una novedad sigue en ruta con contacto", () => {
  assert.equal(situacionDeEntrega({ grupo: "rechazado", estado: "DEVOLUCION AL REMITENTE", fuente: "siscore" }).situacion, "devuelto");
  assert.equal(situacionDeEntrega({ grupo: "en_ruta", estado: "DESTINATARIO RECHAZA EL ENVIO", fuente: "siscore" }).situacion, "rechazado");
  const n = situacionDeEntrega({ grupo: "en_ruta", novedad: true, estado: "CLIENTE NO LOCALIZADO", fuente: "siscore" });
  assert.deepEqual([n.situacion, n.gestion], ["novedad", "contactar"]);
  assert.equal(situacionDeEntrega({ grupo: "entregado", estado: "ENTREGADO" }).situacion, "entregado");
});

test("un pedido que el sistema tiene entregado se puede revisar si Monday o Servientrega dicen otra cosa", () => {
  assert.equal(contradiceEntrega({ grupo: "en_ruta", estado: "RECOLECTADO" }), true);
  assert.equal(contradiceEntrega({ grupo: "en_ruta", estado: "POSPUESTO" }), true);
  assert.equal(contradiceEntrega({ grupo: "rechazado", estado: "DEVUELTO" }), true);
  assert.equal(contradiceEntrega({ grupo: "entregado", estado: "ENTREGADO" }), false);
  assert.equal(contradiceEntrega(null), false, "sin registro no hay contradicción");
});
