import assert from "node:assert/strict";
import test from "node:test";
import { ARMAR_JS, marcadorAplicarDropi } from "./marcador-aplicar-dropi";
import { cambioSinTocarDropi, armarMovimientoStock, armarProductoNuevo, armarProductoNuevoB280, bodegaTemporalB280, CDN_FOTOS_DROPI, fotosParaCopiar, normalizarSumar, REPUBLICAR_JS, republicacionSinTocarDropi, stockPorBodega, UNIDADES_TEMPORALES_B280 } from "./republicar-dropi";

test("normalizarSumar: solo enteros positivos con una bodega; lo demás no suma", () => {
  assert.deepEqual(normalizarSumar({ sumar: 20, bodega: 81, nombreBodega: "Proveedor Ecomfive" }), { sumar: 20, bodega: 81, nombreBodega: "Proveedor Ecomfive" });
  assert.deepEqual(normalizarSumar({ sumar: 3, bodega: 81 }), { sumar: 3, bodega: 81, nombreBodega: "B81" });
  for (const d of [null, {}, { sumar: 0, bodega: 81 }, { sumar: -2, bodega: 81 }, { sumar: 1.5, bodega: 81 }, { sumar: 5 }, { sumar: 200_000, bodega: 81 }, { b280: true, temporal: 100 }]) assert.equal(normalizarSumar(d), null);
});

test("una republicación que se detuvo por la bodega para sumar no tocó Dropi", () => {
  assert.equal(republicacionSinTocarDropi("La bodega para sumar las unidades no es de ECOMFIVE en Dropi.", null), true);
  assert.equal(republicacionSinTocarDropi("La bodega para sumar las unidades no es de ECOMFIVE en Dropi.", 9001), false);
});

type Obj = Record<string, unknown>;
const delFavorito = new Function(`${ARMAR_JS};${REPUBLICAR_JS}; return { nuevo, mover, stockDe, fotosDe };`)() as {
  nuevo: (o: Obj, bp: Obj[], p?: { precio?: number | null; precioSugerido?: number | null }) => Obj;
  mover: (o: Obj, bp: Obj[], m: Record<string, number>, k: string) => Obj;
  stockDe: (o: Obj) => Record<string, number>;
  fotosDe: (o: Obj) => Obj[];
};
const igual = (a: unknown, b: unknown) => assert.deepEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));

const bp = [{ id: 81, name: "Proveedor Ecomfive", address: "Ave Centenario, Costa del Este", warehouse_white_brand: false }];
// El 8751 (Aceite Veganic) como lo devuelve `GET api/products/8751` el 23 oct 2026 (lo que usa el armado).
const veganic: Obj = {
  id: 8751, name: "Aceite Veganic Crecimiento de Cabello", description: "<h2>ACEITE NATURAL VEGANIC</h2>", dropi_app_description: null, type: "SIMPLE",
  sale_price: "5.90", suggested_price: "5.90", user_id: 2094, privated_product: false, active: true, sku: "ACEITE/VEGANIC/OIL", weight: "1.00", length: "1.00",
  width: "1.00", height: "1.00", variations: [], categories: [{ id: 4, name: "Belleza" }], add_stock_in_return: false, private_product_inventories: [],
  user_profit_percentage_product: [], is_warehouse_white_brand: false, name_in_guide: "ACEITE/VEGANIC/OIL", shipping_method: null, bar_code: null,
  dropi_product_supplier_increment_fixed: false, archived: null,
  warehouse_product: [{ warehouse_id: 81, stock: 224, warehouse: { id: 81, name: "Proveedor Ecomfive", address: "Ave Centenario, Costa del Este", warehouse_white_brand: false } }],
  gallery: [
    { id: 15766, main: false, urlS3: "panama/products/8751/1779932274veganic 4.png", url: null, variation_id: null },
    { id: 15765, main: true, urlS3: "panama/products/8751/1779932274veganic.jpg", url: null, variation_id: null },
  ],
};

test("el producto nuevo: el mismo guardado sin ID, sin reservas a privados y con el stock de hoy en cada bodega", () => {
  const r = armarProductoNuevo(veganic, bp);
  assert.ok("cuerpo" in r);
  assert.equal(r.cuerpo.id, null);
  assert.equal(r.cuerpo.name, "Aceite Veganic Crecimiento de Cabello");
  assert.equal(r.cuerpo.name_in_guide, "ACEITE/VEGANIC/OIL");
  assert.equal(r.cuerpo.sale_price, 5.9);
  assert.deepEqual(r.cuerpo.private_product_inventories, []);
  assert.deepEqual(
    (r.cuerpo.warehouselected as Obj[]).map((b) => [b.warehouse_id, b.stock]),
    [[81, 224]],
  );
});

