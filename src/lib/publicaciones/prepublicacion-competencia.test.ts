import assert from "node:assert/strict";
import { test } from "node:test";
import { competidoresDe, competidorMasBarato, indexarCatalogo, type ProductoCatalogo } from "./prepublicacion-competencia";
import { datosQueFaltan, medidaEnCm, pesoEnGramos } from "./prepublicacion";

const p = (id: string, nombre: string, precio: number | null, stock: number | null = 10, huella: string | null = null): ProductoCatalogo => ({ id, nombre, precio, stock, huella, proveedor: "X", foto: null, url: null });
const nuestro = { nombres: ["Magnesium Complex Toplux 60 Cap"], huella: null, palabrasClave: "magnesium complex" };
const NADA = new Map<string, string>();

test("el mismo producto primero, del más barato al más caro; lo parecido después", () => {
  const c = indexarCatalogo([p("a", "Magnesium Glycinate Complex Otra Marca", 3), p("b", "MAGNESIUM COMPLEX TOPLUX", 9), p("c", "Toplux Magnesium Complex 60 cápsulas", 8), p("d", "Colágeno", 1)]);
  const r = competidoresDe(nuestro, c, NADA, "USD");
  assert.deepEqual(r.map((x) => [x.id, x.mismo]), [["c", true], ["b", true], ["a", false]]);
  assert.equal(competidorMasBarato(r)!.id, "c");
});

test("sin stock no cuenta como el más barato; lo que solo se parece tampoco", () => {
  const c = indexarCatalogo([p("a", "Magnesium Complex Toplux", 5, 0), p("b", "Magnesium Complex Toplux", 7, null), p("z", "Magnesium Complex Lux", 2)]);
  assert.equal(competidorMasBarato(competidoresDe(nuestro, c, NADA, "USD"))!.id, "b");
  assert.equal(competidorMasBarato([]), null);
});

test("lo que decidió una persona manda", () => {
  const c = indexarCatalogo([p("a", "Magnesium Complex Toplux", 5), p("b", "Magnesium Complex Lux", 4)]);
  const r = competidoresDe(nuestro, c, new Map([["a", "distinto"], ["b", "mismo"]]), "USD");
  assert.deepEqual(r.map((x) => [x.id, x.mismo]), [["b", true]]);
});

test("datos que faltan según la plataforma", () => {
  const d = { nombre: "Magnesium Complex Toplux 60 Cap Extra Fuerte", descripcion: "Corta", categorias: ["Salud"], peso: 100, largo: 1, ancho: 1, alto: null };
  assert.deepEqual(datosQueFaltan(d, "dropi"), ["Nombre de hasta 40 caracteres (tiene 44)", "Medidas", "Descripción de 200 caracteres o más"]);
  assert.deepEqual(datosQueFaltan(d, "effi"), ["Medidas"]);
});

test("peso en gramos y medidas en centímetros", () => {
  assert.equal(pesoEnGramos(0.12, "kg"), 120);
  assert.equal(pesoEnGramos(null, "kg"), null);
  assert.equal(medidaEnCm(2, "in"), 5.08);
  assert.equal(medidaEnCm(0, "cm"), null);
});
