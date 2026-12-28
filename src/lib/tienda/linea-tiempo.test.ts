import assert from "node:assert/strict";
import { test } from "node:test";
import { pasosDelPedido, type DatosLineaTiempo } from "./linea-tiempo";

const base = (o: Partial<DatosLineaTiempo> = {}): DatosLineaTiempo => ({
  fecha: "2026-10-15",
  fase: "por_confirmar",
  estado_entrega: "pendiente",
  etiquetas: "CIUDAD",
  fecha_envio: null,
  fecha_devolucion: null,
  motivo_cancelacion: null,
  transportista: null,
  estado_pago: "PENDING",
  ...o,
});
const tonos = (o: DatosLineaTiempo, e: Parameters<typeof pasosDelPedido>[1] = null) => pasosDelPedido(o, e).map((p) => `${p.etiqueta}:${p.tono}`);

test("un pedido nuevo: solo entró", () => {
  assert.deepEqual(tonos(base()), ["Entró:hecho", "Confirmado:pendiente", "Despachado:pendiente", "Entregado:pendiente", "Pagado:pendiente"]);
});

test("la etiqueta «Confirmada» de Shopify cuenta como confirmado, sin fecha", () => {
  const p = pasosDelPedido(base({ etiquetas: "CIUDAD, Confirmada" }));
  assert.equal(p[1].tono, "hecho");
  assert.equal(p[1].nota, "sin fecha");
});

test("entregado según Monday: la fecha del reparto y el repartidor; el cobro no se supone", () => {
  const p = pasosDelPedido(base({ fase: "entregada", estado_entrega: "entregada", entregada_en: "2026-10-16T17:00:00.000Z", cod_esperado: 32.9 }), { fuente: "monday", grupo: "entregado", fecha: "2026-10-16", repartidor: "Aníbal Pérez", causa: null });
  assert.equal(p[3].etiqueta, "Entregado");
  assert.equal(p[3].fecha, "2026-10-16T17:00:00.000Z");
  assert.equal(p[3].nota, "Monday · Aníbal Pérez");
  assert.equal(p[4].tono, "pendiente");
});

test("devuelto: «Volvió» en rojo con el motivo; cancelado con el suyo", () => {
  const v = pasosDelPedido(base({ fase: "devuelta", estado_entrega: "devuelta", fecha_devolucion: "2026-09-30", motivo_cancelacion: "Servientrega: DEVUELTA (Dirección errada)" }));
  assert.deepEqual([v[3].etiqueta, v[3].tono, v[3].fecha], ["Volvió", "malo", "2026-09-30"]);
  assert.match(String(v[3].nota), /Dirección errada/);
  const c = pasosDelPedido(base({ fase: "cancelada", estado_entrega: "cancelada", motivo_cancelacion: "Cliente no responde" }));
  assert.deepEqual([c[1].tono, c[3].etiqueta, c[3].tono], ["malo", "Cancelado", "malo"]);
});

test("pagado: solo con el pago confirmado; lo cobrado, la prueba de la entrega o el reporte de la asesora son un pago previo", () => {
  const pago = (o: Partial<DatosLineaTiempo>, previo = false) => {
    const p = pasosDelPedido(base(o), null, previo)[4];
    return [p.tono, p.nota];
  };
  assert.deepEqual(pago({ estado_pago: "PAID" }), ["hecho", "en Shopify"]);
  assert.deepEqual(pago({ estado_pago: "PAID", etiquetas: "CIUDAD, acreditado" }), ["hecho", "en Shopify"]);
  assert.deepEqual(pago({ estado_pago: "PAID", espera_pago: true }), ["previo", "adelantado · por acreditar"]);
  const entregado = { fase: "entregada", estado_entrega: "entregada", entregada_en: "2026-10-20T17:00:00.000Z", cod_esperado: 30 };
  assert.deepEqual(pago({ ...entregado, cod_cobrado: 30 }), ["previo", "previo · por confirmar"]);
  assert.deepEqual(pago(entregado, true), ["previo", "previo · por confirmar"]);
  assert.deepEqual(pago({ ...entregado, etiquetas: "CIUDAD, no acreditado", estado_pago: "PAID" }), ["previo", "previo · por confirmar"]);
  assert.deepEqual(pago(entregado), ["pendiente", null]);
  assert.deepEqual(pago({ fase: "devuelta", estado_entrega: "devuelta" }, true), ["pendiente", null]);
});

test("despachado con Servientrega en camino lo dice en Entregado", () => {
  const p = pasosDelPedido(base({ fase: "despachada", estado_entrega: "en_transito", fecha_envio: "2026-11-01", transportista: "Servientrega" }), { fuente: "siscore", grupo: "en_ruta", fecha: "2026-11-02", repartidor: "Servientrega", causa: null });
  assert.equal(p[2].tono, "hecho");
  assert.equal(p[3].nota, "Servientrega: en camino");
});

test("sin fase (orden vieja del Excel), se deduce del estado de entrega", () => {
  assert.equal(pasosDelPedido(base({ fase: null, estado_entrega: "entregada" }))[3].tono, "hecho");
});
