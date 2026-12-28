import assert from "node:assert/strict";
import test from "node:test";
import { cambiosDeSku, destinoDeSku, skuDeTienda, type Componente, type ProductoNuestro, type VarianteViva } from "./sku-shopify";

const p = (id: string, numero: number, codigo: string, barras: string | null = `200${numero}`, padreId: string | null = null): ProductoNuestro => ({ id, numero, codigo, barras, padreId });
const PRODUCTOS = [p("crema", 9, "CREMA/NIDA"), p("pack", 1200, "PACK/CREMA/NIDA"), p("gel", 12, "GEL/ALOE"), p("combo", 1500, "COMBO/CREMA+GEL"), p("faja", 30, "FAJA"), p("faja-n", 31, "FAJA/NEGRO", null, "faja")];
const COMPONENTES: Componente[] = [
  { comboId: "pack", componenteId: "crema", cantidad: 2 },
  { comboId: "combo", componenteId: "crema", cantidad: 1 },
  { comboId: "combo", componenteId: "gel", cantidad: 1 },
];
const v = (cambio: Partial<VarianteViva>): VarianteViva => ({ varianteId: 1, productoId: 100, nombre: "Crema", sku: null, barras: null, skuMaestroId: "crema", noFisico: false, ...cambio });
const uno = (variante: Partial<VarianteViva>) => cambiosDeSku([v(variante)], PRODUCTOS, COMPONENTES)[0];

test("el SKU de la tienda es el N.º con 4 cifras y nuestro código", () => {
  assert.equal(skuDeTienda({ numero: 9, codigo: " CREMA/NIDA " }), "0009/CREMA/NIDA");
  assert.equal(skuDeTienda({ numero: null, codigo: "X" }), null);
  assert.equal(skuDeTienda({ numero: 3, codigo: "" }), null);
});

test("sin SKU o con el viejo se escribe el nuestro con sus barras; lo que ya está igual no sale", () => {
  assert.deepEqual(uno({}), { varianteId: 1, productoId: 100, nombre: "Crema", skuAntes: null, skuDespues: "0009/CREMA/NIDA", barrasAntes: null, barrasDespues: "2009", revisar: null });
  assert.equal(uno({ sku: "0009/CREMA/NIDA/VIEJO" })?.revisar, null);
  assert.equal(uno({ sku: "CREMA/NIDA" })?.skuDespues, "0009/CREMA/NIDA");
  assert.equal(uno({ sku: "0009/CREMA/NIDA", barras: "2009" }), undefined);
  assert.equal(uno({ sku: "0009/CREMA/NIDA", barras: "999" })?.barrasDespues, "2009");
});

test("sin unir o «no sale de bodega» no se toca", () => {
  assert.equal(uno({ skuMaestroId: null }), undefined);
  assert.equal(uno({ noFisico: true }), undefined);
});

test("un pack del mismo producto lleva el SKU del individual; un combo de productos distintos, el suyo", () => {
  const pack = uno({ skuMaestroId: "pack", sku: "1200/PACK/CREMA/NIDA" });
  assert.equal(pack?.skuDespues, "0009/CREMA/NIDA");
  assert.equal(pack?.revisar, null);
  assert.equal(uno({ skuMaestroId: "combo" })?.skuDespues, "1500/COMBO/CREMA+GEL");
});

