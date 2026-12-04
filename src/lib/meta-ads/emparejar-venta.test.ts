import assert from "node:assert/strict";
import test from "node:test";
import { agruparVentas, grupoDeCampana, paginaDeProducto, palabrasDeVenta, skuDeShopify, type LineaDeGrupo, type SkuSistema } from "./emparejar-venta";

const sistema = new Map<string, SkuSistema>([["ultra", { id: "ultra", nombre: "Shilajit Ultra Verde", codigo: "SHILAJIT/ULTRA/VERDE", numero: 165 }]]);
const l = (producto: string, base: string | null, skuTienda: string | null = null): LineaDeGrupo => ({ producto, base, skuTienda });
const lineas = [
  ...Array.from({ length: 9 }, () => l("Shilajit Ultra", "ultra", "SHILAJIT-ULTRA")),
  l("Shilajit Ultra", null),
  ...Array.from({ length: 5 }, () => l("Gomitas de Shilajit 100% Puro", "gomitas", "GOMITAS-SHILAJIT")),
  l("Complejo de Colágeno 5 en 1", "colageno"),
  l("Complejo B en Gotas | B12+B6", "complejob", "0190/VITAMINA/LIQUIDA/B12"),
  l("Creatina Monohidratada para Mujeres | Old", "creatina"),
  l("Tratamiento Tensor Instantáneo | Borra los Signos", "tensor", "PETER.THOMAS"),
  l("Spray Retardante JJL BRO", "jjl"),
];
const { grupos, claveDe } = agruparVentas(lineas, sistema);
const de = (nombre: string, pagina: string | null = null) => grupoDeCampana(nombre, pagina, grupos)?.clave ?? null;

test("varias campañas del mismo producto lo encuentran todas, y la línea sin unir va con las de su nombre", () => {
  assert.equal(claveDe(l("Shilajit Ultra", null)), "ultra");
  assert.equal(de("SHILAJIT ULTRA", "shilajit ultra"), "ultra");
  assert.equal(de("SHILAJIT", "shilajit ultra"), "ultra");
  assert.equal(de("EO SHILAJIT GOMITAS"), "gomitas");
  assert.equal(de("SHILAJIT GOMITAS", "shilajit ultra"), "gomitas");
});

test("una letra suelta distingue el producto, y los nombres cortos o la página ayudan", () => {
  assert.equal(de("COMPLEJO B", "complejo b gotas"), "complejob");
  assert.equal(de("CREATINA MUJERES", "creatina mujeres old school"), "creatina");
  assert.equal(de("TENSOR INSTANTANEO DE OJOS", "tensor instantaneo peter thomas roth"), "tensor");
  assert.equal(de("JJL BRO", "jjl bro"), "jjl");
  assert.equal(de("RELIEVE SCIATICA", "relieve sciatica"), null);
});

test("el SKU de Shopify dice el producto por su correlativo o su código", () => {
  const porNumero = new Map([[165, "ultra"]]);
  const porCodigo = new Map([["shilajit/ultra/verde", "ultra"]]);
  assert.equal(skuDeShopify("0165/SHILAJIT/ULTRA/VERDE", porNumero, porCodigo), "ultra");
  assert.equal(skuDeShopify("SHILAJIT/ULTRA/VERDE", new Map(), porCodigo), "ultra");
  assert.equal(skuDeShopify("SHILAJIT-ULTRA", porNumero, porCodigo), null);
  assert.deepEqual(palabrasDeVenta("0165/EO SHILAJIT 8EN1"), ["shilajit", "8en1"]);
  assert.equal(paginaDeProducto("https://tienda.com/products/shilajit-ultra?x=1"), "shilajit ultra");
});
