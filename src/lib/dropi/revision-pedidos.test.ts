import assert from "node:assert/strict";
import test from "node:test";
import { alertaPorReferencia, itemsDeRevision, referenciasDeAlerta } from "./revision-pedidos";

test("revision-pedidos: salen todas las alertas, también las que tienen 0, y al final «Producto sin costo»", () => {
  const r = itemsDeRevision({ sin_pago: 4, pagada_y_cobrada: 30 }, 12, "/pedidos-dropi/costos?mes=2026-09-01");
  assert.deepEqual(r.map((x) => x.id), ["pagada_sin_entregar", "sin_pago", "pago_distinto", "pagada_y_cobrada", "cobro_sin_pago", "sin_guia", "devolucion_por_confirmar", "devolucion_sin_llegada", "sin_costo"]);
  assert.equal(r.find((x) => x.id === "sin_pago")?.cantidad, 4);
  assert.equal(r.find((x) => x.id === "pagada_sin_entregar")?.cantidad, 0);
  assert.equal(r.at(-1)?.cantidad, 12);
  assert.equal(r.at(-1)?.hrefPropio, "/pedidos-dropi/costos?mes=2026-09-01");
});

test("revision-pedidos: sin costos calculables (otro país o sin permiso) no sale «Producto sin costo»", () => {
  assert.equal(itemsDeRevision({}, null, "/x").some((x) => x.id === "sin_costo"), false);
});

test("revision-pedidos: la alerta de cada orden y las órdenes de una alerta filtradas por estado", () => {
  const guias = [
    { referencia: "1", alerta: "sin_pago" as const, estado: "ENTREGADO" },
    { referencia: "2", alerta: "sin_pago" as const, estado: "DEVOLUCION" },
    { referencia: "3", alerta: "sin_guia" as const, estado: "ENTREGADO" },
  ];
  assert.equal(alertaPorReferencia(guias).get("3"), "sin_guia");
  assert.deepEqual(referenciasDeAlerta(guias, "sin_pago", []), ["1", "2"]);
  assert.deepEqual(referenciasDeAlerta(guias, "sin_pago", ["DEVOLUCION"]), ["2"]);
});
