import { test } from "node:test";
import assert from "node:assert/strict";
import { costoDetalleEn, costoEn, type CatalogoCostos } from "@/lib/finanzas/hoja-costos";
import { armarMapaPublicaciones, costearOrden, costearProducto, costosPorMes, esEnvioPrioritario, finDeMes, leerFilasLineasMes, peorEstado, productoDeDropi, type ContextoCostos } from "./costos-pedidos";

// Dos productos simples, un pack x3 del primero y un combo A+B. Compras: crema 1,10 (ene) y 1,50 (sep 20); serum 4,00 (ene).
const cat: CatalogoCostos = {
  compras: new Map([
    ["crema", [{ llegada: "2026-01-10", costo: 1.1, compra: "C-1" }, { llegada: "2026-09-20", costo: 1.5, compra: "C-9" }]],
    ["serum", [{ llegada: "2026-01-10", costo: 4, compra: "C-2" }]],
  ]),
  componentes: new Map([
    ["pack3", [{ componente: "crema", cantidad: 3 }]],
    ["combo", [{ componente: "crema", cantidad: 1 }, { componente: "serum", cantidad: 1 }]],
  ]),
  padre: new Map(),
  variantes: new Map(),
};

const mapa = armarMapaPublicaciones([
  { id: "p1", numero: 1, nombre: "Crema", dropi_id: "100", sku_maestro_id: "crema", estado_publicacion: "activo" },
  { id: "p2", numero: 2, nombre: "Crema (repetida)", dropi_id: "100", sku_maestro_id: "crema", estado_publicacion: "archivado" },
  { id: "p3", numero: 3, nombre: "Pack x3", dropi_id: "101", sku_maestro_id: "pack3", estado_publicacion: "activo" },
  { id: "p4", numero: 4, nombre: "Combo", dropi_id: "102-103", sku_maestro_id: "combo", estado_publicacion: "activo" },
  { id: "p5", numero: 5, nombre: "Sin producto", dropi_id: "104", sku_maestro_id: null, estado_publicacion: "activo" },
  { id: "p6", numero: 6, nombre: "Mismo ID, otro producto A", dropi_id: "105", sku_maestro_id: "crema", estado_publicacion: "activo" },
  { id: "p7", numero: 7, nombre: "Mismo ID, otro producto B", dropi_id: "105", sku_maestro_id: "serum", estado_publicacion: "activo" },
  { id: "p8", numero: 8, nombre: "Sin compra", dropi_id: "106", sku_maestro_id: "sinCompra", estado_publicacion: "activo" },
]);
const ctx: ContextoCostos = { mapa, cat };

test("finDeMes: último día del mes, también en febrero bisiesto y diciembre", () => {
  assert.equal(finDeMes("2026-09-15"), "2026-09-30");
  assert.equal(finDeMes("2028-02-03"), "2028-02-29");
  assert.equal(finDeMes("2026-12-01"), "2026-12-31");
});

test("el envío prioritario es el ID 6980, nunca el nombre (8295, Carillas, llegó con su nombre cruzado)", () => {
  assert.equal(esEnvioPrioritario(6980, "ENVÍO PRIORITARIO"), true);
  assert.equal(esEnvioPrioritario(6980, "CARILLAS DENTALES SNAPON SMILE"), true);
  assert.equal(esEnvioPrioritario(8295, "ENVÍO PRIORITARIO"), false);
  // Sin ID en la línea, decide el nombre.
  assert.equal(esEnvioPrioritario(null, "Envio prioritario"), true);
  assert.equal(esEnvioPrioritario(null, "Crema envío estándar"), false);
  assert.equal(esEnvioPrioritario(null, null), false);
});

test("el mapa reparte «7231-7679» en dos IDs y junta las publicaciones repetidas", () => {
  assert.equal(mapa.get(102)?.[0].id, "p4");
  assert.equal(mapa.get(103)?.[0].id, "p4");
  assert.equal(mapa.get(100)?.length, 2);
});

test("productoDeDropi: repetida con el mismo producto vale; sin publicación, sin producto y productos distintos quedan por revisar", () => {
  const ok = productoDeDropi(mapa, 100);
  assert.ok(ok.ok && ok.skuId === "crema");
  // De las repetidas se muestra la activa.
  assert.equal(ok.publicacion?.id, "p1");
  const sinPub = productoDeDropi(mapa, 999);
  assert.ok(!sinPub.ok && /no está en Gestión de IDs/.test(sinPub.motivo));
  const sinSku = productoDeDropi(mapa, 104);
  assert.ok(!sinSku.ok && /no tiene producto vinculado/.test(sinSku.motivo));
  const choque = productoDeDropi(mapa, 105);
  assert.ok(!choque.ok && /productos distintos/.test(choque.motivo));
  assert.ok(!productoDeDropi(mapa, null).ok);
});

test("costo: la última compra llegada en el mes de la orden o antes", () => {
  // Una orden del 5 de septiembre: la compra del 20 de septiembre llegó en ese mes, así que ya vale.
  assert.equal(costearProducto(ctx, 100, "Crema", "2026-09-05", null).costoUnitario, 1.5);
  // Una de agosto todavía usa la de enero.
  const ago = costearProducto(ctx, 100, "Crema", "2026-08-31", null);
  assert.equal(ago.costoUnitario, 1.1);
  assert.equal(ago.usadas[0].compra, "C-1");
});

test("pack = N × costo; combo = suma de sus productos", () => {
  assert.equal(costearProducto(ctx, 101, "Pack x3", "2026-08-10", null).costoUnitario, 3.3);
  assert.equal(costearProducto(ctx, 102, "Combo", "2026-08-10", null).costoUnitario, 5.1);
  // El pack usa 3 unidades de la crema en su detalle.
  assert.equal(costearProducto(ctx, 101, "Pack x3", "2026-08-10", null).usadas[0].cantidad, 3);
});

