import assert from "node:assert/strict";
import { test } from "node:test";
import { DIAS_PREDETERMINADOS, estadoDeFuentes, FUENTES_BANCO, leerAjustesAvisos, lecturasConFalla, textoDelAviso, tocaAvisar } from "./avisos-bancos";

const P = "00000000-0000-4000-8000-000000000001";
const alDia = Object.fromEntries(FUENTES_BANCO.map((f) => [f, "2026-12-29"]));

test("los ajustes dañados o vacíos caen a los de siempre", () => {
  assert.deepEqual(leerAjustesAvisos(null), { personas: [], dias: DIAS_PREDETERMINADOS });
  const a = leerAjustesAvisos({ personas: [P, P, "x", 3], dias: { general: 5, bac: 0, yappy: "2", otra: 9 } });
  assert.deepEqual([a.personas, a.dias.general, a.dias.bac, a.dias.yappy], [[P], 5, 3, 3]);
});

test("falta un archivo cuando pasa de sus días o nunca se cargó", () => {
  const a = leerAjustesAvisos(null);
  assert.ok(estadoDeFuentes(alDia, a, "2026-12-30").every((f) => !f.falta));
  // Del viernes al lunes van tres días: no avisa. Al martes, sí.
  assert.equal(estadoDeFuentes({ ...alDia, general: "2026-12-25" }, a, "2026-12-28")[0].falta, false);
  assert.equal(estadoDeFuentes({ ...alDia, general: "2026-12-25" }, a, "2026-12-29")[0].falta, true);
  const y = estadoDeFuentes({ ...alDia, yappy: null }, a, "2026-12-30").find((f) => f.fuente === "yappy")!;
  assert.deepEqual([y.falta, y.dias], [true, null]);
});

test("una lectura falla si terminó mal, se cortó o dejó de correr", () => {
  const ahora = Date.parse("2026-12-30T15:00:00Z");
  const c = (tarea: string, inicio: string, fin: string | null, ok: boolean | null) => ({ tarea, inicio, fin, ok });
  assert.deepEqual(lecturasConFalla([c("monday", "2026-12-30T14:45:00Z", "2026-12-30T14:46:00Z", true), c("conciliacion", "2026-12-30T10:10:00Z", "2026-12-30T10:11:00Z", true)], ahora), []);
  // La que está corriendo ahora no es una falla.
  assert.deepEqual(lecturasConFalla([c("monday", "2026-12-30T14:55:00Z", null, null)], ahora), []);
  assert.equal(lecturasConFalla([c("monday", "2026-12-30T14:15:00Z", null, null), c("conciliacion", "2026-12-28T10:10:00Z", "2026-12-28T10:11:00Z", true), c("shopify-ventas", "2026-12-30T14:00:00Z", "2026-12-30T14:01:00Z", false)], ahora).length, 3);
});

test("el aviso junta todo en uno y no sale si no falta nada", () => {
  const a = leerAjustesAvisos(null);
  assert.equal(textoDelAviso(estadoDeFuentes(alDia, a, "2026-12-30"), []), null);
  const t = textoDelAviso(estadoDeFuentes({ ...alDia, bac: "2026-12-20" }, a, "2026-12-30"), ["Monday: falló"])!;
  assert.deepEqual([t.titulo, t.texto], ["Bancos: falta un archivo", "BAC Oceans: último dato del 20/12 · Monday: falló."]);
});

test("se avisa una vez al día, desde las 9 a. m. de Panamá", () => {
  assert.equal(tocaAvisar(null, "2026-12-30", Date.parse("2026-12-30T13:59:00Z")), false);
  assert.equal(tocaAvisar("2026-12-29", "2026-12-30", Date.parse("2026-12-30T14:00:00Z")), true);
  assert.equal(tocaAvisar("2026-12-30", "2026-12-30", Date.parse("2026-12-30T20:00:00Z")), false);
});
