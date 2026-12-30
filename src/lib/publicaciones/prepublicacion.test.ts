import assert from "node:assert/strict";
import { test } from "node:test";
import { ETAPAS_EN_MARCHA } from "@/lib/compras/en-camino";
import { contadorFotos, costoMercancia, destinoEntra, estadoDe, faltantesDe, lugarDeCompra, margenBajo, redondearPrecio, resultadoDe, sugerirPrecio, textoParaPublicar } from "./prepublicacion";

test("destinos: solo quedan fuera insumos, oficina, exclusivos y tiendas", () => {
  for (const d of ["Dropi", "Plataformas", "Mixto", "Ecomfive 🇵🇦", "Ecomfive 🇨🇷"]) assert.equal(destinoEntra([d], "dropi"), true, d);
  for (const d of ["Insumos", "Oficina", "Exclusivo", "Kenku", "Oferfy", "Nuvo", "ClickSy", "ClickSi", "Tiendas"]) assert.equal(destinoEntra([d], "dropi"), false, d);
  assert.equal(destinoEntra([], "dropi"), true);
  assert.equal(destinoEntra(null, "effi"), true);
  // Con varios destinos basta uno que vaya a plataformas; «Exclusivo» manda siempre.
  assert.equal(destinoEntra(["Kenku", "Ecomfive 🇵🇦"], "dropi"), true);
  assert.equal(destinoEntra(["Exclusivo", "Ecomfive 🇵🇦"], "dropi"), false);
});

test("un destino que nombra una plataforma entra solo en ella", () => {
  assert.equal(destinoEntra(["DropLatam"], "droplatam"), true);
  assert.equal(destinoEntra(["DropLatam"], "dropi"), false);
  assert.equal(destinoEntra(["Dropi"], "effi"), false);
  assert.equal(destinoEntra(["Dropi", "Mixto"], "effi"), true);
});

test("lugar de una compra por su etapa", () => {
  const l = (e: string, d: string | null = null) => lugarDeCompra(e, d, "2026-12-30", ETAPAS_EN_MARCHA);
  assert.equal(l("tracking"), "en_camino");
  assert.equal(l("arribo_mercancia"), "en_camino");
  assert.equal(l("en_bodega"), "en_bodega");
  assert.equal(l("completado", "2026-12-01T10:00:00Z"), "en_bodega");
  assert.equal(l("completado", "2026-10-01T10:00:00Z"), null);
  assert.equal(l("completado"), null);
  assert.equal(l("cotizar"), null);
  assert.equal(l("descartado"), null);
});

test("costo de mercancía: costo real + 20 % siempre, en la moneda de la plataforma", () => {
  assert.equal(costoMercancia(2, "USD", {}), 2.4);
  assert.equal(costoMercancia(2, "CRC", { CRC: 500 }), 1200);
  assert.equal(costoMercancia(2, "CRC", {}), null);
  assert.equal(costoMercancia(null, "USD", {}), null);
  assert.equal(costoMercancia(0, "USD", {}), null);
});

test("precio sugerido con y sin competencia, siempre con el margen mínimo", () => {
  const base = { costo: 2.4, fulfillment: 1.5, margenMinimo: 0.3, moneda: "USD" };
  // (2,40 + 1,50) ÷ 0,40 = 9,75 → 9,99 (61 %).
  assert.deepEqual(sugerirPrecio({ ...base, competidor: null }), { precio: 9.99, motivo: "sin_competencia" });
  assert.deepEqual(sugerirPrecio({ ...base, competidor: 7.5 }), { precio: 7.5, motivo: "iguala" });
  const baja = sugerirPrecio({ ...base, competidor: 5 })!;
  assert.equal(baja.motivo, "competencia_baja");
  assert.equal(margenBajo(resultadoDe(baja.precio, 2.4, 1.5)!.margen, 0.3), false);
  assert.equal(sugerirPrecio({ ...base, costo: null, competidor: 5 }), null);
  // Un 60 % exacto en un entero no se queda por debajo.
  assert.equal(sugerirPrecio({ costo: 4, fulfillment: 0, competidor: null, margenMinimo: 0.3, moneda: "USD" })!.precio, 10.99);
  const cr = sugerirPrecio({ costo: 1200, fulfillment: 840, competidor: null, margenMinimo: 0.3, moneda: "CRC" })!;
  assert.equal(cr.precio, 5100);
});

test("redondeo hacia arriba según la moneda", () => {
  assert.equal(redondearPrecio(5.5712, "USD"), 5.58);
  assert.equal(redondearPrecio(5.57, "USD"), 5.57);
  assert.equal(redondearPrecio(2914.3, "CRC"), 2920);
  assert.equal(redondearPrecio(101.2, "MXN"), 102);
});

test("margen bajo: por debajo del 30 %", () => {
  assert.equal(margenBajo(0.299, 0.3), true);
  assert.equal(margenBajo(0.3, 0.3), false);
  assert.equal(margenBajo(0.29996, 0.3), false);
  assert.equal(margenBajo(null, 0.3), false);
});

test("estados y lo que falta", () => {
  assert.equal(estadoDe({ lugar: "en_camino", aprobado: false, publicado: false }), "por_aprobar");
  assert.equal(estadoDe({ lugar: "en_camino", aprobado: true, publicado: false }), "aprobado");
  assert.equal(estadoDe({ lugar: "en_bodega", aprobado: false, publicado: false }), "bodega");
  assert.equal(estadoDe({ lugar: "en_bodega", aprobado: true, publicado: true }), "publicado");
  assert.deepEqual(faltantesDe({ lugar: "en_camino", aprobado: false, fotos: 1, faltanDatos: 2 }), ["precio", "fotos", "datos", "llegada"]);
  assert.deepEqual(faltantesDe({ lugar: "en_bodega", aprobado: true, fotos: 3, faltanDatos: 0 }), []);
  assert.deepEqual(contadorFotos(1), { texto: "1/3", completo: false });
  assert.deepEqual(contadorFotos(4), { texto: "4/3", completo: true });
});

test("el texto para publicar a mano lleva solo lo que hay", () => {
  const t = textoParaPublicar({ nombre: "Magnesium 60 Cap", sku: "MAG/60", precio: "₡5 100", precioSugerido: "₡5 100", categorias: [], peso: null, largo: 1, ancho: 2, alto: null, descripcion: "", fotos: ["https://x/1.jpg"] });
  assert.equal(t, "Nombre: Magnesium 60 Cap\nSKU: MAG/60\nPrecio de venta: ₡5 100\nPrecio sugerido: ₡5 100\n\nFotos:\nhttps://x/1.jpg");
});
