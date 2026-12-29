import assert from "node:assert/strict";
import { test } from "node:test";
import { CAMPOS_PRODUCTO_LILIBOT, nombreDeCampoLilibot, precioDeCampoLilibot } from "./productos";

test("el precio con su promoción, entre «Precio:» y los guiones bajos", () => {
  const p = precioDeCampoLilibot("💪 Nombre del producto: Turkesterone™ Un suplemento premium. Precio: 39.189,00 bs Promoción: 2 por 67.193,46 bs y 3 por 89.597,82 bs ________________________________________ 📋 Descripción completa: …");
  assert.equal(p?.bloque, "Precio: 39.189,00 bs Promoción: 2 por 67.193,46 bs y 3 por 89.597,82 bs");
  assert.equal(p?.precio, "39.189,00");
});

test("las formas raras que hay en los campos (2x1, comas, espacio de más, 💲)", () => {
  assert.equal(precioDeCampoLilibot("… Precio: oferta 2x1 por tan solo 44.789.00 bs ________ 📋")?.precio, "44.789.00");
  assert.equal(precioDeCampoLilibot("… Precio: Oferta 2x1 37,789,00 Bs Promoción: 4 por 64,800,58 Bs ________")?.precio, "37,789,00");
  assert.equal(precioDeCampoLilibot("… 💲 Precio: 33.589, 00Bs Promoción: 2 por 50.390,22 Bs promoción: 3 por 67.191,44 ________")?.precio, "33.589,00");
  assert.equal(precioDeCampoLilibot("… Precio: Oferta 2x1 por 44.789,00bs ________")?.precio, "44.789,00");
});

test("un campo sin línea de guiones bajos corta el precio donde empieza la descripción (Producto 11)", () => {
  const p = precioDeCampoLilibot("📏 Nombre del producto: Metro Láser 3 en 1 Herramienta multifuncional. Precio: 35.690,00Bs Descripción completa: El Metro Láser 3 en 1 combina tres funciones esenciales en un solo dispositivo compacto.");
  assert.equal(p?.bloque, "Precio: 35.690,00Bs");
  assert.equal(p?.precio, "35.690,00");
});

test("si no se sabe dónde termina el precio, no se adivina", () => {
  assert.equal(precioDeCampoLilibot("Precio: 10.000,00 bs " + "y más texto sin fin ".repeat(30)), null);
});

test("un texto sin precio no inventa nada", () => {
  assert.equal(precioDeCampoLilibot("Cuentas bancarias y pago móvil"), null);
  assert.equal(precioDeCampoLilibot(null), null);
});

test("el nombre del producto", () => {
  assert.equal(nombreDeCampoLilibot("🌿 Nombre del producto: Suplemento Detox Intestinal Candida Cleanse™ Un suplemento especializado con extractos herbales"), "Suplemento Detox Intestinal Candida Cleanse™");
  assert.equal(nombreDeCampoLilibot("🩸🌿⚖️ Blood Sugar | ¡Complejo natural de triple potencia! Un suplemento avanzado con canela"), "Blood Sugar | ¡Complejo natural de triple potencia!");
});

test("nombres de campos reales de Oferta VE: conserva el «+» y corta la descripción", () => {
  assert.equal(nombreDeCampoLilibot("🌱 Nombre del producto: Complejo Natural de NAD+ ⚡🧬 Suplemento premium que promueve la producción natural"), "Complejo Natural de NAD+");
  assert.equal(nombreDeCampoLilibot("✨ Nombre del producto: Potenciador de Óxido Nítrico El suplemento definitivo para quienes desean más fuerza"), "Potenciador de Óxido Nítrico");
  assert.equal(nombreDeCampoLilibot("🦵🐝 Nombre del producto: Spray Varicox ¡Alivio y frescura para unas piernas más ligeras!"), "Spray Varicox");
  assert.equal(nombreDeCampoLilibot("💪 Nombre del producto: PerfectX™ Terapia Articular y Muscular\nAlivio profundo para articulaciones"), "PerfectX™ Terapia Articular y Muscular");
});

test("son 24 campos, del 1 al 25 sin el 10, y ningún número se repite", () => {
  const numeros = Object.keys(CAMPOS_PRODUCTO_LILIBOT).map(Number);
  assert.equal(numeros.length, 24);
  assert.equal(numeros.includes(10), false);
  assert.equal(new Set(Object.values(CAMPOS_PRODUCTO_LILIBOT)).size, 24);
});
