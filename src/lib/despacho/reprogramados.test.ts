import { test } from "node:test";
import assert from "node:assert/strict";
import { grupoReprogramado, motivoDeFila, motivoNoSale, salidasHasta, siguienteSalida, type Reprogramado, type SalidaPedido } from "./reprogramados";

const salida = (o: Partial<SalidaPedido>): SalidaPedido => ({ itemId: "x", ordenId: null, otras: [], tienda: "OFERFY", numero: "150783", fecha: "2026-12-28", courier: "JULY", estado: null, formaPago: null, salidaDe: null, ...o });
const repro = (o: Partial<Reprogramado>): Reprogramado => ({
  ...salida({ itemId: "R", ordenId: "o1", estado: "POSPUESTO" }),
  para: "2026-12-30",
  motivo: "Reprogramó",
  horario: null,
  reprogramadoPor: null,
  lleva: null,
  porCobrar: 34.99,
  comentario: null,
  recibido: "2026-12-28T22:00:00Z",
  ...o,
});

test("el grupo sale de la fecha nueva y de hoy", () => {
  assert.equal(grupoReprogramado(null, "2026-12-29"), "sin_fecha");
  assert.equal(grupoReprogramado("2026-12-28", "2026-12-29"), "atrasados");
  assert.equal(grupoReprogramado("2026-12-29", "2026-12-29"), "hoy");
  assert.equal(grupoReprogramado("2026-12-30", "2026-12-29"), "manana");
  assert.equal(grupoReprogramado("2027-01-02", "2026-12-29"), "adelante");
  assert.equal(grupoReprogramado("2027-01-01", "2026-12-31"), "manana");
});

test("el motivo guardado manda; si no, el del principio del comentario", () => {
  assert.equal(motivoDeFila("Fuera de mi ruta", "Reprogramó · x"), "Fuera de mi ruta");
  assert.equal(motivoDeFila(null, "Fuera de mi ruta · Es en Curundú"), "Fuera de mi ruta");
  assert.equal(motivoDeFila(null, "el cliente no estaba"), null);
});

test("la salida siguiente: la creada desde aquí o la del mismo pedido otro día; un cambio no cuenta", () => {
  const r = repro({});
  assert.equal(siguienteSalida(r, [salida({ itemId: "N", salidaDe: "R", fecha: "2026-12-30" })])?.itemId, "N");
  assert.equal(siguienteSalida(r, [salida({ itemId: "M", ordenId: "o1", fecha: "2026-12-30" })])?.itemId, "M");
  assert.equal(siguienteSalida(r, [salida({ itemId: "U", ordenId: "o9", otras: ["o1"], fecha: "2026-12-31" })])?.itemId, "U");
  assert.equal(siguienteSalida(r, [salida({ itemId: "C", ordenId: "o1", fecha: "2026-12-30", formaPago: "CAMBIO" })]), null);
  assert.equal(siguienteSalida(r, [salida({ itemId: "A", ordenId: "o1", fecha: "2026-12-27" })]), null);
  assert.equal(siguienteSalida(r, [salida({ itemId: "O", ordenId: "o2", fecha: "2026-12-30" })]), null);
});

test("las salidas cuentan los días del pedido hasta esa fila", () => {
  const r = repro({ fecha: "2026-12-28" });
  const filas = [salida({ itemId: "a", ordenId: "o1", fecha: "2026-12-22" }), salida({ itemId: "b", ordenId: "o1", fecha: "2026-12-22" }), salida({ itemId: "c", ordenId: "o1", fecha: "2026-12-30" })];
  assert.equal(salidasHasta(r, filas), 2);
  assert.equal(salidasHasta(r, []), 1);
});

test("no sale: ya salió, ya está ese día, falta recibirlo o es para otro día", () => {
  assert.match(motivoNoSale(repro({}), "2026-12-30", salida({ fecha: "2026-12-30" }), null) ?? "", /ya salió el 30\/12 con JULY/);
  assert.match(motivoNoSale(repro({}), "2026-12-30", null, "DEIMIBEL") ?? "", /ya está en la ruta del 30\/12 con DEIMIBEL/);
  assert.match(motivoNoSale(repro({ recibido: null }), "2026-12-30", null, null) ?? "", /Recibido en bodega/);
  assert.match(motivoNoSale(repro({}), "2026-12-29", null, null) ?? "", /es para el 30\/12/);
  assert.equal(motivoNoSale(repro({}), "2026-12-30", null, null), null);
  assert.equal(motivoNoSale(repro({ para: "2026-12-20" }), "2026-12-29", null, null), null);
  assert.equal(motivoNoSale(repro({ para: null, motivo: "Fuera de mi ruta" }), "2026-12-29", null, null), null);
});