test("no se republica: con variaciones, con stock en la B280, con privados o con porcentajes por dropshipper", () => {
  assert.ok("error" in armarProductoNuevo({ ...veganic, type: "VARIABLE" }, bp));
  assert.match(String((armarProductoNuevo({ ...veganic, warehouse_product: [{ warehouse_id: 280, stock: 10, warehouse: { id: 280, name: "Bodega Dropi Panama" } }] }, bp) as { error: string }).error), /B280/);
  assert.match(String((armarProductoNuevo({ ...veganic, private_product_inventories: [{ stock: 5, deleted_at: null }] }, bp) as { error: string }).error), /privatizadas/);
  assert.ok("cuerpo" in armarProductoNuevo({ ...veganic, private_product_inventories: [{ stock: 5, deleted_at: "2026-10-01" }] }, bp));
  assert.ok("error" in armarProductoNuevo({ ...veganic, user_profit_percentage_product: [{ user_id: 9 }] }, bp));
});

test("una republicación detenida antes de crear nada en Dropi se reconoce (se puede quitar de la cola y hacer a mano)", () => {
  const errores = [
    armarProductoNuevo({ ...veganic, type: "VARIABLE" }, bp),
    armarProductoNuevo({ ...veganic, warehouse_product: [{ warehouse_id: 280, stock: 10, warehouse: { id: 280, name: "Bodega Dropi Panama" } }] }, bp),
    armarProductoNuevo({ ...veganic, private_product_inventories: [{ stock: 5, deleted_at: null }] }, bp),
    armarProductoNuevo({ ...veganic, user_profit_percentage_product: [{ user_id: 9 }] }, bp),
  ].map((r) => (r as { error: string }).error);
  for (const e of errores) assert.equal(republicacionSinTocarDropi(e, null), true, e);
  assert.equal(republicacionSinTocarDropi("Ese producto no es de este proveedor en Dropi.", null), true);
  // Con producto nuevo creado, o con un error de después de crearlo, no.
  assert.equal(republicacionSinTocarDropi("Tiene variaciones: cámbialo a mano en Dropi.", 12345), false);
  assert.equal(republicacionSinTocarDropi("Dropi no devolvió el ID del producto nuevo (respondió 200).", null), false);
  assert.equal(republicacionSinTocarDropi("Dropi respondió 500.", null), false);
  assert.equal(republicacionSinTocarDropi(null, null), false);
  // El favorito usa los mismos textos.
  for (const e of errores) assert.ok(ARMAR_JS.includes(e.slice(0, 20)) || REPUBLICAR_JS.includes(e.slice(0, 20)), e);
});

test("mover stock: salida del viejo con su concepto, entrada en el nuevo aunque la bodega no tenga stock todavía", () => {
  const salida = armarMovimientoStock(veganic, bp, { "81": -224 }, "Republicado como ID 9001");
  assert.ok("cuerpo" in salida);
  igual(salida.cuerpo.warehouselected, [{ warehouse_id: 81, fullName: "Proveedor Ecomfive(Ave Centenario, Costa del Este)", stock: 224, warehouse_white_brand: false, quantity: 224, type_movement: "SALIDA", concept: "Republicado como ID 9001" }]);
  assert.equal(salida.cuerpo.id, 8751);
  const entrada = armarMovimientoStock({ ...veganic, id: 9001, warehouse_product: [] }, bp, { "81": 224 }, "Republicado desde el ID 8751");
  assert.ok("cuerpo" in entrada);
  assert.deepEqual((entrada.cuerpo.warehouselected as Obj[]).map((b) => [b.warehouse_id, b.quantity, b.type_movement]), [[81, 224, "ENTRADA"]]);
  assert.ok("error" in armarMovimientoStock(veganic, bp, { "999": 5 }, "x"));
});

test("las fotos: la principal primero, desde el CDN de Dropi (con los espacios codificados)", () => {
  assert.deepEqual(fotosParaCopiar(veganic), [
    { url: `${CDN_FOTOS_DROPI}/panama/products/8751/1779932274veganic.jpg`, nombre: "1779932274veganic.jpg", main: true, alternas: [] },
    { url: `${CDN_FOTOS_DROPI}/panama/products/8751/1779932274veganic%204.png`, nombre: "1779932274veganic 4.png", main: false, alternas: [] },
  ]);
  assert.deepEqual(stockPorBodega(veganic), { "81": 224 });
});

