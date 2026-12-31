import assert from "node:assert/strict";
import { test } from "node:test";
import { buscarPorPalabras, compararMedidas, medidasDe, type ProductoParaPalabras } from "./sku-por-palabras";

const P = (id: string, nombre: string, combo = false): ProductoParaPalabras => ({ id, nombre, combo });

// Parte del catálogo real (nombres como los de Producto) más otros que comparten palabras comunes, para que «natural», «gotas» o «cleanse» no sean raras.
const CATALOGO: ProductoParaPalabras[] = [
  P("liver", "Liver Cleanse & Detox Apoyo Para Desintoxicacion 70Cap"),
  P("gluco", "Gotas Gluco Gone Clean Nutra Natural 60ml"),
  P("gotas-d", "Gotas Vitamina D Natural 30ml"),
  P("gotas-b", "Gotas Complejo B Natural 30ml"),
  P("gotas-h", "Gotas de Hierro Natural 60ml"),
  P("colageno", "Colageno Natural Apoyo Articulaciones 90Cap"),
  P("detox", "Té Detox Natural Apoyo Digestivo 30 sobres"),
  P("shilajit", "Shilajit Natural 60Cap"),
  P("pack", "Gluco Gone pack 2x1", true),
];

test("las medidas: cápsulas, ml y gramos se leen igual escritas de varias formas; «60 gotas» no es una medida", () => {
  assert.deepEqual(medidasDe("LIVER (70 Cápsulas)"), [{ familia: "cap", n: 70 }]);
  assert.deepEqual(medidasDe("Liver 70Cap"), [{ familia: "cap", n: 70 }]);
  assert.deepEqual(medidasDe("Gotas 60 ml"), [{ familia: "ml", n: 60 }]);
  assert.deepEqual(medidasDe("Gotas 60ml"), [{ familia: "ml", n: 60 }]);
  assert.deepEqual(medidasDe("Aceite 500 g"), [{ familia: "g", n: 500 }]);
  assert.deepEqual(medidasDe("60 gotas de berberina"), []);
  assert.equal(compararMedidas(medidasDe("70 Cápsulas"), medidasDe("70Cap")), "igual");
  assert.equal(compararMedidas(medidasDe("70 Cápsulas"), medidasDe("30Cap")), "distinta");
  assert.equal(compararMedidas(medidasDe("70 Cápsulas"), medidasDe("60ml")), "sin_dato");
});

test("Liver de Kenku: una sola palabra rara y la misma medida bastan", () => {
  const r = buscarPorPalabras("LIVER – Soporte y Limpieza Hepática Natural (70 Cápsulas)", CATALOGO);
  assert.equal(r.probable, "liver");
  assert.deepEqual(r.candidatos.map((c) => c.id), ["liver"]);
});

test("Gluco Gone de Kenku: dos palabras raras (gluco, gone) bastan, con cualquier título", () => {
  assert.equal(buscarPorPalabras("Berberina en Gotas GLUCO GONE – Fórmula 5 en 1 para el Bienestar Diario (60 ml)", CATALOGO).probable, "gluco");
  assert.equal(buscarPorPalabras("Clean Nutra Berberine - apoyo natural para el cuerpo (60ml)", CATALOGO).probable, "gluco");
});

test("una palabra común no es evidencia: «gotas», «natural» y «apoyo» no unen nada", () => {
  const r = buscarPorPalabras("Gotas naturales de apoyo", CATALOGO);
  assert.equal(r.probable, null);
  assert.deepEqual(r.candidatos, []);
});

test("la medida distinta descarta el producto: Liver de 30 cápsulas no es el de 70", () => {
  const r = buscarPorPalabras("LIVER Soporte Hepático (30 Cápsulas)", CATALOGO);
  assert.deepEqual(r.candidatos, []);
  assert.equal(r.probable, null);
});

test("una palabra rara sin medida que la respalde queda como candidato, no se une sola", () => {
  const r = buscarPorPalabras("Liver Support Pro", CATALOGO);
  assert.deepEqual(r.candidatos.map((c) => c.id), ["liver"]);
  assert.equal(r.probable, null);
});

test("dos productos que se parecen igual no se eligen: lo decide una persona", () => {
  const r = buscarPorPalabras("Liver Detox 70 cápsulas", [...CATALOGO, P("liver2", "Liver Detox Gummies Apoyo 70Cap")]);
  assert.equal(r.probable, null);
  assert.equal(r.candidatos.length, 2);
});

test("un pack o combo del catálogo no cuenta, y sin palabras raras no hay candidatos", () => {
  assert.equal(buscarPorPalabras("Gluco Gone", [P("pack", "Gluco Gone pack 2x1", true)]).probable, null);
  assert.deepEqual(buscarPorPalabras("Producto genérico natural", CATALOGO).candidatos, []);
});
