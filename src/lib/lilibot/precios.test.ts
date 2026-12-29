import assert from "node:assert/strict";
import { test } from "node:test";
import { bloqueConTasa, cuantosEncajan, montoConTasa, montosDeBloque, TASA_BASE_SUPUESTA, textoDeMonto, valorDeMonto } from "./precios";

// Bloques reales de los campos «Producto NN» de Oferta VE (29 dic 2026).
const BLOQUES = [
  "Precio: 39.189,00 bs Promoción: 2 por 67.193,46 bs y 3 por 89.597,82 bs",
  "Precio: 44.789,00 Bs Promoción: 2 por 67.183,50 Bs y 3 por 89.595,92",
  "Precio: oferta 2x1 por tan solo 44.789.00 bs",
  "Precio: Oferta 2x1 37,789,00 Bs Promoción: 4 por 64,800,58 Bs",
  "Precio: 33.589, 00Bs Promoción: 2 por 50.390,22 Bs promoción: 3 por 67.191,44",
  "Precio: 50.389,00Bs 🔥Promoción: 2 por 89.591,65 Bs",
  "Precio: 43.189,00 bs Promoción: 2 por 64.783,50 Bs y 3 por 86.395,28",
];

test("los montos con cualquiera de las formas de escribirlos", () => {
  assert.deepEqual(montosDeBloque(BLOQUES[0]), [39189, 67193.46, 89597.82]);
  assert.deepEqual(montosDeBloque(BLOQUES[2]), [44789]);
  assert.deepEqual(montosDeBloque(BLOQUES[3]), [37789, 64800.58]);
  assert.deepEqual(montosDeBloque(BLOQUES[4]), [33589, 50390.22, 67191.44]);
  assert.equal(valorDeMonto("33.589, 00"), 33589);
  assert.equal(textoDeMonto(44789), "44.789,00");
});

test("«2x1», «2 por» y «4 unidades» no se toman por montos", () => {
  assert.deepEqual(montosDeBloque("Precio: Oferta 2x1 por 44.789,00 BS 👉 4 unidades por 67.201,42 bs"), [44789, 67201.42]);
});

test("con la tasa supuesta (1.120) la mayoría de los montos quedan en «x,99 dólares»; con la del BCV, ninguno", () => {
  const montos = BLOQUES.flatMap(montosDeBloque);
  assert.equal(TASA_BASE_SUPUESTA, 1120);
  assert.ok(cuantosEncajan(montos, TASA_BASE_SUPUESTA) >= montos.length * 0.6);
  assert.equal(cuantosEncajan(montos, 950.0484), 0);
});

test("un monto se pasa a dólares «x,99» y a bolívares con la tasa nueva", () => {
  const r = montoConTasa(39189, 1120, 950.0484);
  assert.equal(r.encaja, true);
  assert.equal(r.bs, Math.round(34.99 * 950.0484 * 100) / 100);
  // uno que no es «x,99» se escala sin redondear
  const raro = montoConTasa(25490, 1120, 950.0484);
  assert.equal(raro.encaja, false);
  assert.ok(Math.abs(raro.bs - (25490 * 950.0484) / 1120) < 0.01);
});

test("el bloque conserva su texto y solo cambia los montos", () => {
  const r = bloqueConTasa(BLOQUES[3], 1120, 1000);
  assert.match(r.bloque, /^Precio: Oferta 2x1 [\d.]+,\d{2} Bs Promoción: 4 por [\d.]+,\d{2} Bs$/);
  assert.ok(r.precio && /^\d{2}\.\d{3},\d{2}$/.test(r.precio));
  // con la misma tasa solo cambian los centavos (antes se redondeaba al bolívar): $34,99 × 1.120 = 39.188,80
  const igual = bloqueConTasa(BLOQUES[0], 1120, 1120);
  assert.equal(igual.bloque, "Precio: 39.188,80 bs Promoción: 2 por 67.188,80 bs y 3 por 89.588,80 bs");
});
