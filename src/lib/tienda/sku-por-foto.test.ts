import assert from "node:assert/strict";
import { test } from "node:test";
import { buscarCandidatos, pedidoCompararConCatalogo, productoDeLaIA, type CandidatoCatalogo } from "./sku-por-foto";

const P = (id: string, nombre: string, huella: string | null, foto: string | null = "https://f/" + id, combo = false): CandidatoCatalogo => ({ id, codigo: id.toUpperCase(), nombre, foto, huella, combo });
const H1 = "0123456789abcdef";
const H1_CERCA = "0123456789abcdee"; // 1 bit
const H2 = "fedcba9876543210";

test("un producto que coincide por nombre y por foto se une sin preguntar", () => {
  const r = buscarCandidatos("Aretes de germanio magnético para mujer", H1_CERCA, [P("a", "Aretes Magnético de germanio para mujer", H1), P("b", "Crema facial", H2)]);
  assert.equal(r.seguro, "a");
});

test("solo por nombre (foto distinta) va a la IA, no se une solo, si el nombre no tiene palabras raras", () => {
  const r = buscarCandidatos("Aretes de germanio magnético para mujer", H2, [P("a", "Aretes Magnético de germanio para mujer", H1), P("b", "Collar de germanio magnético mujer", H2), P("c", "Pulsera germanio mujer", H2), P("d", "Aretes magnético mujer acero", H2)]);
  assert.equal(r.seguro, null);
  assert.equal(r.probable, null);
  assert.ok(r.paraIA.map((c) => c.id).includes("a"));
});

test("con palabras raras y la misma medida se une aunque la foto sea un banner (Liver y Gluco Gone de Kenku)", () => {
  const catalogo = [P("liver", "Liver Cleanse & Detox Apoyo Para Desintoxicacion 70Cap", H1), P("gluco", "Gotas Gluco Gone Clean Nutra Natural 60ml", H1), P("otro", "Gotas Vitamina D Natural 30ml", H2)];
  assert.equal(buscarCandidatos("LIVER – Soporte y Limpieza Hepática Natural (70 Cápsulas)", H2, catalogo).probable, "liver");
  assert.equal(buscarCandidatos("Berberina en Gotas GLUCO GONE – Fórmula 5 en 1 para el Bienestar Diario (60 ml)", H2, catalogo).probable, "gluco");
});

test("solo por foto (nombre distinto) también va a la IA", () => {
  const r = buscarCandidatos("OceAura Body Oil", H1_CERCA, [P("a", "Aceite reafirmante anticelulitis colágeno", H1)]);
  assert.equal(r.seguro, null);
  assert.deepEqual(r.paraIA.map((c) => c.id), ["a"]);
});

test("dos productos que coinciden por nombre y foto no se unen solos", () => {
  const r = buscarCandidatos("Faja moldeadora", H1, [P("a", "Faja moldeadora", H1), P("b", "Faja moldeadora", H1_CERCA)]);
  assert.equal(r.seguro, null);
});

test("un pack o combo no se une por parecido, ni se compara con un combo", () => {
  assert.deepEqual(buscarCandidatos("Crema Nida pack 2x1", H1, [P("a", "Crema Nida", H1)]), { seguro: null, probable: null, paraIA: [] });
  assert.deepEqual(buscarCandidatos("Crema Nida", H1, [P("c", "Crema Nida", H1, "https://f/c", true)]), { seguro: null, probable: null, paraIA: [] });
});

test("sin foto del sistema no hay nada que comparar con la IA", () => {
  assert.deepEqual(buscarCandidatos("Crema Nida", null, [P("a", "Crema Nida hidratante", null, null)]).paraIA, []);
});

test("el pedido a la IA lleva la foto de la tienda primero y las de los candidatos en orden", () => {
  const e = pedidoCompararConCatalogo({ nombre: "Aretes", foto: "https://s/1" }, [{ nombre: "A", foto: "https://f/a" }, { nombre: "B", foto: "https://f/b" }]);
  assert.deepEqual(e.imagenes, ["https://s/1", "https://f/a", "https://f/b"]);
  assert.match(e.texto, /1\. A\n2\. B/);
});

test("solo se une si la IA dice «mismo» de uno", () => {
  const c = [{ id: "a" }, { id: "b" }];
  assert.equal(productoDeLaIA('{"resultados":[{"n":1,"veredicto":"distinto"},{"n":2,"veredicto":"mismo","motivo":"x"}]}', c), "b");
  assert.equal(productoDeLaIA('{"resultados":[{"n":1,"veredicto":"mismo"},{"n":2,"veredicto":"mismo"}]}', c), null);
  assert.equal(productoDeLaIA('{"resultados":[{"n":1,"veredicto":"parecido"}]}', c), null);
  assert.equal(productoDeLaIA("no es json", c), null);
});
