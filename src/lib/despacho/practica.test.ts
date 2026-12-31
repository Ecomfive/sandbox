import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_REAL_DESDE, enPractica, esCuentaPrueba, sinPrueba, TEXTO_PRACTICA } from "./practica";

test("hasta el 3 de enero los deliverys están en práctica; el lunes 4 se guarda", () => {
  assert.equal(APP_REAL_DESDE, "2027-01-04");
  assert.equal(enPractica({ courier: "JULY CALLE" }, "2026-12-31"), true);
  assert.equal(enPractica({ courier: "JULY CALLE" }, "2027-01-03"), true);
  assert.equal(enPractica({ courier: "JULY CALLE" }, "2027-01-04"), false);
  assert.match(TEXTO_PRACTICA, /lunes 04\/01/);
});

test("el usuario de prueba no está en práctica: sus pedidos son inventados", () => {
  assert.equal(esCuentaPrueba({ courier: "Usuario de prueba" }), true);
  assert.equal(enPractica({ courier: "USUARIO DE PRUEBA" }, "2026-12-31"), false);
});

test("lo del usuario de prueba no cuenta como dinero ni como paquete de verdad", () => {
  const filas = [{ courier: "USUARIO DE PRUEBA", id: 1 }, { courier: "Usuario  de prueba ", id: 2 }, { courier: "JULY CALLE", id: 3 }, { courier: null, id: 4 }];
  assert.deepEqual(sinPrueba(filas).map((f) => f.id), [3, 4]);
});
