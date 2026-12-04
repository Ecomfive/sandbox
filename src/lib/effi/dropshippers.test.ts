import assert from "node:assert/strict";
import { test } from "node:test";
import { bodegasConVentas, bodegasDeArticulo, conDesde, normalizarBodegas, ventasDropshippers } from "./dropshippers";

const articulo = {
  lista_stock_bodegas: [
    { sucursal: "1", bodega: "1", nombre_bodega: "Principal", stock: "356.00" },
    { sucursal: "1", bodega: "2", nombre_bodega: "Garantías", stock: "2.00" },
    { sucursal: "1", bodega: "3", nombre_bodega: "Conecta Shop", stock: "40.00" },
    { sucursal: "1", bodega: "4", nombre_bodega: "PuraOfertas", stock: "120.00" },
    { sucursal: "1", bodega: "5", nombre_bodega: "Tienda Vacía", stock: "0.00" },
  ],
};

test("las bodegas de los dropshippers: sin las nuestras ni las vacías, la de más stock primero (en arreglo o en texto JSON)", () => {
  const esperadas = [
    { bodega: "4", nombre: "PuraOfertas", stock: 120 },
    { bodega: "3", nombre: "Conecta Shop", stock: 40 },
  ];
  assert.deepEqual(bodegasDeArticulo(articulo), esperadas);
  assert.deepEqual(bodegasDeArticulo({ lista_stock_bodegas: JSON.stringify(articulo.lista_stock_bodegas) }), esperadas);
  assert.deepEqual(bodegasDeArticulo({ stock_bodegas: articulo.lista_stock_bodegas }), esperadas, "la forma de antes");
  assert.deepEqual(bodegasDeArticulo({}), []);
});

test("desde cuándo: la primera lectura no sabe; una que aparece después es de hoy y una que sigue conserva su fecha", () => {
  const nuevas = bodegasDeArticulo(articulo);
  const primera = conDesde(nuevas, null, "2026-12-04");
  assert.ok(primera.every((b) => b.desde === null));
  const luego = conDesde([...nuevas, { bodega: "9", nombre: "Nueva", stock: 10 }], primera, "2026-12-10");
  assert.deepEqual(
    luego.map((b) => [b.bodega, b.desde]),
    [
      ["4", null],
      ["3", null],
      ["9", "2026-12-10"],
    ],
  );
  assert.deepEqual(normalizarBodegas(luego), luego, "se guarda y se lee igual");
});

test("las ventas por bodega de dropshipper: solo las de 30 días, con sus devoluciones, sin las nuestras ni las anuladas", () => {
  const fila = (id: string, bodega: string, dia: string, cantidad: number, vigente = "1") => ({ id_remision_v: id, articulo: "121", cantidad, fecha_trans: `${dia} 15:00:00`, vigente, nombre_bodega: bodega });
  const remisiones = [
    fila("1", "Conecta Shop", "2026-11-20", 3),
    fila("2", "Conecta Shop", "2026-10-01", 9), // fuera de la ventana
    fila("3", "Principal", "2026-11-20", 5), // nuestra: no cuenta aquí
    fila("4", "PuraOfertas", "2026-11-25", 2, "0"), // anulada
  ];
  const devoluciones = [{ ...fila("1", "Conecta Shop", "2026-11-28", 1), id_devolucion_v: "70" }, { ...fila("2", "Conecta Shop", "2026-11-28", 4), id_devolucion_v: "71" }];
  const v = ventasDropshippers(remisiones, devoluciones, "2026-11-04");
  assert.deepEqual(v.get("121"), [{ nombre: "Conecta Shop", salidas: 3, devueltas: 1 }]);
});

test("verificar con dropshipper: con stock, sin ventas netas en 30 días y no nueva", () => {
  const bodegas = normalizarBodegas([
    { bodega: "3", nombre: "Conecta Shop", stock: 40, desde: null },
    { bodega: "4", nombre: "PuraOfertas", stock: 120, desde: null },
    { bodega: "9", nombre: "Recién", stock: 10, desde: "2026-12-01" },
    { bodega: "8", nombre: "Devolvió todo", stock: 5, desde: "2026-10-01" },
  ]);
  const ventas = [
    { nombre: "Conecta Shop", salidas: 3, devueltas: 1 },
    { nombre: "Devolvió todo", salidas: 2, devueltas: 2 },
  ];
  const r = bodegasConVentas(bodegas, ventas, "2026-12-04", { dias_nuevo: 30 });
  assert.deepEqual(
    r.map((b) => [b.nombre, b.netas30, b.verificar]),
    [
      ["Conecta Shop", 2, false],
      ["PuraOfertas", 0, true],
      ["Recién", 0, false],
      ["Devolvió todo", 0, true],
    ],
  );
  // Sin lectura de ventas no se juzga.
  assert.ok(bodegasConVentas(bodegas, null, "2026-12-04", { dias_nuevo: 30 }).every((b) => !b.verificar && b.netas30 === null));
});
