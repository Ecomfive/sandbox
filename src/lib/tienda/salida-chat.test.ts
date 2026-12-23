import assert from "node:assert/strict";
import test from "node:test";
import { REGLAS_DE_LIMITE } from "./chat-tienda";
import { decidirTrasError, ESPERAS_DE_REINTENTO_S, MAX_ESPERAS_DE_LIMITE, motivoCortoDeFallo, razonDeEspera, textoDeError } from "./salida-chat";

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

const AVISO_44767 =
  "Límite de seguridad del conector (no es una falla ni una caída de iComfly): el cliente no ha respondido los últimos 2 mensajes; a partir del 3.º seguido sin respuesta va 1 mensaje cada 2 min al mismo número. Espera ~27s. Cupo del conector en las últimas 24 h: quedan 1.834 de 2.000 mensajes; 161 de 200 contactos nuevos del tope base. Los cupos no se suben: protegen la calidad de tu número en Meta.";

test("el aviso del límite (que habla de 24 h) espera lo que dice y se reintenta dos veces antes de fallar", () => {
  assert.equal(MAX_ESPERAS_DE_LIMITE, 2);
  // Antes se tomaba por un error de ventana y se rendía al primer intento.
  assert.deepEqual(decidirTrasError(AVISO_44767, false, 0, 0), { accion: "esperar", segundos: 27, porLimite: true });
  assert.deepEqual(decidirTrasError(AVISO_44767, false, 0, 1), { accion: "esperar", segundos: 27, porLimite: true });
  assert.deepEqual(decidirTrasError(AVISO_44767, false, 0, 2), { accion: "fallar" });
});

test("la razón de la espera se dice sin hablar de 24 horas", () => {
  assert.match(razonDeEspera("racha", REGLAS_DE_LIMITE), /no ha respondido tus últimos 2 mensajes: iComfly deja pasar 1 cada 2 min/);
  assert.match(razonDeEspera("limite", REGLAS_DE_LIMITE, AVISO_44767), /1 cada 2 min al mismo número\. Se envía solo/);
  assert.match(razonDeEspera("limite", REGLAS_DE_LIMITE, "Límite de seguridad: máximo 3 mensajes cada 2 min al mismo número. Espera ~9s."), /máximo 3 mensajes cada 2 min/);
  assert.match(razonDeEspera("falla", REGLAS_DE_LIMITE), /lento/);
});

test("cuando ya no se reintenta, el motivo es el real y no «pasaron 24 horas»", () => {
  assert.match(textoDeError(AVISO_44767), /Cupo de las últimas 24 h: quedan 1\.834 de 2\.000 mensajes/);
  assert.doesNotMatch(textoDeError(AVISO_44767), /Pasaron más de 24 horas/);
  assert.equal(textoDeError("El pedido no tiene un teléfono válido."), "El pedido no tiene un teléfono válido.");
  assert.match(motivoCortoDeFallo(AVISO_44767), /no ha respondido los últimos 2/);
  assert.equal(motivoCortoDeFallo("No se pudo   comunicar"), "No se pudo comunicar");
});
