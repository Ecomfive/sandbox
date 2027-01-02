import assert from "node:assert/strict";
import test from "node:test";
import { compararDevoluciones, compararPorLlegada, esOrdenDevoluciones, ORDEN_INICIAL, ORDENES_DEVOLUCION, type ConLlegada } from "./orden-llegada";

const f = (itemId: string, llegadaEn: string | null, numero = "1", posicion = 0): ConLlegada => ({ itemId, llegadaEn, numero, posicion });
const ordenar = (filas: ConLlegada[], sentido: "asc" | "desc") => [...filas].sort((a, b) => compararPorLlegada(a, b, sentido)).map((x) => x.itemId);

test("ascendente deja arriba lo que llegó antes y lo nuevo se suma al final, aunque el número de pedido sea menor", () => {
  const filas = [f("30", "2027-01-02T15:00:00Z", "2731"), f("10", "2027-01-01T12:00:00Z", "3633"), f("20", "2027-01-01T18:00:00Z", "2903")];
  assert.deepEqual(ordenar(filas, "asc"), ["10", "20", "30"]);
});

test("descendente pone primero lo que llegó último", () => {
  const filas = [f("10", "2027-01-01T12:00:00Z"), f("30", "2027-01-02T15:00:00Z"), f("20", "2027-01-01T18:00:00Z")];
  assert.deepEqual(ordenar(filas, "desc"), ["30", "20", "10"]);
});

test("si empatan en la llegada (las de antes de la migración) manda el id de Monday, también con ids de 17 cifras", () => {
  const mismo = "2027-01-02T10:00:00Z";
  const filas = [f("18429046458123456", mismo), f("9999999", mismo), f("18429046458123455", mismo), f("100000000", mismo)];
  assert.deepEqual(ordenar(filas, "asc"), ["9999999", "100000000", "18429046458123455", "18429046458123456"]);
  assert.deepEqual(ordenar(filas, "desc"), ["18429046458123456", "18429046458123455", "100000000", "9999999"]);
});

test("una fila sin fecha de llegada va con las más antiguas", () => {
  const filas = [f("2", "2027-01-02T10:00:00Z"), f("1", null)];
  assert.deepEqual(ordenar(filas, "asc"), ["1", "2"]);
  assert.deepEqual(ordenar(filas, "desc"), ["2", "1"]);
});

test("un orden puesto a mano (posición) manda sobre la llegada", () => {
  const filas = [f("1", "2027-01-01T00:00:00Z", "1", 2), f("2", "2027-01-02T00:00:00Z", "2", 1)];
  assert.deepEqual(ordenar(filas, "asc"), ["2", "1"]);
});

test("el número de pedido desempata en orden natural", () => {
  const mismo = "2027-01-02T10:00:00Z";
  const filas = [f("5", mismo, "3380"), f("5", mismo, "999")];
  assert.deepEqual(filas.sort((a, b) => compararPorLlegada(a, b, "asc")).map((x) => x.numero), ["999", "3380"]);
});

test("por número de pedido va en orden natural, en los dos sentidos, y se puede volver a la llegada", () => {
  const filas = [f("1", "2027-01-02T10:00:00Z", "3380"), f("2", "2027-01-01T10:00:00Z", "999"), f("3", "2027-01-03T10:00:00Z", "2731")];
  const ids = (orden: Parameters<typeof compararDevoluciones>[2]) => [...filas].sort((a, b) => compararDevoluciones(a, b, orden)).map((x) => x.itemId);
  assert.deepEqual(ids("numero-asc"), ["2", "3", "1"]);
  assert.deepEqual(ids("numero-desc"), ["1", "3", "2"]);
  assert.deepEqual(ids("llegada-asc"), ["2", "1", "3"]);
  assert.deepEqual(ids("llegada-desc"), ["3", "1", "2"]);
});

test("los cuatro órdenes son válidos, el inicial es la llegada ascendente y lo raro se rechaza", () => {
  assert.equal(ORDENES_DEVOLUCION.length, 4);
  for (const o of ORDENES_DEVOLUCION) assert.ok(esOrdenDevoluciones(o.id));
  assert.equal(ORDEN_INICIAL, "llegada-asc");
  assert.equal(esOrdenDevoluciones("otro"), false);
  assert.equal(esOrdenDevoluciones(null), false);
});
