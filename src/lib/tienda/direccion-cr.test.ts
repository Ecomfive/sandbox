import { test } from "node:test";
import assert from "node:assert/strict";
import { leerDireccionCR, mismaDireccionCR, textoDireccionCR } from "./direccion-cr";

test("acepta lugares de la lista de Drop y devuelve su nombre exacto", () => {
  const r = leerDireccionCR({ provincia: "puntarenas", canton: "esparza", distrito: "espiritu santo", direccion: "  100 m este  del colegio \n" });
  assert.deepEqual(r, { provincia: "Puntarenas", canton: "Esparza", distrito: "Espíritu Santo", direccion: "100 m este  del colegio" });
});

test("rechaza un cantón de otra provincia, un distrito que no es del cantón o una dirección corta", () => {
  assert.ok("error" in leerDireccionCR({ provincia: "Cartago", canton: "Esparza", distrito: "Macacona", direccion: "Casa verde" }));
  assert.ok("error" in leerDireccionCR({ provincia: "Puntarenas", canton: "Esparza", distrito: "Pavas", direccion: "Casa verde" }));
  assert.ok("error" in leerDireccionCR({ provincia: "Puntarenas", canton: "Esparza", distrito: "Macacona", direccion: "ab" }));
  assert.ok("error" in leerDireccionCR(null));
});

test("compara lo que muestra Drop sin tildes ni espacios de más", () => {
  const pedido = { provincia: "Puntarenas", canton: "Esparza", distrito: "Espíritu Santo", direccion: "100 m este  del colegio" };
  assert.ok(mismaDireccionCR(pedido, { provincia: "PUNTARENAS", canton: "Esparza", distrito: "Espiritu Santo", direccion: "100 m este del colegio" }));
  assert.ok(!mismaDireccionCR(pedido, { ...pedido, distrito: "Macacona" }));
});

test("el texto del cambio", () => {
  assert.equal(textoDireccionCR({ provincia: "Puntarenas", canton: "Esparza", distrito: "Macacona", direccion: "Casa verde" }), "Puntarenas › Esparza › Macacona · Casa verde");
  assert.equal(textoDireccionCR({}), "sin dirección");
});
