import { test } from "node:test";
import assert from "node:assert/strict";
import { gestionaCuentasRepartidor, MODULO_CUENTAS_REPARTIDOR } from "./permiso-cuentas";

test("un administrador siempre maneja las cuentas", () => {
  assert.equal(gestionaCuentasRepartidor({ modulos: [], modulosSoloLectura: [] }, true), true);
});

test("con el módulo en edición sí; en solo lectura o sin él, no", () => {
  assert.equal(gestionaCuentasRepartidor({ modulos: [MODULO_CUENTAS_REPARTIDOR], modulosSoloLectura: [] }, false), true);
  assert.equal(gestionaCuentasRepartidor({ modulos: [MODULO_CUENTAS_REPARTIDOR], modulosSoloLectura: [MODULO_CUENTAS_REPARTIDOR] }, false), false);
  assert.equal(gestionaCuentasRepartidor({ modulos: ["despacho-ciudad", "despacho-ciudad-control"], modulosSoloLectura: [] }, false), false);
});