test("el favorito arma exactamente lo mismo que el sistema", () => {
  const casos: Obj[] = [veganic, { ...veganic, type: "VARIABLE" }, { ...veganic, warehouse_product: [] }, { ...veganic, private_product_inventories: [{ stock: 2, deleted_at: null }] }];
  for (const o of casos) {
    igual(delFavorito.nuevo(o, bp), armarProductoNuevo(o, bp));
    // Con el precio elegido al republicar, los dos lo ponen igual (precio y sugerido).
    igual(delFavorito.nuevo(o, bp, { precio: 5.99, precioSugerido: 5.99 }), armarProductoNuevo(o, bp, { precio: 5.99, precioSugerido: 5.99 }));
    igual(delFavorito.mover(o, bp, { "81": -224 }, "k"), armarMovimientoStock(o, bp, { "81": -224 }, "k"));
    igual(delFavorito.mover(o, bp, { "81": 7 }, "k"), armarMovimientoStock(o, bp, { "81": 7 }, "k"));
    igual(delFavorito.stockDe(o), stockPorBodega(o));
    igual(delFavorito.fotosDe(o), fotosParaCopiar(o));
  }
});

test("fotos de Costa Rica: se bajan de su propio CDN, en el sistema y en el favorito", () => {
  const cr: Obj = {
    id: 309,
    gallery: [
      { urlS3: "costarica/products/309/177594143873dadcb7.png", main: true, variation_id: null },
      { url: "https://otro.example.com/costarica/products/309/sin-s3.jpg", main: false, variation_id: null },
    ],
  };
  const f = fotosParaCopiar(cr);
  assert.equal(f[0].url, "https://d3sk39qh2f4j46.cloudfront.net/costarica/products/309/177594143873dadcb7.png");
  assert.ok(f[1].alternas.every((a) => a.startsWith("https://d3sk39qh2f4j46.cloudfront.net/costarica/")));
  igual(delFavorito.fotosDe(cr), f);
  // Panamá sigue en el suyo.
  assert.ok(fotosParaCopiar(veganic)[0].url.startsWith(`${CDN_FOTOS_DROPI}/panama/`));
});

test("el favorito republica solo lo que viene marcado «republicar» y sube fotos al mismo endpoint de Dropi", () => {
  const codigo = decodeURIComponent(marcadorAplicarDropi("https://sistema.ecomfive.io").slice("javascript:".length));
  assert.ok(codigo.includes("if(c.tipo==='republicar')return republicar(c,bp);"));
  assert.ok(codigo.includes("/products/photos/upload"));
  assert.ok(codigo.includes("/archiveProduct"));
  // El código entero se puede leer como JavaScript.
  assert.doesNotThrow(() => new Function(codigo));
});

test("una foto sin urlS3 se intenta también desde el CDN de Dropi (en el favorito igual)", () => {
  const o: Obj = { ...veganic, id: 10474, gallery: [
    { id: 1, main: true, urlS3: "panama/products/10474/a.jpg", url: null, variation_id: null },
    { id: 2, main: false, urlS3: null, url: "https://dropi-bucket.s3.amazonaws.com/panama/products/10474/6bc9.png", variation_id: null },
    { id: 3, main: false, urlS3: "", url: "https://otro.example/x/6bca.png", variation_id: null },
  ] };
  const fotos = fotosParaCopiar(o);
  assert.deepEqual(fotos[1].alternas, [`${CDN_FOTOS_DROPI}/panama/products/10474/6bc9.png`]);
  assert.deepEqual(fotos[2].alternas, [`${CDN_FOTOS_DROPI}/panama/products/10474/6bca.png`]);
  igual(delFavorito.fotosDe(o), fotos);
});

test("si ninguna foto dice la carpeta del CDN, se usa la del país (en el favorito igual)", () => {
  const o: Obj = { ...veganic, id: 10474, gallery: [{ id: 2, main: true, urlS3: null, url: "http://otro.example/x/6bc9.png", variation_id: null }] };
  assert.deepEqual(fotosParaCopiar(o, "pa")[0].alternas, [`${CDN_FOTOS_DROPI}/panama/products/10474/6bc9.png`]);
  assert.deepEqual(fotosParaCopiar(o)[0].alternas, []);
  const conPais = new Function(`var P="pa";${ARMAR_JS};${REPUBLICAR_JS}; return fotosDe;`)() as (o: Obj) => Obj[];
  igual(conPais(o), fotosParaCopiar(o, "pa"));
});

