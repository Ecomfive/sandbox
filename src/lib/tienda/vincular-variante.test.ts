import assert from "node:assert/strict";
import test from "node:test";
import { buscadorPorSku, productosPorNumero } from "./vincular-variante";

test("un SKU con la barra mal puesta se une a su producto, no al del N.º que parece", () => {
  const buscar = buscadorPorSku([
    { id: "a", codigo: "7DAYS/GOTAS/HONGOS", numero: 4, padreId: null },
    { id: "b", codigo: "OTRO/PRODUCTO", numero: 47, padreId: null },
  ]);
  assert.equal(buscar("0004/7DAYS/GOTAS/HONGOS"), "a");
  assert.equal(buscar("00047/DAYS/GOTAS/HONGOS"), "a");
  assert.equal(buscar("0047/OTRO/PRODUCTO"), "b");
});

test("las variantes con el N.º de su principal: el N.º es del principal y el que tenían antes sigue llevando a ellas", () => {
  const catalogo = [
    { id: "p", codigo: "FAJA/PANTY", numero: 295, padreId: null },
    { id: "l", codigo: "FAJA/PANTY/NEGRO/L", numero: 295, padreId: "p", numeroPropio: 1491 },
    { id: "n", codigo: "FAJA/PANTY/BEIGE/L", numero: 295, padreId: "p" },
  ];
  const buscar = buscadorPorSku(catalogo);
  assert.equal(buscar("0295/FAJA/PANTY/NEGRO/L"), "l");
  assert.equal(buscar("1491/FAJA/PANTY/NEGRO/L"), "l");
  assert.equal(buscar("0295/FAJA/PANTY/BEIGE/L"), "n");
  // El código se renombró: el N.º viejo de la variante basta; el compartido no dice cuál es.
  assert.equal(buscar("1491/FAJA/MOLDEADORA/NEGRO/L"), "l");
  assert.equal(buscar("0295/FAJA/MOLDEADORA/NEGRO/L"), null);
  const de = productosPorNumero([...catalogo].reverse());
  assert.deepEqual([de.get(295)?.id, de.get(1491)?.id], ["p", "l"]);
  // Antes de la migración 1247 cada variante tiene su N.º y todo sigue igual.
  assert.equal(productosPorNumero([{ id: "p", numero: 295, padreId: null }, { id: "l", numero: 1491, padreId: "p" }]).get(1491)?.id, "l");
});
