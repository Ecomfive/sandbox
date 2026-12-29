import assert from "node:assert/strict";
import { test } from "node:test";
import { conjuntosTest, nombreCampanaTest, requisitosLanzar, urlLanding } from "./por-lanzar";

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

test("nombre de la campaña como la del equipo", () => {
  assert.equal(nombreCampanaTest("  Masajeador   de cuello ", "pa", 7, "Luis Pérez"), "Masajeador de cuello| ALL PA | CBO TEST | V1 AL V7| LUIS");
  assert.equal(nombreCampanaTest("Lámpara", "CR", 10, null), "Lámpara| ALL CR | CBO TEST | V1 AL V10");
});

test("6 conjuntos: 5 con intereses y 1 libre", () => {
  const c = conjuntosTest();
  assert.equal(c.length, 6);
  assert.equal(c.filter((x) => x.intereses).length, 5);
  assert.deepEqual(c.at(-1), { nombre: "LIBRE", intereses: false });
});

test("la página de donde salió el producto no es la landing", () => {
  const tw = "https://app.tuwinner.com/dashboard/winners?active=true&country=GT&dailySells=true";
  assert.equal(urlLanding([], tw), null);
  assert.equal(urlLanding([], "https://detail.1688.com/offer/1.html"), null);
  assert.equal(urlLanding([], "https://otra-tienda.com/p/1", "https://otra-tienda.com/p/1"), null);
  assert.equal(urlLanding([], "https://oferfystore.com/products/x", tw), "https://oferfystore.com/products/x");
  assert.equal(urlLanding([{ estado: "publicada", shopify: { url: "https://oferfystore.com/products/x" } }], tw, tw), "https://oferfystore.com/products/x");
});

test("la landing publicada manda; si no, la página del test", () => {
  assert.equal(urlLanding([{ estado: "lista", shopify: { url: "https://a.shop/x" } }, { estado: "publicada", shopify: { url: "https://b.shop/y" } }], null), "https://b.shop/y");
  assert.equal(urlLanding([{ estado: "borrador", shopify: null }], "https://c.shop/z"), "https://c.shop/z");
  assert.equal(urlLanding([], "javascript:alert(1)"), null);
});
