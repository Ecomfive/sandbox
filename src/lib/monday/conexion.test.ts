import assert from "node:assert/strict";
import test from "node:test";
import { conProblema, estadoDeTablero, filasDeConexion, idsVisibles, leerUsuarioMonday, tableroEntregado, type TableroParaEstado } from "./conexion";

const tablero = (extra: Partial<TableroParaEstado> = {}): TableroParaEstado => ({
  id: "18420058593",
  nombre: "Jonathan Jimenez",
  clase: "despachos",
  activo: true,
  items: 105,
  ultimaLectura: "2026-12-28T14:51:00Z",
  ultimoError: null,
  ...extra,
});

test("leerUsuarioMonday: nombre y correo del dueño de la clave", () => {
  assert.deepEqual(leerUsuarioMonday({ data: { me: { name: "Hernán Betancourt", email: "h@ejemplo.com" } } }), { nombre: "Hernán Betancourt", correo: "h@ejemplo.com" });
});

test("leerUsuarioMonday: sin nombre usa el correo, y sin nada no inventa", () => {
  assert.deepEqual(leerUsuarioMonday({ data: { me: { name: "", email: "x@ejemplo.com" } } }), { nombre: "x@ejemplo.com", correo: null });
  assert.equal(leerUsuarioMonday({ data: { me: null } }), null);
  assert.equal(leerUsuarioMonday(null), null);
  assert.equal(leerUsuarioMonday({ errors: [{ message: "x" }] }), null);
});

test("idsVisibles y tableroEntregado: lo que Monday devolvió", () => {
  const r = { data: { boards: [{ id: "7170811997" }, { id: 18415516440 }] } };
  assert.deepEqual([...idsVisibles(r)].sort(), ["18415516440", "7170811997"]);
  assert.equal(tableroEntregado(r), true);
  // Sin acceso a un tablero privado Monday contesta bien, con la lista vacía: eso es lo que no se veía.
  assert.equal(tableroEntregado({ data: { boards: [] } }), false);
  assert.equal(tableroEntregado({}), false);
  assert.equal(tableroEntregado({ data: { boards: [{ nombre: "sin id" }] } }), false);
});

test("estadoDeTablero: sin acceso gana a todo y se dice qué hacer", () => {
  const e = estadoDeTablero(tablero({ ultimoError: "otro error" }), false);
  assert.equal(e.tono, "error");
  assert.equal(e.etiqueta, "Sin acceso");
  assert.match(e.detalle ?? "", /miembro/);
});

test("estadoDeTablero: el error guardado, aunque Monday lo entregue hoy", () => {
  const e = estadoDeTablero(tablero({ ultimoError: "El tablero no existe o el token de Monday no tiene acceso a él." }), true);
  assert.equal(e.tono, "error");
  assert.equal(e.etiqueta, "Con error");
  assert.match(e.detalle ?? "", /no tiene acceso/);
});

test("estadoDeTablero: un error larguísimo se recorta", () => {
  const e = estadoDeTablero(tablero({ ultimoError: "a".repeat(900) }), null);
  assert.ok((e.detalle ?? "").length <= 181);
  assert.ok((e.detalle ?? "").endsWith("…"));
});

test("estadoDeTablero: apagado, sin leer y bien", () => {
  assert.equal(estadoDeTablero(tablero({ activo: false, ultimoError: "x" }), false).etiqueta, "Apagado");
  assert.equal(estadoDeTablero(tablero({ ultimaLectura: null }), true).etiqueta, "Sin leer todavía");
  const ok = estadoDeTablero(tablero(), true);
  assert.deepEqual([ok.tono, ok.etiqueta, ok.detalle], ["ok", "Se lee", null]);
});

test("estadoDeTablero: si no se pudo comprobar el acceso no se acusa a nadie", () => {
  assert.equal(estadoDeTablero(tablero(), null).etiqueta, "Se lee");
});

test("filasDeConexion: el principal primero entre iguales y lo grave arriba", () => {
  const principal = { id: "111", nombre: "Consolidado", items: 5000, ultimaLectura: "2026-12-28T14:00:00Z", ultimoError: null };
  const filas = filasDeConexion(
    principal,
    [tablero({ id: "1", nombre: "July Calle" }), tablero({ id: "2", nombre: "Jonathan Jimenez" }), tablero({ id: "3", nombre: "Postventa", clase: "postventa" })],
    ["111", "1", "3"]
  );
  assert.deepEqual(filas.map((f) => f.nombre), ["Jonathan Jimenez", "Consolidado", "July Calle", "Postventa"]);
  assert.equal(filas[0].etiqueta, "Sin acceso");
  assert.equal(filas[1].tipo, "Principal");
  assert.equal(filas[3].tipo, "Cambios y reembolsos");
  assert.equal(filas[2].tipo, "Repartidor");
  assert.deepEqual(conProblema(filas).map((f) => f.nombre), ["Jonathan Jimenez"]);
});

test("filasDeConexion: sin comprobación (visibles null) y sin tablero principal", () => {
  const filas = filasDeConexion({ id: null, nombre: "", items: 0, ultimaLectura: null, ultimoError: null }, [tablero()], null);
  assert.equal(filas.length, 1);
  assert.equal(filas[0].etiqueta, "Se lee");
  assert.equal(conProblema(filas).length, 0);
});
