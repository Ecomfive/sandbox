import assert from "node:assert/strict";
import { test } from "node:test";
import { indexar, type Referencia } from "@/lib/scraping/cruces";
import type { FotoLeida } from "@/lib/tuwinner/foto-leida";
import { cruzar, etiquetaCruce, frenoDelCruce, leerNumeros, leerVeredicto, nombresDeLista, nombresParaIa, sinReferencias, type IndicesCruce } from "./cruce";

const ref = (id: string, nombre: string, tipo: Referencia["tipo"] = "compra", detalle = "OC-1190 · En camino · Panamá"): Referencia => ({ tipo, id, nombre, huella: null, detalle });
const indices = (base: Referencia[], registrados: Referencia[] = [], sueltos: Referencia[] = []): IndicesCruce => ({ base: indexar(base), registrados: indexar(registrados), sueltos: indexar(sueltos) });
const foto = (marca: string, nombre: string): FotoLeida => ({ url: "u", marca, nombre, que_es: "", privada: false, leida_en: "2026-12-24" });
const NUESTRO = [ref("1", "EuNatural Purge Uric Acid"), ref("2", "Milk Thistle OXYENERGY 90 Capsulas", "producto", "SKU MILK")];

test("el ácido úrico: con la etiqueta de la foto se reconoce y se frena; sin ella solo se parece", () => {
  const con = cruzar("ACIDO URICO * 60 CAPSULAS", foto("EU NATURAL", "URIC ACID PURGE"), indices(NUESTRO));
  assert.equal(con?.nivel, "mismo");
  assert.equal(etiquetaCruce(con!), "Viene en camino");
  assert.match(frenoDelCruce(con)!, /EuNatural Purge Uric Acid/);
  const sin = cruzar("ACIDO URICO * 60 CAPSULAS", null, indices(NUESTRO));
  assert.equal(sin?.nivel, "parecido");
  assert.equal(frenoDelCruce(sin), null);
});

test("que sirva para lo mismo no frena: HEPATEX es de cardo mariano, pero es otro producto", () => {
  const c = cruzar("HEPATEX 50 ML + REGALO", foto("Hepatex", "RESTAURACIÓN HEPÁTICA"), indices(NUESTRO));
  assert.equal(frenoDelCruce(c), null);
});

test("«Es otro producto» deja de frenar y ya no muestra parecidos, pero sí otro que sea el mismo", () => {
  const otro = (nombres: string[]) => ({ otro: { nombres, por: "Hernán", por_id: "x", en: "2026-12-29" } });
  const f = foto("EU NATURAL", "URIC ACID PURGE");
  assert.equal(cruzar("ACIDO URICO * 60 CAPSULAS", f, indices(NUESTRO), otro(["eunatural  purge uric acid"])), null);
  const dos = indices([...NUESTRO, ref("3", "EU Natural Uric Acid Purge 60 caps", "test", "Test #4")]);
  assert.equal(cruzar("ACIDO URICO * 60 CAPSULAS", f, dos, otro(["EuNatural Purge Uric Acid"]))?.refId, "3");
});

test("lo anotado como vendido sin registro frena; un pedido con nombre corto solo se parece", () => {
  const i = indices([], [ref("v", "Enjuague Bucal Hismile", "compra", "Anotado por Hernán")], [ref("p", "Slim patch", "compra", "Pedido a Shen Zhen")]);
  assert.equal(cruzar("Enjuague Bucal Hismile ID Stain 237ml", null, i)?.nivel, "mismo");
  assert.notEqual(cruzar("30 SLIM PATCH Baja de Peso Sin Rebote", null, i)?.nivel, "mismo");
});

test("el propio test del candidato no cuenta", () => {
  const i = indexar([ref("t", "PRESER VISION AREDS 2 100 CAPSULAS", "test")]);
  assert.equal(cruzar("PRESER VISION AREDS 2 100 CAPSULAS", null, { ...indices([]), base: sinReferencias(i, (r) => r.id === "t") }), null);
});

test("la lista pegada: uno por línea, sin viñetas, números ni repetidos", () => {
  assert.deepEqual(nombresDeLista("• Enjuague Hismile\n2) Tiras  V34\n\nenjuague hismile\n7 Days Hongos\nCOLI", ["Coli"]), ["Enjuague Hismile", "Tiras V34", "7 Days Hongos"]);
});

test("las respuestas de la IA", () => {
  assert.deepEqual(leerNumeros('```json\n{"numeros":[2,2,9,"1"]}\n```', 3), [1, 0]);
  assert.equal(leerNumeros("no sé", 3), null);
  assert.deepEqual(leerVeredicto('{"veredicto":"otro","numero":2,"motivo":"Otra marca"}', ["A", "B"], "hoy"), { veredicto: "otro", nombre: "B", motivo: "Otra marca", en: "hoy" });
  assert.equal(leerVeredicto('{"veredicto":"quizás"}', ["A"], "hoy"), null);
  assert.deepEqual(nombresParaIa(indices([ref("1", "Slim Patch")], [], [ref("2", "slim patch")])).map((x) => x.id), ["1"]);
});