test("lo dudoso no se escribe solo", () => {
  assert.match(uno({ sku: "0012/GEL/ALOE" })?.revisar ?? "", /otro producto \(#12\)/);
  assert.match(uno({ sku: "0012/NO/EXISTE" })?.revisar ?? "", /N\.º del SKU actual es de otro producto/);
  assert.match(uno({ sku: "COMBO/CREMA+OTRA" })?.revisar ?? "", /combo de productos distintos/);
  // Una medida con «+» no es un combo.
  assert.equal(uno({ sku: "LENTES/SMART/+3.50" })?.revisar, null);
  // Dos colores de una publicación unidos a un producto sin variantes, cada uno con su SKU.
  const dos = cambiosDeSku([v({ varianteId: 1, sku: "CREMA/AZUL" }), v({ varianteId: 2, sku: "CREMA/ROJA" })], PRODUCTOS, COMPONENTES);
  assert.ok(dos.every((c) => /SKU distinto/.test(c.revisar ?? "")));
  // Dos variantes de la publicación unidas al principal, que aquí tiene variantes.
  const fajas = cambiosDeSku([v({ varianteId: 1, skuMaestroId: "faja" }), v({ varianteId: 2, skuMaestroId: "faja" })], PRODUCTOS, COMPONENTES);
  assert.ok(fajas.every((c) => /tiene variantes/.test(c.revisar ?? "")));
});

test("una variante sin código de barras propio no borra el de Shopify", () => {
  const c = uno({ skuMaestroId: "faja-n", barras: "123" });
  assert.equal(c?.skuDespues, "0030/FAJA/NEGRO");
  assert.equal(c?.barrasDespues, null);
});

test("una variante lleva el N.º de su producto principal y su propio código, no el suyo", () => {
  assert.equal(skuDeTienda({ numero: 31, codigo: "FAJA/NEGRO" }, { numero: 30 }), "0030/FAJA/NEGRO");
  assert.equal(skuDeTienda({ numero: 31, codigo: "FAJA/NEGRO" }, null), "0031/FAJA/NEGRO");
  // Un principal sin N.º no deja la variante sin SKU: usa el suyo.
  assert.equal(skuDeTienda({ numero: 31, codigo: "FAJA/NEGRO" }, { numero: null }), "0031/FAJA/NEGRO");
});

test("Faja Moldeadora de Kenku: el SKU con el N.º de la variante se vuelve a poner con el del principal, sin dudar", () => {
  const productos = [p("panty", 295, "FAJA/MOLDEADORA/PANTY"), p("negro-l", 1491, "FAJA/MOLDEADORA/PANTY/NEGRO/L", null, "panty"), p("beige-l", 1494, "FAJA/MOLDEADORA/PANTY/BEIGE/L", null, "panty")];
  const unidas = [
    v({ varianteId: 1, productoId: 7, skuMaestroId: "negro-l", sku: "1491/FAJA/MOLDEADORA/PANTY/NEGRO/L" }),
    v({ varianteId: 2, productoId: 7, skuMaestroId: "beige-l", sku: "1494/FAJA/MOLDEADORA/PANTY/BEIGE/L" }),
    // Ya con el N.º del principal: no cambia.
    v({ varianteId: 3, productoId: 7, skuMaestroId: "beige-l", sku: "0295/FAJA/MOLDEADORA/PANTY/BEIGE/L" }),
  ];
  const cambios = cambiosDeSku(unidas, productos, []);
  assert.deepEqual(cambios.map((c) => [c.varianteId, c.skuDespues, c.revisar]), [[1, "0295/FAJA/MOLDEADORA/PANTY/NEGRO/L", null], [2, "0295/FAJA/MOLDEADORA/PANTY/BEIGE/L", null]]);
});

test("un pack de dos de una variante lleva el SKU de la variante con el N.º del principal", () => {
  const productos = [p("panty", 295, "FAJA/MOLDEADORA/PANTY"), p("negro-l", 1491, "FAJA/MOLDEADORA/PANTY/NEGRO/L", null, "panty"), p("pack-negro-l", 1600, "PACK/FAJA/MOLDEADORA/PANTY/NEGRO/L", null)];
  const componentes: Componente[] = [{ comboId: "pack-negro-l", componenteId: "negro-l", cantidad: 2 }];
  const [c] = cambiosDeSku([v({ skuMaestroId: "pack-negro-l", sku: null })], productos, componentes);
  assert.equal(c?.skuDespues, "0295/FAJA/MOLDEADORA/PANTY/NEGRO/L");
});

test("un SKU compartido por el pack y el individual: manda el nombre y, si no, el individual", () => {
  const packs = { baseDe: new Map([["pack", "crema"]]), packDe: new Map([["crema", "pack"]]) };
  assert.equal(destinoDeSku(new Set(["crema"]), undefined, packs), "crema");
  assert.equal(destinoDeSku(new Set(["crema", "pack"]), new Set(["pack"]), packs), "pack");
  assert.equal(destinoDeSku(new Set(["crema", "pack"]), undefined, packs), "crema");
  assert.equal(destinoDeSku(new Set(["crema", "gel"]), undefined, packs), undefined);
});

test("un SKU con los mismos caracteres y la barra mal puesta se corrige solo, no se toma por el de otro producto", () => {
  const productos: ProductoNuestro[] = [
    { id: "a", codigo: "7DAYS/GOTAS/HONGOS", numero: 4, barras: "2000000000879", padreId: null },
    { id: "b", codigo: "OTRO/PRODUCTO", numero: 47, barras: null, padreId: null },
  ];
  const v: VarianteViva = { varianteId: 1, productoId: 1, nombre: "Gotas", sku: "00047/DAYS/GOTAS/HONGOS", barras: "2000000000879", skuMaestroId: "a", noFisico: false };
  const [c] = cambiosDeSku([v], productos, []);
  assert.equal(c.skuDespues, "0004/7DAYS/GOTAS/HONGOS");
  assert.equal(c.revisar, null);
});

test("un borrador que se activa con el N.º viejo de su variante se corrige solo; si ese N.º era de otra, lo decide una persona (28 dic 2026)", () => {
  const productos: ProductoNuestro[] = [
    p("corrector", 56, "CORRECTOR/POSTURA"),
    { ...p("m", 56, "CORRECTOR/POSTURA/M", null, "corrector"), numeroPropio: 1380 },
    { ...p("l", 56, "CORRECTOR/POSTURA/L", null, "corrector"), numeroPropio: 1381 },
  ];
  const [bien] = cambiosDeSku([v({ skuMaestroId: "m", sku: "1380/CORRECTOR/POSTURA/M" })], productos, []);
  assert.deepEqual([bien.skuDespues, bien.revisar], ["0056/CORRECTOR/POSTURA/M", null]);
  // El código ya se renombró: el N.º viejo dice de qué variante era.
  const [suya] = cambiosDeSku([v({ skuMaestroId: "m", sku: "1380/CORRECTOR/ERGO/M" })], productos, []);
  assert.equal(suya.revisar, null);
  const [ajena] = cambiosDeSku([v({ skuMaestroId: "m", sku: "1381/CORRECTOR/ERGO/M" })], productos, []);
  assert.match(ajena.revisar ?? "", /es de otro producto/);
});
