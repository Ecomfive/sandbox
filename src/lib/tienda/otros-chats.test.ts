import assert from "node:assert/strict";
import test from "node:test";
import type { MensajeChat } from "./chat-tienda";
import { conTelefonoAnterior, estadoDeOtroChat, mensajesSinResponder, sinRepetirNumeros, type MarcaDeLectura } from "./otros-chats";

const SIN_MARCA: MarcaDeLectura = { atendidoEn: null, atendidoMensaje: null, noLeidoEn: null };
const m = (id: number, de: MensajeChat["de"], texto: string, vistoEn: string | null, extra: Partial<MensajeChat> = {}): MensajeChat => ({
  id, conversacionId: 1, de, tipo: "text", texto, estado: null, mediaUrl: null, mediaTipo: null, transcripcion: null, vistoEn, autor: null, ...extra,
});

test("los mensajes del cliente seguidos al final esperan respuesta", () => {
  const chat = [m(1, "cliente", "hola", "2026-12-19T10:00:00Z"), m(2, "equipo", "buenas", "2026-12-19T10:05:00Z"), m(3, "cliente", "¿a qué hora llega?", "2026-12-20T09:00:00Z"), m(4, "cliente", "¿hola?", "2026-12-20T09:30:00Z")];
  assert.deepEqual(mensajesSinResponder(chat, SIN_MARCA).map((x) => x.id), [3, 4]);
  assert.deepEqual(mensajesSinResponder([...chat, m(5, "bot", "ya te contesto", "2026-12-20T09:31:00Z")], SIN_MARCA), []);
});

test("las notas internas no cuentan como respuesta", () => {
  const chat = [m(1, "cliente", "¿dónde está mi pedido?", "2026-12-20T09:00:00Z"), m(2, "equipo", "nota", "2026-12-20T09:01:00Z", { tipo: "note" })];
  assert.equal(mensajesSinResponder(chat, SIN_MARCA).length, 1);
});

test("lo que alguien marcó como leído ya no espera, y si el cliente vuelve a escribir sí", () => {
  const chat = [m(1, "cliente", "pregunta", "2026-12-20T09:00:00Z"), m(2, "cliente", "otra pregunta", "2026-12-20T09:10:00Z")];
  assert.equal(mensajesSinResponder(chat, { ...SIN_MARCA, atendidoMensaje: 2 }).length, 0);
  assert.equal(mensajesSinResponder(chat, { ...SIN_MARCA, atendidoMensaje: 1 }).length, 1);
  assert.equal(mensajesSinResponder(chat, { ...SIN_MARCA, atendidoEn: "2026-12-20T09:05:00Z" }).length, 1);
  assert.equal(mensajesSinResponder(chat, { ...SIN_MARCA, atendidoEn: "2026-12-20T10:00:00Z" }).length, 0);
});

test("sin la hora exacta de un mensaje, uno marcado como leído no vuelve solo", () => {
  const chat = [m(1, "cliente", "pregunta", "2026-12-20T09:00:00Z", { aprox: true })];
  assert.equal(mensajesSinResponder(chat, { ...SIN_MARCA, atendidoEn: "2026-12-19T10:00:00Z" }).length, 0);
});

test("solo cortesía no espera respuesta, salvo que alguien lo marcara como no leído", () => {
  const chat = [m(1, "equipo", "listo", "2026-12-20T09:00:00Z"), m(2, "cliente", "ok gracias", "2026-12-20T09:05:00Z")];
  assert.equal(mensajesSinResponder(chat, SIN_MARCA).length, 0);
  assert.equal(mensajesSinResponder(chat, { ...SIN_MARCA, noLeidoEn: "2026-12-20T09:10:00Z" }).length, 1);
});

test("un chat que nadie quitó siempre sale arriba, con o sin mensajes por responder", () => {
  const callado = [m(1, "equipo", "listo", "2026-12-20T09:00:00Z")];
  assert.deepEqual(estadoDeOtroChat(callado, SIN_MARCA, { descartado: false, descartadoEn: null }), { pendientes: 0, arriba: true });
  const escribio = [m(1, "cliente", "hola", "2026-12-20T09:00:00Z")];
  assert.deepEqual(estadoDeOtroChat(escribio, SIN_MARCA, { descartado: false, descartadoEn: null }), { pendientes: 1, arriba: true });
});

test("un chat quitado vuelve a salir solo si el cliente escribió después de quitarlo", () => {
  const quitado = { descartado: true, descartadoEn: "2026-12-19T12:00:00Z" };
  const antes = [m(1, "cliente", "hola", "2026-12-19T11:00:00Z")];
  assert.deepEqual(estadoDeOtroChat(antes, SIN_MARCA, quitado), { pendientes: 0, arriba: false });
  const despues = [...antes, m(2, "cliente", "¿ya salió?", "2026-12-20T08:00:00Z")];
  assert.deepEqual(estadoDeOtroChat(despues, SIN_MARCA, quitado), { pendientes: 1, arriba: true });
  assert.deepEqual(estadoDeOtroChat([m(1, "cliente", "hola", "2026-12-20T08:00:00Z"), m(2, "equipo", "te ayudo", "2026-12-20T08:05:00Z")], SIN_MARCA, quitado), { pendientes: 0, arriba: false });
});

test("un chat quitado sin fecha (de antes de guardarla) vuelve a salir mientras tenga mensajes sin responder", () => {
  const quitado = { descartado: true, descartadoEn: null };
  assert.equal(estadoDeOtroChat([m(1, "cliente", "hola", "2026-12-01T08:00:00Z")], SIN_MARCA, quitado).arriba, true);
  assert.equal(estadoDeOtroChat([m(1, "cliente", "hola", "2026-12-01T08:00:00Z"), m(2, "equipo", "listo", "2026-12-01T08:05:00Z")], SIN_MARCA, quitado).arriba, false);
});

test("un chat quitado y marcado como no leído después de quitarlo vuelve a salir", () => {
  const quitado = { descartado: true, descartadoEn: "2026-12-19T12:00:00Z" };
  const chat = [m(1, "cliente", "hola", "2026-12-19T11:00:00Z")];
  assert.equal(estadoDeOtroChat(chat, { ...SIN_MARCA, noLeidoEn: "2026-12-20T10:00:00Z" }, quitado).arriba, true);
});

test("la lista de números no repite uno", () => {
  const lista = sinRepetirNumeros([{ telefono: "+50764641958" }, { telefono: "+507 6464-1958" }, { telefono: null }, { telefono: "+50761111111" }]);
  assert.equal(lista.length, 3);
});

test("los teléfonos anteriores del pedido no se repiten y tienen tope", () => {
  assert.deepEqual(conTelefonoAnterior([], "+50761111111"), ["+50761111111"]);
  assert.deepEqual(conTelefonoAnterior(["+50761111111"], "+507 6111-1111"), ["+507 6111-1111"]);
  assert.deepEqual(conTelefonoAnterior(["+50761111111"], null), ["+50761111111"]);
  assert.equal(conTelefonoAnterior(["1", "2", "3", "4", "5"].map((x) => `+5076${x}00000`), "+50769999999").length, 5);
});
