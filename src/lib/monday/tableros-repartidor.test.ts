import assert from "node:assert/strict";
import { test } from "node:test";
import { porLeer, tablerosDelRepartidor, type TableroRegistrado } from "./tableros-repartidor";

const t = (tablero_id: string, nombre: string, prueba = false, ultima_lectura: string | null = null): TableroRegistrado => ({ tablero_id, nombre, prueba, ultima_lectura });
const TABLEROS = [t("1", "Ana Pérez"), t("2", "Ana Zona 5"), t("3", "Luis  Mora"), t("9", "Usuario de prueba", true)];
const ids = (l: TableroRegistrado[]) => l.map((x) => x.tablero_id);

test("un delivery lee su tablero por nombre y los que ya le dieron filas, y ninguno ajeno", () => {
  assert.deepEqual(ids(tablerosDelRepartidor(TABLEROS, ["LUIS MORA"], new Set())), ["3"]);
  assert.deepEqual(ids(tablerosDelRepartidor(TABLEROS, ["ANA PEREZ", "ANA ZONA 5"], new Set())), ["1", "2"]);
  assert.deepEqual(ids(tablerosDelRepartidor(TABLEROS, ["ANITA"], new Set(["1"]))), ["1"]);
  assert.deepEqual(ids(tablerosDelRepartidor(TABLEROS, [""], new Set())), []);
});

test("el tablero de prueba es solo de la cuenta de prueba", () => {
  assert.deepEqual(ids(tablerosDelRepartidor(TABLEROS, ["USUARIO DE PRUEBA"], new Set(["1", "9"]))), ["9"]);
  assert.deepEqual(ids(tablerosDelRepartidor(TABLEROS, ["LUIS MORA"], new Set(["9"]))), ["3"]);
});

test("un tablero leído hace menos de un minuto no se vuelve a leer", () => {
  const ahora = Date.parse("2026-12-30T17:10:00Z");
  const lista = [t("1", "a", false, "2026-12-30T17:09:30Z"), t("2", "b", false, "2026-12-30T17:08:59Z"), t("3", "c")];
  assert.deepEqual(ids(porLeer(lista, ahora)), ["2", "3"]);
});
