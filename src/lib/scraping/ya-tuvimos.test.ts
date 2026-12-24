import assert from "node:assert/strict";
import { test } from "node:test";
import { indexar, type Referencia } from "./cruces";
import { seParece, yaTuvimos } from "./ya-tuvimos";

// Nombres reales: a la izquierda los de Tu Winner México (24 dic 2026), que salían como «No lo tenemos»; abajo, los nuestros.
const ref = (tipo: Referencia["tipo"], id: string, nombre: string): Referencia => ({ tipo, id, nombre, huella: null, detalle: "" });
const indice = indexar([
  ref("compra", "berberina", "Berberine Gummies"),
  ref("test", "berberina-test", "Suplemento de Berberina 27 en 1"),
  ref("compra", "creatina", "Gomitas De Creatina Monohidrato 120Gom"),
  ref("compra", "deos", "Deos Desodorante Interno 30 caps"),
  ref("compra", "neocell", "Collageno Bio-Peptides en polvo NEOCELL 20 oz (567gr)"),
  ref("test", "neocell-test", "Neocell - Biopéptidos de colágeno en polvo"),
  ref("compra", "truefem", "True fem balance Super Human 60c"),
  ref("compra", "clearstem", "Clearstem Minbodyskin 90Cap"),
  ref("compra", "candida", "Candida Cleanse"),
  ref("compra", "etiope", "Ethiopian Black Seed Oil 60 Softgels"),
  ref("compra", "acido", "Suplemento Acido Alfa Lipoico 60 Cap"),
  ref("producto", "esencia", "Barra de Esencia con Colágeno Medicube"),
  ref("producto", "gancho", "KIT DE 3 GANCHOS ORGANIZADORES"),
  ref("producto", "reloj", "RELOJ EIGIIS"),
  ref("producto", "estuche", "Estuche para Lentes"),
]);

test("lo que ya se compró se reconoce aunque el nombre cambie", () => {
  const casos: [string, string][] = [
    ["BERBERINE", "berberina"],
    ["CREATINA", "creatina"],
    ["Deos Suplemento Elimina Mal Olor 30 caps", "deos"],
    ["NeoCell - Peptidos de Colageno", "neocell"],
    ["Suplemento True Fem Balance Mujer 60 cap", "truefem"],
    ["Suplemento ClearStem Tratamiento Acne", "clearstem"],
    ["CANDIDA CLEASE 160 CAPSULAS", "candida"],
    ["semilla negra Ethiopian  60 softgels", "etiope"],
  ];
  for (const [nombre, id] of casos) assert.equal(yaTuvimos(nombre, null, indice)?.id, id, nombre);
});

test("lo comprado se nombra antes que su test", () => {
  assert.equal(yaTuvimos("NeoCell", null, indice)?.tipo, "compra");
});

test("otra marca del mismo ingrediente no es segura: se parece", () => {
  assert.equal(yaTuvimos("GLUCORA BERBERINE", null, indice), null);
  assert.equal(seParece("GLUCORA BERBERINE", null, indice)?.id, "berberina");
  assert.equal(yaTuvimos("2PZ GANCHO ORGANIZADOR GIRATORIO", null, indice), null);
  assert.equal(seParece("2PZ GANCHO ORGANIZADOR GIRATORIO", null, indice)?.id, "gancho");
});

test("una palabra suelta de relleno no basta", () => {
  for (const nombre of ["Salud Acida", "Pack Esencial 12 – Hombre", "Gafa Rayban Aviator+Estuche Tip Original", "Reloj Rolex Submariner", "Aire acondicionado portatil"]) {
    assert.equal(yaTuvimos(nombre, null, indice), null, nombre);
    assert.equal(seParece(nombre, null, indice), null, nombre);
  }
});
