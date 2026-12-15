import assert from "node:assert/strict";
import { test } from "node:test";
import { esSuplemento } from "./suplementos";

test("reconoce suplementos por el nombre", () => {
  for (const n of ["NEOCELL COLLAGEN BIO", "BERBERINE", "Shilajit 60 Capsulas Suplemento", "Pheromone Gummies – 60 gomitas", "CREATINA", "Mega Red OMEGA 3 6 9", "SELERB NAD+ MEN'S COMPLEX", "BRONSON MILK THISTLE 120 CAP", "Maca Negra", "ACIDO R- ALPHA LIPOICO 90 SOFTGEL", "Suplemento Óxido Nítrico 60 caps"])
    assert.equal(esSuplemento(n), true, n);
});

test("no confunde cremas, sérums, parches ni cosas de cocina", () => {
  for (const n of ["Parrilla 5 Quemadores Vidrio Shorbull", "Medicube Egf Nad Firming Serum 30ml", "Labial Magico Gloss Flor Encapsulada", "PARCHES DE COLAGENO ROSAS", "CELULITIS OIL OF COLLAGEN", "spray aceite de magnesio puro", "ORGANIZADOR ESQUINERO DE BAÑO", "Luces Con Panel Solar", "Limpiador facial Colágeno"])
    assert.equal(esSuplemento(n), false, n);
});

test("la categoría también cuenta", () => {
  assert.equal(esSuplemento("Fórmula Mujer 30 días", "Suplementos"), true);
});
