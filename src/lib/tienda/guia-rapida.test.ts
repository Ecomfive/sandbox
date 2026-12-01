import assert from "node:assert/strict";
import test from "node:test";
import { diasParaGuia, entregaAbierta, guiasASaltar, lecturaVieja, MAX_SALTAR } from "./guia-rapida";

test("los días del informe: desde la emisión con margen, entre 3 y 120", () => {
  const hoy = new Date("2026-12-01T18:00:00Z");
  assert.equal(diasParaGuia("2026-11-30", hoy), 4);
  assert.equal(diasParaGuia("2026-12-01", hoy), 3);
  assert.equal(diasParaGuia("2026-06-01", hoy), 120);
  assert.equal(diasParaGuia(null, hoy), 120);
  assert.equal(diasParaGuia("no", hoy), 120);
});

test("las guías a saltar: todas con su estado menos la que se quiere leer", () => {
  const r = guiasASaltar(
    [
      { guia: "7224167503", estado: "Ingreso a Confirmacion CPL LAS TABLAS" },
      { guia: "7224167504", estado: "Entrega App" },
      { guia: "7224167505", estado: null },
      { guia: "x", estado: "Entrega App" },
    ],
    "7224167503",
  );
  assert.deepEqual(r, { "7224167504": "Entrega App" });
});

test("las guías a saltar nunca pasan del tope que acepta la extensión", () => {
  const muchas = Array.from({ length: MAX_SALTAR + 50 }, (_, i) => ({ guia: String(1000000 + i), estado: "En ruta" }));
  assert.equal(Object.keys(guiasASaltar(muchas, "0")).length, MAX_SALTAR);
});

test("lectura vieja: sin fecha o de hace más de 15 minutos", () => {
  const ahora = Date.parse("2026-12-01T18:00:00Z");
  assert.equal(lecturaVieja(null, ahora), true);
  assert.equal(lecturaVieja("2026-12-01T17:50:00Z", ahora), false);
  assert.equal(lecturaVieja("2026-12-01T17:40:00Z", ahora), true);
});

test("solo un pedido abierto vale la pena volver a leer", () => {
  assert.equal(entregaAbierta("en_ruta"), true);
  assert.equal(entregaAbierta("novedad"), true);
  assert.equal(entregaAbierta(null), true);
  assert.equal(entregaAbierta("entregado"), false);
  assert.equal(entregaAbierta("devuelto"), false);
});
