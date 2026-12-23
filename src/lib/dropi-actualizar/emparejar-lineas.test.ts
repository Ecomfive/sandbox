import { test } from "node:test";
import assert from "node:assert/strict";
import { emparejarPorId, renumerarComoGuardadas, type LineaGuardada } from "./emparejar-lineas";
import { filasDeDetalle, ponerNombres } from "./detalle-ordenes";

const guardada = (linea: number, id: number, nombre: string, extra: Partial<LineaGuardada> = {}): LineaGuardada => ({ linea, dropi_producto_id: id, variacion_id: null, nombre, sku_dropi: nombre, precio: 1, cantidad_leida: false, ...extra });

test("la orden 507990: el detalle viene al revés del listado y cada nombre queda con su ID", () => {
  const listado = [guardada(1, 8559, "Rodillera", { variacion_id: 6335, precio: 4.99 }), guardada(2, 8980, "MultiCollagen", { precio: 9.99 })];
  const { lineas } = filasDeDetalle("pa", [{ id: 507990, ganancia: 1, flete: 1, descuento: 0, lineas: [{ product_id: 8980, variation_id: null, quantity: 6, precio_proveedor: 9.99 }, { product_id: 8559, variation_id: 6335, quantity: 1, precio_proveedor: 4.99 }] }]);
  const r = ponerNombres(lineas, new Map([["507990", listado]]));
  assert.deepEqual(r.map((l) => [l.linea, l.dropi_producto_id, l.nombre, l.cantidad, l.precio]), [[1, 8980, "MultiCollagen", 6, 9.99], [2, 8559, "Rodillera", 1, 4.99]]);
});

test("un producto del detalle que no estaba en el listado queda sin nombre, nunca con el de otro", () => {
  const { lineas } = filasDeDetalle("pa", [{ id: 1, ganancia: null, flete: null, descuento: null, lineas: [{ product_id: 10, variation_id: null, quantity: 1, precio_proveedor: 1 }, { product_id: 30, variation_id: null, quantity: 1, precio_proveedor: 1 }] }]);
  const r = ponerNombres(lineas, new Map([["1", [guardada(1, 20, "Otro"), guardada(2, 10, "Diez")]]]));
  assert.deepEqual(r.map((l) => l.nombre), ["Diez", null]);
});

test("dos líneas del mismo producto se distinguen por la variación, y cada una se usa una vez", () => {
  const a = [{ dropi_producto_id: 5, variacion_id: 2 }, { dropi_producto_id: 5, variacion_id: 1 }, { dropi_producto_id: 5, variacion_id: 9 }];
  const b = [guardada(1, 5, "uno", { variacion_id: 1 }), guardada(2, 5, "dos", { variacion_id: 2 }), guardada(3, 5, "tres", { variacion_id: 3 })];
  assert.deepEqual(emparejarPorId(a, b).map((x) => x?.nombre), ["dos", "uno", "tres"]);
  assert.deepEqual(emparejarPorId([{ dropi_producto_id: null, variacion_id: null }], [{ dropi_producto_id: null, variacion_id: null }]), [null]);
});

test("el listado de una orden ya leída toma los números de línea guardados; con otros productos no se escribe", () => {
  const guardadas = [guardada(1, 8980, "M", { cantidad_leida: true }), guardada(2, 8559, "R", { cantidad_leida: true })];
  const listado = [{ linea: 1, dropi_producto_id: 8559, variacion_id: null, nombre: "Rodillera" }, { linea: 2, dropi_producto_id: 8980, variacion_id: null, nombre: "MultiCollagen" }];
  assert.deepEqual(renumerarComoGuardadas(listado, guardadas)?.map((l) => [l.linea, l.nombre]), [[2, "Rodillera"], [1, "MultiCollagen"]]);
  assert.equal(renumerarComoGuardadas(listado.slice(0, 1), guardadas), null);
  assert.equal(renumerarComoGuardadas([listado[0], { ...listado[1], dropi_producto_id: 1 }], guardadas), null);
});
