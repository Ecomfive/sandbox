import { test } from "node:test";
import assert from "node:assert/strict";
import { cambiadaEnDrop, leerDireccionCR, mismaDireccionCR, textoDireccionCR } from "./direccion-cr";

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

test("el freno: no pisa lo que alguien cambió en Drop", () => {
  const antes = { provincia: "", canton: "Esparza", distrito: "San Juan Grande", direccion: "100 este Colegio Santa Sofía. Nances Esparza, frente a la pulpería" };
  const nueva = { provincia: "Puntarenas", canton: "Esparza", distrito: "San Juan Grande", direccion: "100 este  Colegio Santa Sofía. Nances Esparza, frente a la pulpería" };
  // Drop con la primera línea de Shopify y sin distrito: viene del sistema, se pasa.
  assert.equal(cambiadaEnDrop(antes, { provincia: "Puntarenas", canton: "Esparza", distrito: "", direccion: "100 este Colegio Santa Sofía. Nances Esparza" }, nueva), null);
  // Una asesora escribió otra dirección en Drop: no se pisa.
  assert.equal(cambiadaEnDrop(antes, { provincia: "Puntarenas", canton: "Esparza", distrito: "San Juan Grande", direccion: "Casa celeste 200 m norte de la iglesia de Nances" }, nueva), "la dirección");
  // Otro distrito puesto en Drop.
  assert.equal(cambiadaEnDrop(antes, { provincia: "Puntarenas", canton: "Esparza", distrito: "Macacona", direccion: "100 este Colegio Santa Sofía. Nances Esparza" }, nueva), "el distrito");
  // Drop ya tiene lo nuevo: nada que frenar.
  assert.equal(cambiadaEnDrop(antes, nueva, nueva), null);
  // Sin la dirección de antes (cambios viejos), no hay freno.
  assert.equal(cambiadaEnDrop(null, { direccion: "otra cosa" }, nueva), null);
});

