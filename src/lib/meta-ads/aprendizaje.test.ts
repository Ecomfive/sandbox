import assert from "node:assert/strict";
import test from "node:test";
import { agregarRespuesta, diasDeNoAplica, importanciaDeDias, leerAprendizaje, olvidarRespuesta, ordenarPorImportancia, propuestaParaMotivo, resumenAprendizaje, tipoDeClave, type Aprendido, type Importancia } from "./aprendizaje";
import { NUNCA, pendientes, vigenteHastaDe, type Prioridad, type Sugerencia } from "./sugerencias";

let n = 0;
const respuesta = (o: Partial<Aprendido>): Aprendido => ({ tipo: "anuncio_apagar", clave: `anuncio_apagar:${++n}`, estado: "pospuesta", motivo: null, importancia: "alta", dias: 2, en: `2026-11-30T10:${String(n % 60).padStart(2, "0")}:00Z`, ...o });
const noAplica = (motivo: string, importancia: Importancia, dias: number | null, o: Partial<Aprendido> = {}) => respuesta({ estado: "rechazada", motivo, importancia, dias, ...o });

test("«No aplica»: baja no vuelve, media a los 15 días y alta en lo que se elija (o 3)", () => {
  assert.equal(diasDeNoAplica("baja", 2), null);
  assert.equal(diasDeNoAplica("media", 2), 15);
  assert.equal(diasDeNoAplica("alta", 7), 7);
  assert.equal(diasDeNoAplica("alta", null), 3);
  assert.equal(vigenteHastaDe("rechazada", "2026-11-30", null), NUNCA);
  assert.equal(vigenteHastaDe("pospuesta", "2026-11-30", 1), "2026-11-30");
  assert.equal(vigenteHastaDe("pospuesta", "2026-11-30", 7), "2026-12-06");
});

test("lo que no vuelve sigue escondido años después", () => {
  const s = [{ clave: "cpa_alto:x" }] as unknown as Sugerencia[];
  assert.equal(pendientes(s, [{ clave: "cpa_alto:x", estado: "rechazada", vigenteHasta: NUNCA }], "2030-01-01").length, 0);
});

test("el plazo elegido dice la importancia", () => {
  assert.deepEqual([1, 2, 3, 7, 14].map(importanciaDeDias), ["alta", "alta", "media", "media", "baja"]);
  assert.equal(tipoDeClave("anuncio_apagar:abc"), "anuncio_apagar");
});

test("de cada tipo se aprende la importancia más repetida y el plazo que se suele elegir", () => {
  const l = [respuesta({ dias: 7, importancia: "media" }), respuesta({ dias: 1 }), respuesta({ dias: 3, importancia: "media" }), respuesta({ dias: 3, importancia: "media" }), noAplica("Prueba corta", "alta", 7), respuesta({ tipo: "cpa_alto", dias: 14, importancia: "baja" })];
  const r = resumenAprendizaje(l);
  assert.equal(r.anuncio_apagar.importancia, "media");
  assert.equal(r.anuncio_apagar.diasDespues, 3);
  assert.equal(r.anuncio_apagar.diasAlta, 7);
  assert.equal(r.cpa_alto.importancia, "baja");
  assert.equal(r.sin_compras, undefined);
  // Si empatan, vale lo último que se dijo.
  assert.equal(resumenAprendizaje([respuesta({ importancia: "alta" }), respuesta({ importancia: "baja", dias: 14 })]).anuncio_apagar.importancia, "baja");
});

test("un motivo ya usado propone la importancia y el plazo que se le dio; uno nuevo, lo del tipo", () => {
  const l = [noAplica("Es una prueba corta", "alta", 7), noAplica("Va dentro del límite", "baja", null), noAplica("va dentro del límite.", "baja", null), respuesta({ importancia: "media", dias: 3 })];
  const s = resumenAprendizaje(l).anuncio_apagar;
  assert.deepEqual(propuestaParaMotivo(s, "es una PRUEBA corta "), { importancia: "alta", dias: 7, aprendida: true });
  assert.deepEqual(propuestaParaMotivo(s, "Va dentro del límite"), { importancia: "baja", dias: null, aprendida: true });
  assert.equal(s.motivos[0].motivo.toLowerCase().startsWith("va dentro"), true, "el más usado primero");
  assert.equal(propuestaParaMotivo(s, "otra cosa").importancia, "baja", "lo más repetido del tipo");
  assert.deepEqual(propuestaParaMotivo(undefined, "otra cosa"), { importancia: "media", dias: 15, aprendida: false });
});

test("«Volver a mostrar» olvida solo la última respuesta de esa sugerencia, y lo guardado raro no se lee", () => {
  const a = respuesta({ clave: "x:1", dias: 1 });
  const b = respuesta({ clave: "x:2" });
  const c = respuesta({ clave: "x:1", dias: 7, importancia: "media" });
  assert.deepEqual(olvidarRespuesta([a, b, c], "x:1"), [a, b]);
  assert.deepEqual(olvidarRespuesta([a], "x:9"), [a]);
  assert.equal(agregarRespuesta(Array.from({ length: 500 }, () => a), b).length, 500);
  assert.deepEqual(leerAprendizaje({ respuestas: [a, null, { tipo: "x" }, { ...b, importancia: "mucha" }] }), [a]);
  assert.deepEqual(leerAprendizaje(null), []);
});

test("lo aprendido solo ordena dentro de cada grupo: nada cambia de grupo ni desaparece", () => {
  const s = (clave: string, prioridad: Prioridad) => ({ clave, prioridad }) as unknown as Sugerencia;
  const lista = [s("anuncio_apagar:1", "apagar"), s("sin_compras:1", "apagar"), s("cpa_alto:1", "actuar"), s("sumar_videos:1", "actuar")];
  assert.equal(ordenarPorImportancia(lista, {}), lista);
  const r = resumenAprendizaje([respuesta({ importancia: "baja", dias: 14 }), respuesta({ tipo: "sumar_videos", importancia: "alta" })]);
  const o = ordenarPorImportancia(lista, r);
  assert.deepEqual(o.map((x) => x.clave), ["sin_compras:1", "anuncio_apagar:1", "sumar_videos:1", "cpa_alto:1"]);
  assert.equal(o[1].importancia, "baja");
  assert.equal(o[1].prioridad, "apagar");
});
