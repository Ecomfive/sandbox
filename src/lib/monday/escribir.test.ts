import assert from "node:assert/strict";
import test from "node:test";
import { construirValoresMonday, esItemMonday } from "./escribir";

test("esItemMonday distingue ítems numéricos de Monday de filas locales S...", () => {
  assert.equal(esItemMonday("13318212800"), true);
  assert.equal(esItemMonday("S1234567890abcdef1234567890abcdef"), false);
  assert.equal(esItemMonday(null), false);
});

test("construirValoresMonday arma status, textos, números y nombre según el mapeo", () => {
  const mapeo = {
    pedido: "name",
    estado: "estado_15",
    estado_asesores: "color_mm6rb7z0",
    observaciones_asesores: "text_mm6revg6",
    monto_cobrado: "n_meros",
  };
  assert.deepEqual(construirValoresMonday(mapeo, "estado_asesores", "RECHAZADO"), {
    color_mm6rb7z0: { label: "RECHAZADO" },
  });
  assert.deepEqual(construirValoresMonday(mapeo, "estado_asesores", null), {
    color_mm6rb7z0: {},
  });
  assert.deepEqual(construirValoresMonday(mapeo, "obs_asesores", "3er msj"), {
    text_mm6revg6: "3er msj",
  });
  assert.deepEqual(construirValoresMonday(mapeo, "cobrado", 35.5), {
    n_meros: "35.5",
  });
  assert.deepEqual(construirValoresMonday(mapeo, "numero", "#44510"), {
    name: "#44510",
  });
});
