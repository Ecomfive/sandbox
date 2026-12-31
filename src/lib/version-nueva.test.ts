import assert from "node:assert/strict";
import { test } from "node:test";
import { AUSENCIA_MS, QUIETO_MS, hayVersionNueva, recargarSola, versionDelServidor, type Situacion } from "./version-nueva";

const LIBRE: Situacion = {
  cargada: "a",
  publicada: "b",
  yaRecargada: null,
  momento: "cambio-de-pantalla",
  ausenciaMs: 0,
  guardando: false,
  desdeUltimoGuardadoMs: Number.POSITIVE_INFINITY,
  toco: false,
  quedaEscrito: false,
  ventanaAbierta: false,
  pideConfirmar: false,
};

test("solo hay versión nueva cuando se conocen las dos y son distintas", () => {
  assert.equal(hayVersionNueva("a", "b"), true);
  assert.equal(hayVersionNueva("a", "a"), false);
  assert.equal(hayVersionNueva(null, "b"), false);
  assert.equal(hayVersionNueva("a", null), false);
  assert.equal(versionDelServidor({}), null);
  assert.equal(versionDelServidor({ VERCEL_DEPLOYMENT_ID: "dpl_1" }), "dpl_1");
});

test("se recarga sola al cambiar de pantalla o al volver después de un rato", () => {
  assert.equal(recargarSola(LIBRE), true);
  assert.equal(recargarSola({ ...LIBRE, momento: "volver", ausenciaMs: AUSENCIA_MS }), true);
  assert.equal(recargarSola({ ...LIBRE, momento: "volver", ausenciaMs: AUSENCIA_MS - 1 }), false);
  assert.equal(recargarSola({ ...LIBRE, publicada: "a" }), false);
});

test("nunca se recarga sola si se perdería algo", () => {
  const casos: Partial<Situacion>[] = [{ guardando: true }, { desdeUltimoGuardadoMs: QUIETO_MS - 1 }, { toco: true }, { quedaEscrito: true }, { ventanaAbierta: true }, { pideConfirmar: true }];
  for (const caso of casos) {
    assert.equal(recargarSola({ ...LIBRE, ...caso }), false, JSON.stringify(caso));
    assert.equal(recargarSola({ ...LIBRE, momento: "volver", ausenciaMs: AUSENCIA_MS * 5, ...caso }), false, JSON.stringify(caso));
  }
});

test("una sola recarga por versión: no puede quedar dando vueltas", () => {
  assert.equal(recargarSola({ ...LIBRE, yaRecargada: "b" }), false);
  assert.equal(recargarSola({ ...LIBRE, yaRecargada: "a" }), true);
});
