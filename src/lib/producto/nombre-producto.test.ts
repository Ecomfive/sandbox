import assert from "node:assert/strict";
import { test } from "node:test";
import { avisosNombreProducto, formatearNombreProducto, sinTildes } from "./nombre-producto";

test("nombre de producto: los ejemplos de la regla", () => {
  assert.equal(formatearNombreProducto("MAGNESIUM COMPLEX TOPLUX 60 CÁPSULAS"), "Magnesium Complex Toplux 60 Cap");
  assert.equal(formatearNombreProducto("Acido Hialuróníco 30 ml"), "Acido Hialuronico 30 ml");
  assert.equal(formatearNombreProducto("Magnesium Complex Toplux 60 Cap"), "Magnesium Complex Toplux 60 Cap");
});

test("nombre de producto: abreviaturas de unidades y presentaciones", () => {
  assert.equal(formatearNombreProducto("omega 3 nordic 120 softgels"), "Omega 3 Nordic 120 sg");
  assert.equal(formatearNombreProducto("Creatina Pura 300 Gramos"), "Creatina Pura 300 gr");
  assert.equal(formatearNombreProducto("Colageno marca x 500 GR"), "Colageno Marca X 500 gr");
  assert.equal(formatearNombreProducto("Serum Vitamina C 30 Mililitros"), "Serum Vitamina C 30 ml");
  assert.equal(formatearNombreProducto("Ashwagandha 90 capsules"), "Ashwagandha 90 Cap");
  assert.equal(formatearNombreProducto("Biotina 60caps"), "Biotina 60 Cap");
  assert.equal(formatearNombreProducto("Shampoo 500ML"), "Shampoo 500 ml");
  assert.equal(formatearNombreProducto("Proteina 30g"), "Proteina 30 gr");
  assert.equal(formatearNombreProducto("Proteina 30 g"), "Proteina 30 gr");
  assert.equal(formatearNombreProducto("Vitamina B12 1000MCG"), "Vitamina B12 1000 mcg");
});

test("nombre de producto: la unidad se abrevia aunque lleve un signo pegado", () => {
  assert.equal(formatearNombreProducto("Collageno Bio-Peptides en polvo NEOCELL 20 oz (567gr)"), "Collageno Bio-Peptides En Polvo Neocell 20 oz (567 gr)");
  assert.equal(formatearNombreProducto("Vivonu Aceite 300 sg/ Pumpkin Seed Oil"), "Vivonu Aceite 300 sg/ Pumpkin Seed Oil");
  assert.equal(formatearNombreProducto("Astaxanthin 12 Mg, 120 Softgels/ Astaxantina"), "Astaxanthin 12 mg, 120 sg/ Astaxantina");
  assert.equal(formatearNombreProducto("Proteina (30 g)"), "Proteina (30 gr)");
  assert.equal(formatearNombreProducto("Gorra (cap) nike"), "Gorra (Cap) Nike");
});

test("nombre de producto: Tipo Título sin romper siglas ni vitaminas", () => {
  assert.equal(formatearNombreProducto("vitamina D3 + K2 sports research 60 sg"), "Vitamina D3 + K2 Sports Research 60 sg");
  assert.equal(formatearNombreProducto("Aceite MCT Now 473 ml"), "Aceite MCT Now 473 ml");
  assert.equal(formatearNombreProducto("CoQ10 Qunol 100 mg"), "CoQ10 Qunol 100 mg");
  assert.equal(formatearNombreProducto("crema anti-edad olay 50 ml"), "Crema Anti-Edad Olay 50 ml");
  assert.equal(formatearNombreProducto("  gorro   de   lana  "), "Gorro De Lana");
  // «Cap» suelta sin número delante no es una cápsula.
  assert.equal(formatearNombreProducto("cap deportiva nike"), "Cap Deportiva Nike");
});

test("nombre de producto: sin tildes, la ñ se queda", () => {
  assert.equal(sinTildes("Pingüino Cápsulas Niño Ácido"), "Pinguino Capsulas Niño Acido");
  assert.equal(formatearNombreProducto("almohada para niños con ergonómica"), "Almohada Para Niños Con Ergonomica");
});

test("nombre de producto: avisos de lo que falta", () => {
  assert.deepEqual(avisosNombreProducto("Magnesium Complex Toplux 60 Cap"), []);
  assert.deepEqual(avisosNombreProducto(""), []);
  assert.equal(avisosNombreProducto("Biotina").length, 2);
  assert.deepEqual(avisosNombreProducto("Soporte Para Abdominales Pro"), ["Falta el contenido o la presentación (ej. 60 Cap, 30 ml, 100 gr)."]);
});
