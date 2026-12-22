import { test } from "node:test";
import assert from "node:assert/strict";
import { ETAPAS_COMPRA, VIAS_ENVIO } from "../../app/(app)/compras/def-compras";
import { TIPOS_ENVIO } from "../../app/(app)/filtro-productos/def-filtros";
import { compraLlevaProducto, compraSinTitulo, estadoFiltroSegunEtapa, ETAPAS_COMPRA_APROBADA, nombreDeFiltro, revisarFilasParaPasar, sugeridoDesdeFiltro, viaDesdeFiltro, type FilaParaPasar } from "./desde-filtro";

const SKU = "01a1364c-e3a9-756d-ab58-433660420bfb";

test("sugeridoDesdeFiltro: producto, cantidad y costo cuando están", () => {
  assert.deepEqual(sugeridoDesdeFiltro({ sku_maestro_id: SKU, qty_producto: 1008, precio_unitario: "7.35" }), { skuId: SKU, cantidad: 1008, costo: 7.35, via: null });
});

test("sugeridoDesdeFiltro: sin cantidad ni precio deja los campos vacíos", () => {
  assert.deepEqual(sugeridoDesdeFiltro({ sku_maestro_id: SKU, qty_producto: null, precio_unitario: null }), { skuId: SKU, cantidad: 0, costo: null, via: null });
  assert.deepEqual(sugeridoDesdeFiltro({ sku_maestro_id: SKU, qty_producto: 0, precio_unitario: 0 }), { skuId: SKU, cantidad: 0, costo: null, via: null });
});

test("sugeridoDesdeFiltro: sin producto elegido no hay compra que abrir", () => {
  assert.equal(sugeridoDesdeFiltro({ sku_maestro_id: null, qty_producto: 10, precio_unitario: 1 }), null);
  assert.equal(sugeridoDesdeFiltro({ sku_maestro_id: "no-es-uuid", qty_producto: 10, precio_unitario: 1 }), null);
});

test("nombreDeFiltro: el del producto vinculado; el texto viejo solo sin producto", () => {
  assert.equal(nombreDeFiltro({ nombre: "faja vieja", skus_maestros: { nombre: "Faja Moldeadora" } }), "Faja Moldeadora");
  assert.equal(nombreDeFiltro({ nombre: "faja vieja", skus_maestros: [{ nombre: "Faja Moldeadora" }] }), "Faja Moldeadora");
  assert.equal(nombreDeFiltro({ nombre: "faja vieja", skus_maestros: null }), "faja vieja");
  assert.equal(nombreDeFiltro({ nombre: "faja vieja", skus_maestros: [] }), "faja vieja");
});

test("compraSinTitulo: no pisa un nombre que alguien le puso a la compra", () => {
  assert.equal(compraSinTitulo({ nombre: "ECOM01-0700", codigo: "ECOM01-0700" }), true);
  assert.equal(compraSinTitulo({ nombre: "Orden de compra", codigo: null }), true);
  assert.equal(compraSinTitulo({ nombre: "Pedido especial", codigo: "ECOM01-0700" }), false);
});

test("compraLlevaProducto: el producto o una de sus variantes", () => {
  assert.equal(compraLlevaProducto(SKU, [], [SKU]), true);
  assert.equal(compraLlevaProducto(SKU, ["v1"], [null, "v1"]), true);
  assert.equal(compraLlevaProducto(SKU, ["v1"], ["otro"]), false);
  assert.equal(compraLlevaProducto(SKU, [], []), false);
});

test("viaDesdeFiltro: cada Tipo de Envío de Filtro tiene su vía en Compras", () => {
  for (const t of TIPOS_ENVIO) assert.ok(VIAS_ENVIO.some((v) => v.valor === viaDesdeFiltro(t.valor)), t.valor);
  assert.equal(viaDesdeFiltro("aereo"), "aire");
  assert.equal(viaDesdeFiltro("maritimo"), "mar");
  assert.equal(viaDesdeFiltro(null), null);
});

test("estadoFiltroSegunEtapa: Aprobado solo desde En Producción", () => {
  for (const e of ["cotizar", "enviado_cotizacion", "cotizado", "backlog", "descartado", null]) assert.equal(estadoFiltroSegunEtapa(e), "enviado_cotizacion");
  for (const e of ["produccion", "tracking", "llegada_puerto_lote_1", "en_bodega", "completado"]) assert.equal(estadoFiltroSegunEtapa(e), "aprobado");
  // Todas las etapas entre En Producción y Completado cuentan: una etapa nueva en medio no se queda fuera.
  const todas = ETAPAS_COMPRA.map((e) => e.valor as string);
  assert.deepEqual(ETAPAS_COMPRA_APROBADA, todas.slice(todas.indexOf("produccion"), todas.indexOf("completado") + 1));
});

const fila = (cambios: Partial<FilaParaPasar>): FilaParaPasar => ({
  id: "f1",
  nombre: "Faja",
  estadoRegistro: "cotizar",
  skuId: SKU,
  cantidad: 300,
  compraCodigo: null,
  tieneCompra: false,
  producto: { codigo: "ECO-1", clase: "fisico", tipo: "simple", conVariantes: false },
  compraAbierta: null,
  ...cambios,
});
const producto = (cambios: Partial<NonNullable<FilaParaPasar["producto"]>>) => ({ codigo: "ECO-1", clase: "fisico", tipo: "simple", conVariantes: false, ...cambios });

test("revisarFilasParaPasar: pasa la fila completa; en Test pasa y se activa", () => {
  assert.deepEqual(revisarFilasParaPasar([fila({})]), [{ id: "f1", nombre: "Faja", motivo: null, activar: false }]);
  assert.deepEqual(revisarFilasParaPasar([fila({ producto: producto({ clase: "test" }), cantidad: "500" })]), [{ id: "f1", nombre: "Faja", motivo: null, activar: true }]);
});

test("revisarFilasParaPasar: dice por qué no pasa cada una", () => {
  const motivo = (c: Partial<FilaParaPasar>) => revisarFilasParaPasar([fila(c)])[0].motivo ?? "";
  assert.match(motivo({ skuId: null, producto: null }), /producto vinculado/);
  assert.match(motivo({ cantidad: null }), /cantidad/);
  assert.match(motivo({ cantidad: 0 }), /cantidad/);
  assert.match(motivo({ cantidad: 1.5 }), /cantidad/);
  assert.match(motivo({ tieneCompra: true, compraCodigo: "ECOM01-0500" }), /ECOM01-0500/);
  assert.match(motivo({ estadoRegistro: "aprobado" }), /Aprobado/);
  assert.match(motivo({ estadoRegistro: "descartado" }), /Descartado/);
  assert.match(motivo({ producto: producto({ tipo: "combo" }) }), /compuesto/);
  assert.match(motivo({ producto: producto({ conVariantes: true }) }), /variante/);
  assert.match(motivo({ producto: producto({ clase: "descontinuado" }) }), /Descontinuado/);
  assert.match(motivo({ compraAbierta: "ECOM01-0499" }), /ECOM01-0499/);
});

test("revisarFilasParaPasar: el mismo producto dos veces crea una sola compra", () => {
  const r = revisarFilasParaPasar([fila({ cantidad: null }), fila({ id: "f2" }), fila({ id: "f3" })]);
  assert.match(r[0].motivo ?? "", /cantidad/);
  assert.equal(r[1].motivo, null);
  assert.match(r[2].motivo ?? "", /repetido/);
});