test("«Republicar (B280)»: el nuevo sin la B280, con 100 u. temporales en nuestra bodega (en el favorito igual)", () => {
  const fn = new Function(`${ARMAR_JS};${REPUBLICAR_JS}; return { nuevo280, bod280 };`)() as {
    nuevo280: (o: Obj, bp: Obj[], bo: number, t: number, p?: { precio?: number | null; precioSugerido?: number | null }) => Obj;
    bod280: (bp: Obj[]) => number | null;
  };
  const truly: Obj = {
    ...veganic,
    id: 8946,
    warehouse_product: [{ warehouse_id: 280, stock: 237, warehouse: { id: 280, name: "Bodega Dropi Panama", address: "Panamá", warehouse_white_brand: false } }],
  };
  assert.equal(bodegaTemporalB280(bp), 81);
  assert.equal(fn.bod280(bp), 81);
  assert.equal(bodegaTemporalB280([{ id: 5, name: "Otra" }, { id: 81, name: "Proveedor Ecomfive" }]), 81);
  assert.equal(bodegaTemporalB280([]), null);
  const r = armarProductoNuevoB280(truly, bp, 81, UNIDADES_TEMPORALES_B280, { precio: 6.99 });
  assert.ok("cuerpo" in r);
  const bodegas = r.cuerpo.warehouselected as Obj[];
  assert.deepEqual(bodegas.map((b) => [b.warehouse_id, b.stock]), [[81, 100]], "la B280 no va y la nuestra lleva las 100 temporales");
  assert.equal(r.cuerpo.id, null);
  assert.equal(r.cuerpo.sale_price, 6.99);
  igual(fn.nuevo280(truly, bp, 81, 100, { precio: 6.99 }), r);
  const variable = { ...truly, type: "VARIABLE" };
  assert.match(String((armarProductoNuevoB280(variable, bp, 81, 100) as { error: string }).error), /solo para productos simples/);
  igual(fn.nuevo280(variable, bp, 81, 100), armarProductoNuevoB280(variable, bp, 81, 100));
  assert.match(String((armarProductoNuevoB280(truly, bp, 280, 100) as { error: string }).error), /no es de ECOMFIVE/);
  const privatizado = { ...truly, private_product_inventories: [{ stock: 5, deleted_at: null }] };
  igual(fn.nuevo280(privatizado, bp, 81, 100), armarProductoNuevoB280(privatizado, bp, 81, 100));
});

test("«Republicar en Pack x2»: el nuevo lleva su nombre y el de la guía; sin ellos, los del viejo (en el favorito igual)", () => {
  const fn = new Function(`${ARMAR_JS};${REPUBLICAR_JS}; return { nuevo280 };`)() as {
    nuevo280: (o: Obj, bp: Obj[], bo: number, t: number, p?: { precio?: number | null; precioSugerido?: number | null; nombre?: string | null; nombreGuia?: string | null }) => Obj;
  };
  const suelto: Obj = { ...veganic, id: 8946, name: "Aceite Veganic", name_in_guide: "ACEITE/VEGANIC" };
  const p = { precio: 9.8, precioSugerido: 9.8, nombre: "Pack x2 Aceite Veganic", nombreGuia: "PACK/ACEITE/VEGANIC" };
  const r = armarProductoNuevoB280(suelto, bp, 81, 100, p);
  assert.ok("cuerpo" in r);
  assert.equal(r.cuerpo.name, "Pack x2 Aceite Veganic");
  assert.equal(r.cuerpo.name_in_guide, "PACK/ACEITE/VEGANIC");
  assert.equal(r.cuerpo.sale_price, 9.8);
  assert.equal(r.cuerpo.suggested_price, 9.8);
  igual(fn.nuevo280(suelto, bp, 81, 100, p), r);
  // Sin nombre, el del viejo.
  const sin = armarProductoNuevoB280(suelto, bp, 81, 100, { precio: 9.8 });
  assert.ok("cuerpo" in sin);
  assert.equal(sin.cuerpo.name, "Aceite Veganic");
  igual(fn.nuevo280(suelto, bp, 81, 100, { precio: 9.8 }), sin);
  // Un nombre de más de 40 caracteres se rechaza.
  assert.match(String((armarProductoNuevoB280(suelto, bp, 81, 100, { nombre: "x".repeat(41) }) as { error: string }).error), /1 a 40 caracteres/);
});

test("un cambio que falló porque Dropi ya no devuelve el producto no tocó nada y se puede quitar de la cola", () => {
  const error = "Dropi respondió 200: Ha ocurrido un error al obtener el producto.";
  assert.equal(cambioSinTocarDropi(error, null), true);
  assert.equal(republicacionSinTocarDropi(error, null), true);
  assert.equal(cambioSinTocarDropi(error, 9001), false, "ya se creó un producto: no es seguro");
  assert.equal(cambioSinTocarDropi("Se guardó, pero no se pudo comprobar en Dropi.", null), false);
  assert.equal(cambioSinTocarDropi("Dropi respondió 500.", null), false);
  assert.equal(cambioSinTocarDropi(null, null), false);
});
