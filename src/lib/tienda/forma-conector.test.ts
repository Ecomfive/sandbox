import assert from "node:assert/strict";
import test from "node:test";
import { conversacionesParaMirar, formaDe, primeraConversacion } from "./forma-conector";

const respuesta = {
  conversaciones: [
    { id: 41, display_name: "Cliente Inventado", phone_number: "50760000000", chatbot_disabled: true, metadata: { human_review: { reason: "handoff_requested" } }, last_message_at: {} },
    { id: 42, display_name: "Otro", phone_number: "50761111111", chatbot_disabled: false, metadata: {}, last_message_at: {} },
  ],
};

test("solo se anotan nombres y tipos de campos, nunca lo que dicen", () => {
  const f = formaDe(respuesta).join(" ");
  assert.match(f, /conversaciones\[\]\.chatbot_disabled:boolean\(1\/2\)/);
  assert.match(f, /conversaciones\[\]\.metadata\.human_review\.reason:string/);
  assert.match(f, /conversaciones\[\]\.last_message_at:objeto vacío×2/);
  for (const secreto of ["Inventado", "50760000000", "handoff_requested"]) assert.ok(!f.includes(secreto), secreto);
});

test("un teléfono usado como nombre de campo no se escribe", () => {
  assert.ok(!formaDe({ "50760000000": { x: 1 } }).join(" ").includes("50760000000"));
});

test("la primera conversación", () => {
  assert.equal(primeraConversacion(respuesta), 41);
  assert.equal(primeraConversacion({}), null);
});

test("los chats que se abren: primero donde pudo escribir una persona", () => {
  const datos = {
    conversaciones: [
      { id: 1, last_message_sender: "contact" },
      { id: 2, last_message_sender: "bot" },
      { id: 3, last_message_sender: "agent" },
      { id: 4, last_message_sender: null },
      { id: 5, last_message_sender: "user" },
      { id: "x" },
    ],
  };
  assert.deepEqual(conversacionesParaMirar(datos, 4), [3, 5, 1, 2]);
  assert.deepEqual(conversacionesParaMirar(datos, 2), [3, 5]);
  assert.deepEqual(conversacionesParaMirar(null), []);
});
