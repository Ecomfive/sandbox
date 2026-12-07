import assert from "node:assert/strict";
import { test } from "node:test";
import { claveDeTexto } from "./nombre";
import { esSuplementoDeCampana } from "./suplementos";

/** El sistema pregunta unas veces con el nombre y otras con la llave sin espacios: las dos tienen que dar lo mismo. */
const comprobar = (n: string | null, esperado: boolean) => {
  assert.equal(esSuplementoDeCampana(n), esperado, String(n));
  if (n) assert.equal(esSuplementoDeCampana(claveDeTexto(n)), esperado, `${n} (llave)`);
};

test("los suplementos de las campañas se reconocen por su nombre", () => {
  for (const n of ["EO SHILAJIT 8EN1", "SHELAJIT", "NAD CATAKOR", "NMN PRIME", "15 DAY CLEANSE", "EO BLOQUEADOR DHT", "MAGNESIO 12EN1", "VIT C LIPOSOMAL", "EO TURKESTERONE", "CLOROFILA LIQUIDA", "LIVER", "ASTAXANTINA", "PURE TURMERIC", "OIL OREGANO", "ACEITE DE CALABAZA", "LEMME BURN", "HAIR SKIN NAILS BOUNTY", "SUPLEMENTO HAIR GROWTH", "COMPLEJO B", "EO URO PROBIOTICOS VAGINALES", "CAFE RYZE", "YERBA MAGIC", "GOTAS DRENAJE LINFATICO", "SPICY CUBES", "BEBIDA SANDIA ROSABELLA", "FLEXA", "PERFECTX"]) {
    comprobar(n, true);
  }
});

test("cremas, aceites para la piel, parches y aparatos no son suplementos", () => {
  for (const n of ["EO CREMA REAFIRMANTE HOYGI", "ACEITE COLAGENO", "ACEITE DE BIOTINA", "EO PARCHES DE BERBERINA", "PARCHES KINOKI", "MEDICUBE COLLAGEN", "EO SERUM REVITAPEPTIDE", "GOTAS PARA HONGOS", "EO LIMPIADOR A VAPOR", "HER LOSS PERFUME", "EO DISPOSITIVO ANTI-ALERGIAS", "SHAMPOO ANTICASPA HOEGOE", "MINI VENTILADOR", "CREMA PERFECTX", "EO ACEITE MAGIC", "GEL ARTICULAR", "BASE INTELIGENTE STICK", "ANTENA HD", "REPOSABRAZOS", null]) {
    comprobar(n, false);
  }
});
