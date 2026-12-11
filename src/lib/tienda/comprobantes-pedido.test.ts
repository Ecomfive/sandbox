import assert from "node:assert/strict";
import { test } from "node:test";
import { detectarComprobante, esIdDeArchivo, leerLista, nombreEnShopify, rutaEsTemporalDe, rutaTemporal } from "./comprobantes-pedido";

const bytes = (...b: number[]) => new Uint8Array(b);

test("un comprobante es una foto o un PDF según su contenido, no según su nombre", () => {
  assert.equal(detectarComprobante(new TextEncoder().encode("%PDF-1.7"))?.extension, "pdf");
  assert.equal(detectarComprobante(bytes(0xff, 0xd8, 0xff, 0xe0))?.mime, "image/jpeg");
  assert.equal(detectarComprobante(new TextEncoder().encode("GIF89a")), null);
  assert.equal(detectarComprobante(new TextEncoder().encode("<svg onload=alert(1)>")), null);
});

test("el nombre en Shopify dice el pedido y la hora, sin símbolos, y no se puede adivinar", () => {
  const hora = new Date("2026-12-11T15:04:05Z");
  assert.equal(nombreEnShopify("#148899", "jpg", hora, "ab-cd"), "comprobante-148899-20261211150405-abcd.jpg");
  assert.equal(nombreEnShopify("../#", "pdf", hora, "ab"), "comprobante-pedido-20261211150405-ab.pdf");
  assert.match(nombreEnShopify("#1", "jpg", hora), /^comprobante-1-20261211150405-[0-9a-f]{32}\.jpg$/);
  assert.notEqual(nombreEnShopify("#1", "jpg", hora), nombreEnShopify("#1", "jpg", hora));
});

test("solo se acepta una subida de la carpeta del mismo pedido", () => {
  const orden = "11111111-1111-1111-1111-111111111111";
  const otra = "22222222-2222-2222-2222-222222222222";
  const ruta = rutaTemporal(orden);
  assert.equal(rutaEsTemporalDe(ruta, orden), true);
  assert.equal(rutaEsTemporalDe(ruta, otra), false);
  assert.equal(rutaEsTemporalDe(`${orden}/../${otra}/x`, orden), false);
});

test("el campo del pedido es una lista; un valor raro cuenta como vacío", () => {
  assert.deepEqual(leerLista('["gid://shopify/MediaImage/1"]'), ["gid://shopify/MediaImage/1"]);
  assert.deepEqual(leerLista("no es json"), []);
  assert.deepEqual(leerLista(null), []);
  assert.equal(esIdDeArchivo("gid://shopify/GenericFile/99"), true);
  assert.equal(esIdDeArchivo("gid://shopify/Order/99"), false);
});
