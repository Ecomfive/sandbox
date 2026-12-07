import assert from "node:assert/strict";
import { test } from "node:test";
import { esSuplementoDeCampana } from "./suplementos";

test("los suplementos de las campañas se reconocen por su nombre", () => {
  for (const n of ["EO SHILAJIT 8EN1", "SHELAJIT", "NAD CATAKOR", "NMN PRIME", "15 DAY CLEANSE", "EO BLOQUEADOR DHT", "MAGNESIO 12EN1", "VIT C LIPOSOMAL", "EO TURKESTERONE", "CLOROFILA LIQUIDA", "LIVER", "ASTAXANTINA", "PURE TURMERIC", "OIL OREGANO", "ACEITE DE CALABAZA", "LEMME BURN", "HAIR SKIN NAILS BOUNTY", "SUPLEMENTO HAIR GROWTH"]) {
    assert.equal(esSuplementoDeCampana(n), true, n);
  }
});

test("cremas, aceites para la piel, parches y aparatos no son suplementos", () => {
  for (const n of ["EO CREMA REAFIRMANTE HOYGI", "ACEITE COLAGENO", "ACEITE DE BIOTINA", "EO PARCHES DE BERBERINA", "PARCHES KINOKI", "MEDICUBE COLLAGEN", "EO SERUM REVITAPEPTIDE", "GOTAS PARA HONGOS", "EO LIMPIADOR A VAPOR", "HER LOSS PERFUME", "EO DISPOSITIVO ANTI-ALERGIAS", "SHAMPOO ANTICASPA HOEGOE", "MINI VENTILADOR", null]) {
    assert.equal(esSuplementoDeCampana(n), false, String(n));
  }
});
