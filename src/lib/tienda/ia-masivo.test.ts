import assert from "node:assert/strict";
import test from "node:test";
import { decidirPrenderIA, MS_CONVERSACION_EN_CURSO } from "./ia-masivo";

const base = { pedidoConfirmado: true, ultimoEsDelCliente: false, nuestroHaceMs: 5 * MS_CONVERSACION_EN_CURSO };

test("se prende con el pedido confirmado, sin mensaje por responder y sin conversación en curso", () => {
  assert.equal(decidirPrenderIA(base), "prender");
});

test("sin pedido o con el pedido por gestionar no se toca", () => {
  assert.equal(decidirPrenderIA({ ...base, pedidoConfirmado: null }), "sin_pedido");
  assert.equal(decidirPrenderIA({ ...base, pedidoConfirmado: false }), "no_confirmado");
});

test("un pedido cancelado cuenta como cerrado: se prende igual si no hay nada por responder", () => {
  assert.equal(decidirPrenderIA({ ...base, pedidoConfirmado: false, pedidoCancelado: true }), "prender");
  assert.equal(decidirPrenderIA({ ...base, pedidoConfirmado: false, pedidoCancelado: true, ultimoEsDelCliente: true, nuestroHaceMs: null }), "mensaje_por_responder");
  assert.equal(decidirPrenderIA({ ...base, pedidoConfirmado: false, pedidoCancelado: false }), "no_confirmado");
});

test("un mensaje del cliente por responder se deja para las asesoras", () => {
  assert.equal(decidirPrenderIA({ ...base, ultimoEsDelCliente: true, nuestroHaceMs: null }), "mensaje_por_responder");
});

test("un cliente que cerró con «gracias» u «ok» (todo lo seguido al final es cortesía) no deja nada por responder: se prende", () => {
  assert.equal(decidirPrenderIA({ ...base, ultimoEsDelCliente: true, soloCortesia: true, nuestroHaceMs: null }), "prender");
  assert.equal(decidirPrenderIA({ ...base, ultimoEsDelCliente: true, soloCortesia: false, nuestroHaceMs: null }), "mensaje_por_responder");
});

test("una conversación en curso (algo nuestro hace menos de una hora, o sin hora) se deja", () => {
  assert.equal(decidirPrenderIA({ ...base, nuestroHaceMs: 10 * 60_000 }), "en_curso");
  assert.equal(decidirPrenderIA({ ...base, nuestroHaceMs: null }), "en_curso");
});
