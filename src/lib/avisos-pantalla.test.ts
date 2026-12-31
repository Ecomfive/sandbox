import assert from "node:assert/strict";
import test from "node:test";
import { acomodarTarjetas, esAvisoDePantalla, juntarAvisosDePuerto, leerAvisosCerrados, MAX_AVISOS_CERRADOS, rutaInterna, sinCerrados, sinMostrar, sumarAvisosCerrados, type AvisoEnPantalla } from "./avisos-pantalla";

const aviso = (id: string, creadoEn: string): AvisoEnPantalla => ({ id, tipo: "llegada", titulo: "t", texto: null, href: "/llegadas/x", creadoEn });

test("solo salen en pantalla los avisos de llegada de Compras y de remisión", () => {
  assert.equal(esAvisoDePantalla("llegada"), true);
  assert.equal(esAvisoDePantalla("remision"), true);
  assert.equal(esAvisoDePantalla("adelanto"), true);
  assert.equal(esAvisoDePantalla("seguridad"), true);
  for (const t of ["mencion", "tarea", "sin_stock", "whatsapp", "proveedor", "cierre"]) assert.equal(esAvisoDePantalla(t), false, t);
});

test("el botón de la tarjeta nunca lleva fuera del sistema", () => {
  assert.equal(rutaInterna("/llegadas/abc"), "/llegadas/abc");
  assert.equal(rutaInterna("/compras/lista?abrir=1"), "/compras/lista?abrir=1");
  assert.equal(rutaInterna("https://otro.sitio/x"), "/notificaciones");
  assert.equal(rutaInterna("//otro.sitio/x"), "/notificaciones");
  assert.equal(rutaInterna("/\\otro.sitio/x"), "/notificaciones");
  assert.equal(rutaInterna("javascript:alert(1)"), "/notificaciones");
});

test("sinMostrar deja lo que no se ha mostrado, del más viejo al más nuevo", () => {
  const lista = [aviso("b", "2026-11-17T10:05:00Z"), aviso("a", "2026-11-17T10:00:00Z"), aviso("c", "2026-11-17T10:10:00Z")];
  assert.deepEqual(sinMostrar(lista, new Set(["b"])).map((x) => x.id), ["a", "c"]);
  assert.deepEqual(sinMostrar(lista, new Set(lista.map((x) => x.id))), []);
});

const avisoDe = (id: string, titulo: string, creadoEn: string): AvisoEnPantalla => ({ id, tipo: "llegada", titulo, texto: "x", href: "/llegadas?tipo=puerto", creadoEn });

test("varios avisos «Llega a puerto» salen en una sola tarjeta que los marca todos", () => {
  const lista = [
    avisoDe("a", "Llega a puerto: 1 compra · 100 unidades", "2026-11-24T10:00:00Z"),
    avisoDe("o", "En bodega: $10.00 por pagar de 1 compra", "2026-11-24T10:01:00Z"),
    avisoDe("b", "Llega a puerto: 1 compra · 50 unidades", "2026-11-24T10:02:00Z"),
    avisoDe("c", "Llega a puerto: 2 compras · 70 unidades", "2026-11-24T10:03:00Z"),
  ];
  const r = juntarAvisosDePuerto(lista);
  assert.equal(r.length, 2);
  const junta = r.find((a) => a.ids);
  assert.deepEqual(junta?.ids, ["a", "b", "c"]);
  assert.equal(junta?.titulo, "Llegan a puerto: 3 avisos nuevos");
  assert.ok(r.some((a) => a.id === "o"));
});

test("un solo aviso de puerto, o ninguno, queda como estaba", () => {
  const uno = [avisoDe("a", "Llega a puerto: 1 compra · 100 unidades", "2026-11-24T10:00:00Z"), avisoDe("o", "En bodega: $1.00 por pagar de 1 compra", "2026-11-24T10:01:00Z")];
  assert.deepEqual(juntarAvisosDePuerto(uno), uno);
});

test("un aviso cerrado con la X no vuelve a salir, ni solo ni dentro de una tarjeta que junta varios", () => {
  const lista = [aviso("a", "2026-11-17T10:00:00Z"), aviso("b", "2026-11-17T10:05:00Z")];
  assert.deepEqual(sinCerrados(lista, new Set(["a"])).map((x) => x.id), ["b"]);
  assert.deepEqual(sinCerrados(lista, new Set()).map((x) => x.id), ["a", "b"]);
  const junta = { ...aviso("a", "2026-11-17T10:00:00Z"), ids: ["a", "b"] };
  assert.deepEqual(sinCerrados([junta], new Set(["a"])), [junta]);
  assert.deepEqual(sinCerrados([junta], new Set(["a", "b"])), []);
});

test("los avisos cerrados se leen del navegador sin romperse con datos raros y se guardan sin repetir y con tope", () => {
  assert.deepEqual(leerAvisosCerrados(null), []);
  assert.deepEqual(leerAvisosCerrados("no es json"), []);
  assert.deepEqual(leerAvisosCerrados('{"a":1}'), []);
  assert.deepEqual(leerAvisosCerrados('["a", 3, "b"]'), ["a", "b"]);
  assert.deepEqual(sumarAvisosCerrados(["a"], ["a", "b"]), ["a", "b"]);
  const muchos = Array.from({ length: MAX_AVISOS_CERRADOS + 5 }, (_, i) => `id${i}`);
  const r = sumarAvisosCerrados([], muchos);
  assert.equal(r.length, MAX_AVISOS_CERRADOS);
  assert.equal(r.at(-1), `id${MAX_AVISOS_CERRADOS + 4}`);
});

test("el aviso de otro precio entra primero aunque no haya lugar, y se va solo cuando se responde", () => {
  const a = (id: string, titulo = "Llega a puerto"): AvisoEnPantalla => ({ id, tipo: "tarea", titulo, texto: null, href: "/", creadoEn: "2026-12-31T12:00:00Z" });
  const precio = a("p", "Responde ahora: otro precio: #1873 (KENKU)");
  const llena = [a("1"), a("2"), a("3")];
  const con = acomodarTarjetas(llena, [precio, a("4")], new Set(["p"]));
  assert.deepEqual(con.tarjetas.map((x) => x.id), ["p", "1", "2", "3"]);
  assert.deepEqual(con.esperan.map((x) => x.id), ["4"]);
  assert.deepEqual(acomodarTarjetas(con.tarjetas, con.esperan, new Set()).tarjetas.map((x) => x.id), ["1", "2", "3"]);
});
