import { test } from "node:test";
import assert from "node:assert/strict";
import { armarPorPublicar, valoresSenal, type ProductoBase } from "./por-publicar";

const prod = (id: string, extra: Partial<ProductoBase> = {}): ProductoBase => ({
  id,
  padreId: null,
  clase: "fisico",
  tipo: "simple",
  codigo: id.toUpperCase(),
  nombre: `Producto ${id}`,
  numero: null,
  barras: null,
  foto: null,
  ...extra,
});

const vacio = { publicaciones: [], stock: [], compras: [], descontinuados: new Set<string>() };

test("lo publicado y activo en la plataforma no sale; lo demás sí", () => {
  const filas = armarPorPublicar("effi", [prod("a"), prod("b")], { ...vacio, publicaciones: [{ skuId: "a", plataforma: "effi", id: "34", activa: true, stock: 5 }] });
  assert.deepEqual(filas.map((f) => f.id), ["b"]);
  assert.equal(filas[0].estadoAqui, "nunca");
});

test("solo productos activos, principales y no descontinuados en el país", () => {
  const productos = [prod("a"), prod("t", { clase: "test" }), prod("i", { clase: "inactivo" }), prod("v", { padreId: "a" }), prod("d")];
  const filas = armarPorPublicar("drop", productos, { ...vacio, descontinuados: new Set(["d"]) });
  assert.deepEqual(filas.map((f) => f.id), ["a"]);
});

test("una publicación archivada o un borrador lo dejan en la lista con su estado", () => {
  const filas = armarPorPublicar("dropi", [prod("a"), prod("b")], {
    ...vacio,
    publicaciones: [
      { skuId: "a", plataforma: "dropi", id: "12090", activa: false, stock: 0 },
      { skuId: "b", plataforma: "dropi", id: "sin ID", activa: false, borrador: true, stock: null },
    ],
  });
  const a = filas.find((f) => f.id === "a")!;
  const b = filas.find((f) => f.id === "b")!;
  assert.equal(a.estadoAqui, "inactiva");
  assert.deepEqual(a.idsAqui, ["12090"]);
  assert.equal(b.estadoAqui, "borrador");
  assert.deepEqual(b.idsAqui, []);
});

test("lo de una variante cuenta para su principal y da las señales", () => {
  const productos = [prod("p"), prod("v", { padreId: "p" }), prod("q")];
  const filas = armarPorPublicar("effi", productos, {
    publicaciones: [{ skuId: "v", plataforma: "dropi", id: "555", activa: true, stock: 40 }],
    stock: [
      { skuId: "v", bodega: "Oficina", unidades: 12 },
      { skuId: "p", bodega: "Oficina", unidades: 3 },
    ],
    compras: [
      { skuId: "v", unidades: 100, llego: true },
      { skuId: "p", unidades: 50, llego: false },
    ],
    descontinuados: new Set(),
  });
  assert.equal(filas[0].id, "p");
  assert.deepEqual(filas[0].senales, ["otra_plataforma", "stock", "comprado"]);
  assert.deepEqual(filas[0].otras, [{ plataforma: "dropi", id: "555", stock: 40 }]);
  assert.equal(filas[0].stockPais, 15);
  assert.deepEqual(filas[0].bodegas, [{ nombre: "Oficina", unidades: 15 }]);
  assert.equal(filas[0].comprado, 150);
  assert.equal(filas[0].enCompraAbierta, 50);
  assert.deepEqual(valoresSenal(filas[1]), ["ninguna"]);
});

test("una publicación inactiva en otra plataforma no cuenta como señal", () => {
  const filas = armarPorPublicar("effi", [prod("a")], { ...vacio, publicaciones: [{ skuId: "a", plataforma: "drop", id: "ID-X", activa: false, stock: 0 }] });
  assert.deepEqual(filas[0].otras, []);
  assert.deepEqual(filas[0].senales, []);
});

test("primero lo que tiene más señales y más stock", () => {
  const filas = armarPorPublicar("effi", [prod("a", { numero: 9 }), prod("b", { numero: 1 }), prod("c", { numero: 5 })], {
    ...vacio,
    stock: [
      { skuId: "b", bodega: "Oficina", unidades: 2 },
      { skuId: "c", bodega: "Oficina", unidades: 20 },
    ],
  });
  assert.deepEqual(filas.map((f) => f.id), ["c", "b", "a"]);
});
