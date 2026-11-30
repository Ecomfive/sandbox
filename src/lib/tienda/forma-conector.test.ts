import assert from "node:assert/strict";
import test from "node:test";
import { formaDe, parametrosDe, primeraConversacion } from "./forma-conector";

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

test("los parámetros de una función y la primera conversación", () => {
  assert.deepEqual(parametrosDe({ properties: { limite: {}, solo_pendientes: {} } }), ["limite", "solo_pendientes"]);
  assert.deepEqual(parametrosDe(null), []);
  assert.equal(primeraConversacion(respuesta), 41);
  assert.equal(primeraConversacion({}), null);
});
