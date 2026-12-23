import assert from "node:assert/strict";
import test from "node:test";
import { ventanaAbiertaPorHora, type MensajeChat } from "./chat-tienda";

const ahora = Date.parse("2026-12-23T18:00:00Z");
const m = (de: "cliente" | "bot" | "equipo", vistoEn: string | null, extra: Partial<MensajeChat> = {}): MensajeChat =>
  ({ id: 1, conversacionId: 1, de, tipo: "text", texto: "", estado: null, mediaUrl: null, mediaTipo: null, transcripcion: null, vistoEn, autor: null, ...extra }) as MensajeChat;

test("la ventana está abierta por la hora del cliente aunque un mensaje nuestro haya fallado", () => {
  const fallido = m("equipo", "2026-12-23T17:55:00Z", { id: 2, estado: "failed" });
  assert.equal(ventanaAbiertaPorHora([m("cliente", "2026-12-23T12:28:00Z"), fallido], ahora), true);
});

test("no se reintenta sin hora exacta, con la hora aproximada ni pasadas 24 horas", () => {
  assert.equal(ventanaAbiertaPorHora([m("cliente", null)], ahora), false);
  assert.equal(ventanaAbiertaPorHora([m("cliente", "2026-12-23T12:28:00Z", { aprox: true })], ahora), false);
  assert.equal(ventanaAbiertaPorHora([m("cliente", "2026-12-22T12:28:00Z")], ahora), false);
  assert.equal(ventanaAbiertaPorHora([m("bot", "2026-12-23T12:28:00Z")], ahora), false);
});
