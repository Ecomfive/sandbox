import assert from "node:assert/strict";
import { test } from "node:test";
import { armarQuitarEtiquetaChat, etiquetaDeRequerimiento, herramientaQuitarEtiquetaChat } from "./etiquetas-chat";

const lista = {
  ok: true,
  labels: [
    { id: 31539, name: "SEGUIMIENTO", color: "#00f", created_at: "2025-12-12", usage_count: "4" },
    { id: 31540, name: "REQUERIMIENTO HUMANO", color: "#f00", created_at: "2025-12-12", usage_count: "12" },
  ],
};

test("encuentra la etiqueta de requerimiento humano y solo esa", () => {
  assert.deepEqual(etiquetaDeRequerimiento(lista), { id: 31540, nombre: "REQUERIMIENTO HUMANO" });
  assert.deepEqual(etiquetaDeRequerimiento({ labels: [{ id: 7, name: " requerimiento humano " }] }), { id: 7, nombre: "requerimiento humano" });
  assert.equal(etiquetaDeRequerimiento({ labels: [{ id: 1, name: "REQUERIMIENTO HUMANO URGENTE" }, { id: 2, name: "OTRA" }] }), null);
  assert.equal(etiquetaDeRequerimiento({ labels: [{ id: "x", name: "REQUERIMIENTO HUMANO" }] }), null);
  assert.equal(etiquetaDeRequerimiento(null), null);
  assert.equal(etiquetaDeRequerimiento({ ok: false }), null);
});

test("elige la herramienta que quita etiquetas de un chat, no la de los pedidos", () => {
  const hs = [{ name: "quitar_etiqueta" }, { name: "quitar_etiqueta_chat" }, { name: "poner_etiqueta_chat" }];
  assert.equal(herramientaQuitarEtiquetaChat(hs)?.name, "quitar_etiqueta_chat");
  assert.equal(herramientaQuitarEtiquetaChat([{ name: "quitar_etiqueta" }, { name: "poner_etiqueta_chat" }]), null);
  assert.equal(herramientaQuitarEtiquetaChat([{ name: "eliminar_etiqueta_de_conversacion" }])?.name, "eliminar_etiqueta_de_conversacion");
});

test("arma los argumentos según lo que pida el esquema", () => {
  const p = { conversacionId: 99, etiquetaId: 31540, etiqueta: "REQUERIMIENTO HUMANO" };
  const conId = { name: "quitar_etiqueta_chat", inputSchema: { properties: { conversation_id: { type: "number" }, label_id: { type: "number" } } } };
  assert.deepEqual(armarQuitarEtiquetaChat(conId, p), { args: { conversation_id: 99, label_id: 31540 } });
  const conNombre = { name: "x", inputSchema: { properties: { conversation_id: {}, etiqueta: {} } } };
  assert.deepEqual(armarQuitarEtiquetaChat(conNombre, p), { args: { conversation_id: 99, etiqueta: "REQUERIMIENTO HUMANO" } });
  const conLista = { name: "x", inputSchema: { properties: { chat_id: {}, label_ids: {} } } };
  assert.deepEqual(armarQuitarEtiquetaChat(conLista, p), { args: { chat_id: 99, label_ids: [31540] } });
  assert.ok("error" in armarQuitarEtiquetaChat({ name: "x", inputSchema: { properties: { label_id: {} } } }, p));
  assert.ok("error" in armarQuitarEtiquetaChat({ name: "x", inputSchema: { properties: { conversation_id: {} } } }, p));
  assert.ok("error" in armarQuitarEtiquetaChat({ name: "x" }, p));
});
