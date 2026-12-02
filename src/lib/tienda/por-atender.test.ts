import assert from "node:assert/strict";
import test from "node:test";
import { ordenarPorEspera, sinResponderDe, telefonoCompleto, textoEspera, ultimoDeConversacion, unirEnEspera, urgenciaDeEspera } from "./por-atender";

const sinResponder = {
  total: 3,
  pendientes: [
    { conversation_id: 1, display_name: "Ana", ultimo_mensaje: "¿Llega hoy?", minutos_sin_respuesta: 12, last_message_at: "2026-11-30T20:00:00Z" },
    { conversation_id: 2, display_name: "Luis", ultimo_mensaje: "Quiero\n\nuna garantía", minutos_sin_respuesta: 3000, last_message_at: {} },
  ],
  respuestas_que_no_llegaron: [
    { conversation_id: 1, display_name: "Ana", ultimo_mensaje: "otra", minutos_sin_respuesta: 12, motivo_del_fallo: "número bloqueado" },
    { conversation_id: 3, display_name: "Eva", minutos_sin_respuesta: 90 },
  ],
};

test("sin responder: el que más espera primero y una fila por chat", () => {
  const r = sinResponderDe(sinResponder);
  assert.deepEqual(r.chats.map((c) => c.conversacion), [2, 3, 1]);
  assert.equal(r.total, 3);
  assert.equal(r.chats[0].ultimo, "Quiero una garantía");
  assert.equal(r.chats[0].desde, null, "una fecha que no es texto no se usa");
  assert.equal(r.chats[2].noLlego, "número bloqueado");
  assert.equal(r.chats[2].ultimo, "¿Llega hoy?");
  assert.equal(r.chats[1].noLlego, "WhatsApp rechazó la respuesta.");
  assert.deepEqual(sinResponderDe(null), { total: 0, chats: [] });
});

test("de un chat con el bot apagado: espera solo si el último mensaje es del cliente", () => {
  const ahora = Date.parse("2026-11-30T21:00:00Z");
  const conv = (direction: string) => ({ contacto: { display_name: "Ana" }, mensajes: [{ id: 8, direction: "outbound", content: "hola", created_at: "2026-11-30T10:00:00Z" }, { id: 9, direction, content: "¿sigue?", created_at: "2026-11-30T19:00:00Z" }] });
  assert.deepEqual(ultimoDeConversacion(conv("inbound"), ahora), { nombre: "Ana", ultimo: "¿sigue?", minutos: 120, desde: "2026-11-30T19:00:00Z" });
  assert.equal(ultimoDeConversacion(conv("outbound"), ahora).minutos, null);
  assert.deepEqual(ultimoDeConversacion({}, ahora), { nombre: "", ultimo: "", minutos: null, desde: null });
});

test("los que no esperan van al final", () => {
  const o = ordenarPorEspera([{ minutos: null, apagadoEn: "2026-11-01" }, { minutos: 5, apagadoEn: null }, { minutos: null, apagadoEn: "2026-11-20" }, { minutos: 500, apagadoEn: null }]);
  assert.deepEqual(o.map((x) => x.minutos ?? x.apagadoEn), [500, 5, "2026-11-20", "2026-11-01"]);
});

test("un teléfono oculto no sirve para escribir", () => {
  assert.equal(telefonoCompleto("•••••••1958", "PA"), null);
  assert.equal(telefonoCompleto("***1958", "PA"), null);
  assert.equal(telefonoCompleto("1958", "PA"), null);
  assert.equal(telefonoCompleto("+507 6000-0000", "PA"), "50760000000");
  assert.equal(telefonoCompleto(null, "PA"), null);
});

test("la espera en palabras y cuánto aprieta", () => {
  assert.deepEqual([12, 300, 1440, 4500].map(textoEspera), ["12 min", "5 h", "1 d", "3 d 3 h"]);
  assert.deepEqual([null, 59, 60, 1440].map(urgenciaDeEspera), ["normal", "normal", "atencion", "urgente"]);
});

test("sin responder suma los chats con el bot apagado que esperan, sin repetir ni sumar los que ya respondieron", () => {
  const c = (conversacion: number, minutos: number | null, tiendaId = "t1") => ({ tiendaId, conversacion, minutos });
  const r = unirEnEspera([c(1, 30), c(2, 600)], [c(2, 600), c(3, 90), c(4, null), c(1, 30, "t2")]);
  assert.deepEqual(r.map((x) => `${x.tiendaId}:${x.conversacion}`), ["t1:2", "t1:3", "t1:1", "t2:1"]);
  assert.deepEqual(unirEnEspera([], [c(9, null)]), []);
});
