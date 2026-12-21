import { test } from "node:test";
import assert from "node:assert/strict";
import { armarPorPublicar, esArticuloDeOficina, esperaVigente, revisarEspera, valoresSenal, type EsperaBase, type ProductoBase, type StockBase } from "./por-publicar";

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

const enBodega = (...ids: string[]): StockBase[] => ids.map((skuId) => ({ skuId, bodega: "Oficina", unidades: 5 }));
const vacio = { publicaciones: [], stock: [], descontinuados: new Set<string>() };

test("solo sale lo que tiene stock en el país: sin stock no se puede publicar", () => {
  const filas = armarPorPublicar("effi", [prod("con"), prod("sin")], { ...vacio, stock: enBodega("con") });
  assert.deepEqual(filas.map((f) => f.id), ["con"]);
  assert.deepEqual(filas[0].senales, ["stock"]);
});

test("lo publicado y activo en la plataforma no sale, aunque tenga stock", () => {
  const filas = armarPorPublicar("effi", [prod("a"), prod("b")], { ...vacio, stock: enBodega("a", "b"), publicaciones: [{ skuId: "a", plataforma: "effi", id: "34", activa: true, stock: 5 }] });
  assert.deepEqual(filas.map((f) => f.id), ["b"]);
  assert.equal(filas[0].estadoAqui, "nunca");
});

test("solo productos activos, principales y no descontinuados en el país", () => {
  const productos = [prod("a"), prod("t", { clase: "test" }), prod("i", { clase: "inactivo" }), prod("v", { padreId: "a" }), prod("d")];
  const filas = armarPorPublicar("drop", productos, { ...vacio, stock: enBodega("a", "t", "i", "d"), descontinuados: new Set(["d"]) });
  assert.deepEqual(filas.map((f) => f.id), ["a"]);
});

test("una publicación archivada o un borrador lo dejan en la lista con su estado", () => {
  const filas = armarPorPublicar("dropi", [prod("a"), prod("b")], {
    ...vacio,
    stock: enBodega("a", "b"),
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
});

test("el stock en otra plataforma del país también cuenta; una variante cuenta para su principal", () => {
  const productos = [prod("p"), prod("v", { padreId: "p" }), prod("q")];
  const filas = armarPorPublicar("effi", productos, {
    publicaciones: [
      { skuId: "v", plataforma: "dropi", id: "555", activa: true, stock: 40 },
      { skuId: "q", plataforma: "drop", id: "ID-X", activa: true, stock: 0 },
    ],
    stock: [
      { skuId: "v", bodega: "Oficina", unidades: 12 },
      { skuId: "p", bodega: "Oficina", unidades: 3 },
    ],
    descontinuados: new Set(),
  });
  assert.deepEqual(filas.map((f) => f.id), ["p"]);
  assert.deepEqual(filas[0].senales, ["otra_plataforma", "stock"]);
  assert.deepEqual(filas[0].otras, [{ plataforma: "dropi", id: "555", stock: 40 }]);
  assert.equal(filas[0].stockPais, 15);
  assert.deepEqual(valoresSenal(filas[0]), ["otra_plataforma", "stock"]);
});

test("primero lo que tiene más stock en total", () => {
  const filas = armarPorPublicar("effi", [prod("a"), prod("b"), prod("c")], {
    ...vacio,
    stock: [
      { skuId: "a", bodega: "Oficina", unidades: 2 },
      { skuId: "b", bodega: "Oficina", unidades: 30 },
      { skuId: "c", bodega: "Oficina", unidades: 10 },
    ],
  });
  assert.deepEqual(filas.map((f) => f.id), ["b", "c", "a"]);
});

test("los artículos de oficina (insumos) no salen aunque tengan stock", () => {
  const filas = armarPorPublicar("effi", [prod("bolsa", { categoria: "os-14-2" }), prod("rollo", { categoria: "os-4-4-6" }), prod("crema", { categoria: "hb-1" })], { ...vacio, stock: enBodega("bolsa", "rollo", "crema") });
  assert.deepEqual(filas.map((f) => f.id), ["crema"]);
  assert.equal(esArticuloDeOficina("os"), true);
  assert.equal(esArticuloDeOficina("osx-1"), false);
  assert.equal(esArticuloDeOficina(null), false);
});

const espera = (skuId: string, plataforma: EsperaBase["plataforma"], extra: Partial<EsperaBase> = {}): EsperaBase => ({ id: `e-${skuId}-${plataforma}`, skuId, plataforma, motivo: "Para Kenku", hasta: null, quien: "Alcides", desde: "2026-12-21T10:00:00Z", ...extra });

test("en espera: sale marcado (la lista lo oculta), en esta plataforma o en todas las del país; una vencida no cuenta", () => {
  const filas = armarPorPublicar("dropi", [prod("a"), prod("b"), prod("c"), prod("d")], {
    ...vacio,
    stock: enBodega("a", "b", "c", "d"),
    hoy: "2026-12-21",
    esperas: [espera("a", "dropi"), espera("b", null), espera("c", "effi"), espera("d", "dropi", { hasta: "2026-12-21" })],
  });
  const de = (id: string) => filas.find((f) => f.id === id)!.espera;
  assert.equal(de("a")?.todas, false);
  assert.equal(de("a")?.motivo, "Para Kenku");
  assert.equal(de("b")?.todas, true);
  assert.equal(de("c"), null);
  assert.equal(de("d"), null);
});

test("la espera de esta plataforma manda sobre la de todas; la de una variante cuenta para su principal", () => {
  const filas = armarPorPublicar("dropi", [prod("p"), prod("v", { padreId: "p" })], {
    ...vacio,
    stock: enBodega("p"),
    hoy: "2026-12-21",
    esperas: [espera("p", null, { motivo: "todas" }), espera("v", "dropi", { motivo: "solo Dropi" })],
  });
  assert.equal(filas[0].espera?.motivo, "solo Dropi");
});

test("revisarEspera: pide motivo, la fecha es opcional y debe ser futura", () => {
  assert.deepEqual(revisarEspera({ motivo: "  " }, "2026-12-21"), { error: "Escribe por qué queda en espera." });
  assert.deepEqual(revisarEspera({ motivo: "Kenku", hasta: "2026-12-21" }, "2026-12-21"), { error: "La fecha tiene que ser después de hoy." });
  assert.deepEqual(revisarEspera({ motivo: "Kenku", hasta: "21/12/2026" }, "2026-12-21"), { error: "La fecha no es válida." });
  assert.deepEqual(revisarEspera({ motivo: " Se trajo  para Kenku ", hasta: "", todas: true }, "2026-12-21"), { motivo: "Se trajo para Kenku", hasta: null, todas: true });
  assert.equal(esperaVigente({ hasta: "2027-01-10" }, "2026-12-21"), true);
  assert.equal(esperaVigente({ hasta: "2026-12-20" }, "2026-12-21"), false);
});
