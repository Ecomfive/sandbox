import { test } from "node:test";
import assert from "node:assert/strict";
import { NOMBRE_DE_DOS, packsDeDos, productoSegunUnidades } from "./unidades-pack";

const packs = packsDeDos([
  { comboId: "pack-b", componenteId: "crema", cantidad: 2 },
  { comboId: "pack-a", componenteId: "crema", cantidad: 2 },
  { comboId: "trio", componenteId: "crema", cantidad: 3 },
  { comboId: "mixto", componenteId: "crema", cantidad: 2 },
  { comboId: "mixto", componenteId: "jabon", cantidad: 1 },
]);

test("solo cuenta como pack de 2 un combo de un producto con dos unidades", () => {
  assert.deepEqual([...packs.baseDe.keys()], ["pack-a", "pack-b"]);
  assert.equal(packs.packDe.get("crema"), "pack-a");
});

test("con cantidad 2 o más la línea va al producto individual", () => {
  assert.equal(productoSegunUnidades("pack-a", 2, "Crema 2x1", packs), "crema");
  assert.equal(productoSegunUnidades("pack-a", 3, "Crema PACK 2", packs), "crema");
  assert.equal(productoSegunUnidades("crema", 2, "Crema 2x1", packs), "crema");
});

test("con cantidad 1 en un 2x1 o pack de 2 va al pack", () => {
  assert.equal(productoSegunUnidades("crema", 1, "Crema 🔥Super Promo 2x1🔥", packs), "pack-a");
  assert.equal(productoSegunUnidades("pack-b", 1, "Crema", packs), "pack-b");
  assert.equal(productoSegunUnidades("crema", 1, "Crema 30 g", packs), "crema");
  assert.equal(productoSegunUnidades("crema", 1, "Crema 3x1", packs), "crema");
  assert.equal(productoSegunUnidades("jabon", 1, "Jabón 2x1", packs), "jabon");
});

test("un 3x1 y los combos de varios productos no cambian", () => {
  assert.equal(productoSegunUnidades("trio", 2, "Crema 3x1", packs), "trio");
  assert.equal(productoSegunUnidades("mixto", 2, "Kit crema y jabón", packs), "mixto");
});

test("los nombres que dicen dos", () => {
  for (const n of ["PROMOCIÓN 2X1", "Compra 1 y lleva 1 GRATIS", "Crema PACK-2", "Pack de 2 cremas", "¡Lleva 1 gratis!"]) assert.ok(NOMBRE_DE_DOS.test(n), n);
  for (const n of ["Magnesio 8en1", "Caja 12 x 12", "Pack 3", "Pack 20", "Crema 3x1"]) assert.ok(!NOMBRE_DE_DOS.test(n), n);
});
