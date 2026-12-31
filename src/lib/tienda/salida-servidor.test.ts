import assert from "node:assert/strict";
import test from "node:test";
import { decidirReintentoDelServidor, ESPERAS_DEL_SERVIDOR_S, HORAS_MAXIMAS_DE_REINTENTO, salidasDe, textoDeSalidaPendiente, type SalidaPendienteVista } from "./salida-servidor";

const H = 3_600_000;
const ahora = Date.UTC(2026, 11, 31, 15, 0, 0);

test("una falla pasajera se reintenta cada vez más tarde", () => {
  const e = "iComfly no respondió a tiempo: el mensaje no salió.";
  assert.deepEqual(decidirReintentoDelServidor(e, false, 0, ahora - 60_000, ahora), { accion: "reintentar", enSegundos: ESPERAS_DEL_SERVIDOR_S[0] });
  assert.deepEqual(decidirReintentoDelServidor(e, false, 3, ahora - H, ahora), { accion: "reintentar", enSegundos: ESPERAS_DEL_SERVIDOR_S[3] });
  assert.deepEqual(decidirReintentoDelServidor(e, false, 9, ahora - 5 * H, ahora), { accion: "reintentar", enSegundos: 7_200 });
});

test("una ventana cerrada no se reintenta: hace falta una plantilla", () => {
  const r = decidirReintentoDelServidor("pasaron más de 24 horas", true, 0, ahora - 60_000, ahora);
  assert.equal(r.accion, "fallar");
});

test("después de 24 horas deja de intentar y lo pasa a una persona", () => {
  const r = decidirReintentoDelServidor("No se pudo comunicar con el servidor.", false, 8, ahora - (HORAS_MAXIMAS_DE_REINTENTO + 1) * H, ahora);
  assert.equal(r.accion, "fallar");
});

test("el límite de seguridad de iComfly espera lo que dice", () => {
  const r = decidirReintentoDelServidor("Límite de seguridad del conector: 1 mensaje cada 2 min al mismo número. Espera ~38s.", false, 0, ahora - 60_000, ahora);
  assert.deepEqual(r, { accion: "reintentar", enSegundos: 43 });
});

test("un error que no se conoce se intenta pocas veces", () => {
  assert.equal(decidirReintentoDelServidor("Teléfono no válido", false, 0, ahora, ahora).accion, "reintentar");
  assert.equal(decidirReintentoDelServidor("Teléfono no válido", false, 2, ahora, ahora).accion, "fallar");
});

const salida = (p: Partial<SalidaPendienteVista>): SalidaPendienteVista => ({
  id: "1", clave: "c1", tiendaId: "t1", pedidoId: null, conversacion: null, estado: "pendiente", intentos: 0, error: null, creadoEn: "", proximoIntento: "", texto: "hola", cliente: null, por: null, ...p,
});

test("las salidas de un chat se buscan por pedido o por conversación", () => {
  const lista = [salida({ id: "a", pedidoId: "p1" }), salida({ id: "b", tiendaId: "t2", conversacion: 7 }), salida({ id: "c", pedidoId: "p2" })];
  assert.deepEqual(salidasDe(lista, { pedido: "p1" }).map((s) => s.id), ["a"]);
  assert.deepEqual(salidasDe(lista, { tienda: "t2", conversacion: 7 }).map((s) => s.id), ["b"]);
  assert.deepEqual(salidasDe(lista, { tienda: "t1", conversacion: 7 }), []);
});

test("el texto de la señal dice si se reintenta solo o hay que verlo", () => {
  assert.match(textoDeSalidaPendiente({ estado: "pendiente" }), /se reintenta solo/);
  assert.match(textoDeSalidaPendiente({ estado: "fallido" }, 2), /2 mensajes no se pudieron enviar/);
});
