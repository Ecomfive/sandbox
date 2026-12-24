import assert from "node:assert/strict";
import { test } from "node:test";
import { diasDesde, leerSeguimiento } from "./seguimiento-guias";

const crudo = {
  resumen: { terminadas: 100, en_camino: 7, no_cuentan: 20, alertas: { sin_pago: 2, sin_guia: 1 } },
  filas: [
    { ref: "1", guia: "G1", estado: "ENTREGADO", fecha: "2026-09-02", bodega_id: 280, monto: 30, alerta: "sin_pago", pagado: 0, n_pagos: 0, fecha_pago: null, correcciones: 0, entradas: 0, salidas: 0, llego_despacho: null, movs: [] },
    { ref: "2", guia: null, estado: "ENTREGADO", fecha: "2026-09-03", bodega_id: 81, monto: 25, alerta: "sin_guia", pagado: "10.5", n_pagos: 2, fecha_pago: "2026-09-20", correcciones: 0, entradas: 10.5, salidas: 2, llego_despacho: null, movs: [{ id: 5, fecha: "2026-09-10", tipo: "ENTRADA", monto: 4.5, descripcion: "ENTRADA POR GANANCIA" }] },
    { ref: "3", estado: "ENTREGADO", alerta: "alerta_inventada" },
  ],
  huerfanos: [{ dropi_id: 9, fecha: "2026-09-12", tipo: "SALIDA", monto: 3, descripcion: "COBRO", ref: null, guia: null }],
  huerfanos_total: 41,
  siniestros: [{ ref: "7", guia: "G7", estado: "SINIESTRO", fecha: "2026-08-01", monto: 40, pagado: 0, reclamo: "enviado", cierre_mes: "2026-09-01", observacion: null }, { ref: "8", estado: "SINIESTRO", fecha: "2026-08-02", reclamo: "otro" }],
};

test("seguimiento-guias: lee las guías con alerta, su neto y sus movimientos", () => {
  const s = leerSeguimiento(crudo);
  assert.equal(s.terminadasLimpias, 100);
  assert.equal(s.porAlerta.sin_pago, 2);
  assert.equal(s.porAlerta.cobro_sin_pago, 0);
  assert.equal(s.guias.length, 2);
  assert.equal(s.guias[1].pagado, 10.5);
  assert.equal(s.guias[1].neto, 8.5);
  assert.equal(s.guias[1].movimientos[0].id, "5");
  assert.equal(s.guias[0].bodega, 280);
});

test("seguimiento-guias: las devoluciones según la etiqueta de la bodega; sin la migración 1212, null", () => {
  assert.equal(leerSeguimiento(crudo).devoluciones, null);
  const con = { ...crudo, resumen: { ...crudo.resumen, alertas: { devolucion_por_confirmar: 3 }, devoluciones: { confirmadas: 2639, por_confirmar: 3, sin_leer: 0, en_camino: 4, a_dropi: 29 } } };
  assert.deepEqual(leerSeguimiento(con).devoluciones, { confirmadas: 2639, porConfirmar: 3, sinLeer: 0, enCamino: 4, aDropi: 29 });
  assert.equal(leerSeguimiento(con).porAlerta.devolucion_por_confirmar, 3);
});

test("seguimiento-guias: una alerta desconocida se deja fuera y no rompe", () => {
  assert.equal(leerSeguimiento(crudo).guias.some((g) => g.referencia === "3"), false);
  assert.deepEqual(leerSeguimiento(null).guias, []);
  assert.equal(leerSeguimiento(undefined).porAlerta.sin_pago, 0);
});

test("seguimiento-guias: movimientos sin orden y siniestros con su reclamo", () => {
  const s = leerSeguimiento(crudo);
  assert.equal(s.sinOrden.length, 1);
  assert.equal(s.sinOrdenTotal, 41);
  assert.equal(s.siniestros[0].reclamo, "enviado");
  assert.equal(s.siniestros[0].cierreMes, "2026-09-01");
  assert.equal(s.siniestros[1].reclamo, null);
});

test("seguimiento-guias: los días sin cerrar", () => {
  assert.equal(diasDesde("2026-09-02", "2026-09-12"), 10);
  assert.equal(diasDesde("2026-12-30", "2026-12-19"), 0);
});
