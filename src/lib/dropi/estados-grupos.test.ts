import assert from "node:assert/strict";
import { test } from "node:test";
import { agruparEstados, esDevolucion, grupoDeEstado, llegadaDeDevolucion } from "./estados-grupos";

test("estados-grupos: cada estado cae en su grupo", () => {
  assert.equal(grupoDeEstado("ENTREGADO"), "terminados");
  assert.equal(grupoDeEstado("DEVOLUCION"), "terminados");
  assert.equal(grupoDeEstado("DEVOLUCION EN BODEGA"), "terminados");
  assert.equal(grupoDeEstado("SINIESTRO"), "decides");
  assert.equal(grupoDeEstado("CANCELADO"), "no_cuentan");
  assert.equal(grupoDeEstado("RECHAZADO"), "no_cuentan");
  assert.equal(grupoDeEstado("EN TRANSITO"), "en_camino");
  assert.equal(grupoDeEstado("DEVOLUCION EN RUTA"), "en_camino");
  assert.equal(grupoDeEstado("  novedad  "), "en_camino");
});

test("estados-grupos: un estado desconocido va a Por revisar y no se pierde", () => {
  assert.equal(grupoDeEstado("ESTADO NUEVO DE DROPI"), "revisar");
});

test("estados-grupos: agrupa en orden, sin grupos vacíos y de mayor a menor", () => {
  const r = agruparEstados([
    { estado: "CANCELADO", cantidad: 5 },
    { estado: "DEVOLUCION", cantidad: 7 },
    { estado: "ENTREGADO", cantidad: 20 },
  ]);
  assert.deepEqual(r.map((g) => g.grupo.id), ["terminados", "no_cuentan"]);
  assert.deepEqual(r[0].estados.map((e) => e.estado), ["ENTREGADO", "DEVOLUCION"]);
  assert.equal(r[0].cantidad, 27);
});

test("estados-grupos: reconoce los pasos de una devolución", () => {
  assert.equal(esDevolucion("EN PROCESO DE DEVOLUCION"), true);
  assert.equal(esDevolucion("ENTREGADO"), false);
});

test("estados-grupos: la llegada de una devolución la dice la etiqueta «Dev Confirmada por Bodega», no el estado", () => {
  assert.equal(llegadaDeDevolucion("DEVOLUCION", 81, true), "llego");
  assert.equal(llegadaDeDevolucion("DEVOLUCION", 81, false), "por_confirmar");
  assert.equal(llegadaDeDevolucion("DEVOLUCION", 81, null), "sin_leer");
  for (const e of ["EN PROCESO DE DEVOLUCION", "DEVOLUCION EN RUTA", "DEVOLUCION EN BODEGA", "TRANSITO A DEVOLUCION PROVEEDOR"]) for (const c of [false, null, undefined]) assert.equal(llegadaDeDevolucion(e, 81, c), "en_camino");
  // Despacho la escaneó antes de que la transportadora cambiara el estado.
  assert.equal(llegadaDeDevolucion("DEVOLUCION EN RUTA", 81, true), "llego");
  assert.equal(llegadaDeDevolucion("DEVOLUCION", 280, false), "a_dropi");
  assert.equal(llegadaDeDevolucion("ENTREGADO", 81, false), null);
});

test("estados-grupos: en un país donde no se lee la etiqueta manda el estado", () => {
  assert.equal(llegadaDeDevolucion("DEVOLUCION", 5, undefined), "llego");
});
