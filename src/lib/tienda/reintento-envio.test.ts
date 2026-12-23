import assert from "node:assert/strict";
import test from "node:test";
import { esFallaPasajeraDeIcomfly, yaSalioElMensaje, type MensajeChat } from "./chat-tienda";

const msg = (de: "cliente" | "bot" | "equipo", texto: string, vistoEn: string | null, extra: Partial<MensajeChat> = {}): MensajeChat =>
  ({ id: 1, conversacionId: 1, de, tipo: "text", texto, estado: "sent", mediaUrl: null, mediaTipo: null, transcripcion: null, vistoEn, autor: null, ...extra }) as MensajeChat;

const desde = Date.parse("2026-12-23T18:00:00Z");

test("una falla pasajera es la de iComfly lento o caído o sin respuesta a tiempo, no cualquier error", () => {
  assert.equal(esFallaPasajeraDeIcomfly("iComfly está lento o caído en este momento: se vuelve a intentar solo."), true);
  assert.equal(esFallaPasajeraDeIcomfly("iComfly tardó demasiado en responder: se vuelve a intentar solo."), true);
  assert.equal(esFallaPasajeraDeIcomfly("Teléfono no válido"), false);
  assert.equal(esFallaPasajeraDeIcomfly("Límite de seguridad del conector: espera ~30s"), false);
  assert.equal(esFallaPasajeraDeIcomfly(null), false);
});

test("un mensaje que ya salió no se vuelve a mandar", () => {
  const salio = msg("equipo", "Hola, ¿recibes el sábado?", "2026-12-23T18:00:20Z");
  assert.equal(yaSalioElMensaje([msg("cliente", "ok", "2026-12-23T17:00:00Z"), salio], "hola, ¿recibes el sabado?", desde), true);
});

test("no cuenta lo del cliente, lo fallido, lo anterior al intento ni un texto distinto", () => {
  assert.equal(yaSalioElMensaje([msg("cliente", "Hola", "2026-12-23T18:00:20Z")], "Hola", desde), false);
  assert.equal(yaSalioElMensaje([msg("equipo", "Hola", "2026-12-23T18:00:20Z", { estado: "failed" })], "Hola", desde), false);
  assert.equal(yaSalioElMensaje([msg("equipo", "Hola", "2026-12-23T10:00:00Z")], "Hola", desde), false);
  assert.equal(yaSalioElMensaje([msg("equipo", "Otro texto", "2026-12-23T18:00:20Z")], "Hola", desde), false);
});

test("sin hora no se sabe y se da por salido, para no mandar dos veces", () => {
  assert.equal(yaSalioElMensaje([msg("equipo", "Hola", null)], "Hola", desde), true);
});
