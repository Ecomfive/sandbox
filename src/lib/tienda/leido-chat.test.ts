import assert from "node:assert/strict";
import { test } from "node:test";
import { armarMarcarLeido, herramientaMarcarLeido } from "./leido-chat";

const h = (name: string, properties: Record<string, unknown>) => ({ name, description: "", inputSchema: { type: "object", properties } });

test("reconoce la herramienta de marcar como leído", () => {
  assert.equal(herramientaMarcarLeido([h("pausar_bot", {}), h("marcar_chat_leido", {})])?.name, "marcar_chat_leido");
  assert.equal(herramientaMarcarLeido([h("mark_conversation_read", {})])?.name, "mark_conversation_read");
  assert.equal(herramientaMarcarLeido([h("listar_chats", {})]), null);
});

test("sin la herramienta manda lo de siempre", () => {
  assert.deepEqual(armarMarcarLeido(null, { conversacionId: 7, leido: true }), { args: { conversation_id: 7, leido: true } });
});

test("arma los argumentos con lo que pide el esquema", () => {
  assert.deepEqual(armarMarcarLeido(h("marcar_chat_leido", { conversation_id: {}, leido: {} }), { conversacionId: 7, leido: true }), { args: { conversation_id: 7, leido: true } });
  assert.deepEqual(armarMarcarLeido(h("x", { chat_id: {}, read: {} }), { conversacionId: 7, leido: false }), { args: { chat_id: 7, read: false } });
  assert.deepEqual(armarMarcarLeido(h("x", { conversation_id: {}, unread: {} }), { conversacionId: 7, leido: true }), { args: { conversation_id: 7, unread: false } });
});

test("una herramienta sin parámetro de leído sirve para marcar leído, no para no leído", () => {
  assert.deepEqual(armarMarcarLeido(h("marcar_chat_leido", { conversation_id: {} }), { conversacionId: 7, leido: true }), { args: { conversation_id: 7 } });
  const r = armarMarcarLeido(h("marcar_chat_leido", { conversation_id: {} }), { conversacionId: 7, leido: false });
  assert.ok("error" in r);
});

test("para no leído se prefiere una función propia y no pide nada más", () => {
  const lista = [h("marcar_chat_leido", { conversation_id: {} }), h("marcar_chat_no_leido", { conversation_id: {} })];
  assert.equal(herramientaMarcarLeido(lista, false)?.name, "marcar_chat_no_leido");
  assert.equal(herramientaMarcarLeido(lista, true)?.name, "marcar_chat_leido");
  assert.deepEqual(armarMarcarLeido(lista[1], { conversacionId: 7, leido: false }), { args: { conversation_id: 7 } });
  assert.ok("error" in armarMarcarLeido(lista[1], { conversacionId: 7, leido: true }));
  // Sin función propia, la misma de leído si trae un parámetro.
  assert.equal(herramientaMarcarLeido([h("marcar_chat_leido", { conversation_id: {}, leido: {} })], false)?.name, "marcar_chat_leido");
});

test("si el esquema no dice a qué chat, el error nombra sus parámetros", () => {
  const r = armarMarcarLeido(h("marcar_chat_leido", { foo: {}, bar: {} }), { conversacionId: 7, leido: true });
  assert.ok("error" in r && /foo, bar/.test(r.error));
});