test("el detalle da el mismo costo que costoEn", () => {
  for (const sku of ["crema", "serum", "pack3", "combo", "sinCompra"]) for (const f of ["2026-01-05", "2026-02-01", "2026-09-30"]) assert.equal(costoDetalleEn(cat, sku, f)?.costo ?? null, costoEn(cat, sku, f));
});

test("envío prioritario cuesta el valor de su línea", () => {
  const c = costearProducto(ctx, 6980, "ENVÍO PRIORITARIO", "2026-09-05", 0.2);
  assert.equal(c.estado, "relacionado");
  assert.equal(c.costoUnitario, 0.2);
  assert.equal(c.esEnvio, true);
  assert.equal(costearProducto(ctx, 6980, "ENVÍO PRIORITARIO", "2026-09-05", null).estado, "sin_costo");
});

test("producto sin compra: sin costo; sin vínculo: por revisar", () => {
  assert.equal(costearProducto(ctx, 106, "X", "2026-09-05", null).estado, "sin_costo");
  assert.equal(costearProducto(ctx, 999, "X", "2026-09-05", null).estado, "por_revisar");
});

test("orden: suma las líneas por sus unidades; si una falla no inventa el total", () => {
  const ok = costearOrden(ctx, [{ dropiProductoId: 100, nombre: "Crema", cantidad: 2, precio: null }, { dropiProductoId: 6980, nombre: "ENVÍO PRIORITARIO", cantidad: 1, precio: 0.2 }], "2026-08-10");
  assert.equal(ok.estado, "relacionado");
  assert.equal(ok.costo, 2.4);
  const mal = costearOrden(ctx, [{ dropiProductoId: 100, nombre: "Crema", cantidad: 1, precio: null }, { dropiProductoId: 999, nombre: "?", cantidad: 1, precio: null }], "2026-08-10");
  assert.equal(mal.estado, "por_revisar");
  assert.equal(mal.costo, null);
  assert.equal(mal.costoParcial, 1.1);
  assert.equal(costearOrden(ctx, [], "2026-08-10").estado, "por_revisar");
});

test("peorEstado: por revisar manda, luego sin costo", () => {
  assert.equal(peorEstado(["relacionado", "sin_costo"]), "sin_costo");
  assert.equal(peorEstado(["sin_costo", "por_revisar", "relacionado"]), "por_revisar");
  assert.equal(peorEstado(["relacionado"]), "relacionado");
});

test("costosPorMes: coste de los relacionados, lo demás aparte y las órdenes sin detalle contadas", () => {
  const filas = leerFilasLineasMes([
    { periodo: "2026-09-01", dropi_producto_id: 100, nombre: "Crema", ordenes: 10, unidades: 12, valor_lineas: 0 },
    { periodo: "2026-09-01", dropi_producto_id: 101, nombre: "Pack x3", ordenes: 2, unidades: 2, valor_lineas: 0 },
    { periodo: "2026-09-01", dropi_producto_id: 6980, nombre: "ENVÍO PRIORITARIO", ordenes: 3, unidades: 3, valor_lineas: "0.6" },
    { periodo: "2026-09-01", dropi_producto_id: 999, nombre: "Sin publicación", ordenes: 4, unidades: 5, valor_lineas: 0 },
    { periodo: "2026-09-01", dropi_producto_id: null, nombre: null, ordenes: 7, unidades: 0, valor_lineas: 0 },
  ]);
  const [sep] = costosPorMes(filas, ctx);
  // Septiembre: la compra del 20 ya vale (1,50): 12 × 1,50 + 2 × 4,50 + 3 × 0,20.
  assert.equal(sep.coste, 18 + 9 + 0.6);
  assert.equal(sep.ordenesSinDetalle, 7);
  assert.equal(sep.unidadesSinCosto, 5);
  assert.equal(sep.productos.length, 4);
  assert.equal(sep.productos.find((p) => p.dropiId === 999)?.estado, "por_revisar");
  assert.equal(sep.productos[0].dropiId, 100);
});

test("una publicación de varias unidades (un pack con el producto simple) cuesta N veces el producto", () => {
  const conPack = armarMapaPublicaciones([
    { id: "u1", numero: 1, nombre: "Crema", dropi_id: "200", sku_maestro_id: "crema", estado_publicacion: "activo" },
    { id: "u2", numero: 2, nombre: "Crema pack 2", dropi_id: "201", sku_maestro_id: "crema", estado_publicacion: "activo", unidades_publicacion: 2 },
    { id: "u3", numero: 3, nombre: "Crema con dato raro", dropi_id: "202", sku_maestro_id: "crema", estado_publicacion: "activo", unidades_publicacion: 0 },
  ]);
  const c = { mapa: conPack, cat };
  assert.equal(costearProducto(c, 200, "Crema", "2026-09-10", null).costoUnitario, 1.5);
  assert.equal(costearProducto(c, 201, "Crema pack 2", "2026-09-10", null).costoUnitario, 3);
  // Un dato raro (0, vacío) vale 1: nunca deja el costo en cero.
  assert.equal(costearProducto(c, 202, "Crema", "2026-09-10", null).costoUnitario, 1.5);
  // Y la orden de 3 packs cuesta 3 × 2 × el producto.
  assert.equal(costearOrden(c, [{ dropiProductoId: 201, nombre: "Crema pack 2", cantidad: 3, precio: 18.49 }], "2026-09-10").costo, 9);
});
