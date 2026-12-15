import assert from "node:assert/strict";
import { test } from "node:test";
import { nombreCampanaTest, requisitosLanzar, urlLanding } from "./por-lanzar";

const base = { videosListos: 8, videosQueNoSirven: 0, landingUrl: "https://kenku.shop/products/x", ofertasConPrecio: 2 };

test("con 8 videos aptos, landing y oferta está listo", () => {
  const r = requisitosLanzar(base);
  assert.equal(r.listo, true);
  assert.deepEqual(r.requisitos.map((x) => x.texto), ["8 videos aptos", "Landing publicada", "2 ofertas"]);
});

test("dice cuántos videos faltan o sobran, y los elegidos que ya no sirven", () => {
  assert.equal(requisitosLanzar({ ...base, videosListos: 5 }).requisitos[0].texto, "5 videos aptos: faltan 2");
  assert.equal(requisitosLanzar({ ...base, videosListos: 11 }).requisitos[0].texto, "11 videos: sobran 1");
  const r = requisitosLanzar({ ...base, videosQueNoSirven: 1 });
  assert.equal(r.listo, false);
  assert.equal(r.requisitos[0].texto, "1 video elegido ya no sirve");
});

test("sin landing o sin oferta no está listo", () => {
  assert.equal(requisitosLanzar({ ...base, landingUrl: null }).listo, false);
  assert.equal(requisitosLanzar({ ...base, ofertasConPrecio: 0 }).requisitos[2].texto, "Sin oferta con precio");
});

test("nombre de la campaña", () => {
  assert.equal(nombreCampanaTest(41, "  Masajeador   de cuello ", "2026-12-15"), "TEST · SEL-0041 Masajeador de cuello · 15 dic");
  assert.equal(nombreCampanaTest(null, "Lámpara", "2026-01-03"), "TEST · Lámpara · 3 ene");
});

test("la landing publicada manda; si no, la página del test", () => {
  assert.equal(urlLanding([{ estado: "lista", shopify: { url: "https://a.shop/x" } }, { estado: "publicada", shopify: { url: "https://b.shop/y" } }], null), "https://b.shop/y");
  assert.equal(urlLanding([{ estado: "borrador", shopify: null }], "https://c.shop/z"), "https://c.shop/z");
  assert.equal(urlLanding([], "javascript:alert(1)"), null);
});
