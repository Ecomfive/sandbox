import assert from "node:assert/strict";
import test from "node:test";
import { decidirTrasError, ESPERAS_DE_REINTENTO_S, MAX_ESPERAS_DE_LIMITE } from "./salida-chat";

test("una falla pasajera de iComfly se espera y se reintenta, cada vez más despacio, y luego se rinde", () => {
  const lento = "iComfly no respondió a tiempo: el mensaje no salió. Vuelve a intentarlo en un momento.";
  assert.deepEqual(decidirTrasError(lento, false, 0, 0), { accion: "esperar", segundos: ESPERAS_DE_REINTENTO_S[0], porLimite: false });
  assert.deepEqual(decidirTrasError(lento, false, 1, 0), { accion: "esperar", segundos: ESPERAS_DE_REINTENTO_S[1], porLimite: false });
  assert.deepEqual(decidirTrasError(lento, false, ESPERAS_DE_REINTENTO_S.length, 0), { accion: "fallar" });
});

test("el límite de seguridad de iComfly espera lo que dice y no reintenta sin fin", () => {
  const limite = "Límite de seguridad del conector: espera ~38s. Cupo del conector…";
  assert.deepEqual(decidirTrasError(limite, false, 0, 0), { accion: "esperar", segundos: 38, porLimite: true });
  assert.deepEqual(decidirTrasError(limite, false, 0, MAX_ESPERAS_DE_LIMITE), { accion: "fallar" });
});

test("rechazo de ventana de 24 h o de ventana abierta: se reintenta el que iComfly no dejó, el que pide plantilla no", () => {
  assert.deepEqual(decidirTrasError("Pasaron más de 24 horas…", true, 0, 0), { accion: "fallar" });
  assert.equal(decidirTrasError("iComfly no dejó enviar el mensaje aunque la ventana de 24 h está abierta.", false, 0, 0).accion, "esperar");
});

test("la red de quien escribe también se reintenta; un error de otro tipo no", () => {
  assert.equal(decidirTrasError("No se pudo comunicar con el servidor.", false, 0, 0).accion, "esperar");
  assert.equal(decidirTrasError("El pedido no tiene un teléfono válido.", false, 0, 0).accion, "fallar");
  assert.equal(decidirTrasError("La tienda no está conectada a iComfly.", false, 0, 0).accion, "fallar");
});
