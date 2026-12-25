import assert from "node:assert/strict";
import test from "node:test";
import { COSTOS_DE_LA_HOJA } from "@/lib/meta-ads/costos-operacion";
import { extraerMensaje } from "@/lib/publicaciones/ia/anthropic";
import { cuerpoRespuesta, extraerRespuesta } from "@/lib/publicaciones/ia/openai";
import { costoGuardado, factorDeImportacion, leerCostoAlibaba, pedidoCostoAlibaba, PRECIO_MINIMO_OFERTA, precioBajoElMinimo, PRECIOS_DE_OFERTA, sugerirPrecio } from "./oferta-alibaba";

const CUANDO = { en: "2026-12-25T15:00:00Z", por: "Ana" };
const url = (n: number) => `https://www.alibaba.com/product-detail/Collagen-Capsules_160000000000${n}.html`;
const respuesta = (anuncios: unknown[], nota = "Revisar la cantidad.") => JSON.stringify({ anuncios, nota });

test("el costo es la mitad de los anuncios comprobados, con el precio alto de cada uno", () => {
  const r = leerCostoAlibaba(
    respuesta([
      { titulo: "A", url: url(1), precio_min: 1.2, precio_max: 2, pedido_minimo: 100 },
      { titulo: "B", url: `${url(2)}?spm=x`, precio_min: "US$1.50", precio_max: "3", pedido_minimo: 500 },
      { titulo: "C", url: url(3), precio_min: 2, precio_max: 4 },
      { titulo: "Sin ver", url: url(4), precio_min: 90, precio_max: 100 },
    ]),
    [url(1), "https://spanish.alibaba.com/product-detail/otro-nombre_1600000000002.html", url(3), "no es web"],
    CUANDO,
  );
  assert.ok(r);
  assert.equal(r.costo, 3);
  assert.deepEqual([r.costoMin, r.costoMax], [1.2, 4]);
  assert.equal(r.confiable, true);
  assert.deepEqual(r.anuncios.map((a) => a.comprobado), [true, true, true, false]);
  assert.ok(r.anuncios.every((a) => !a.url.includes("?")));
});

test("no pasan otras páginas, enlaces disfrazados ni precios imposibles; sin nada, null", () => {
  const malos = ["http://www.alibaba.com/a_1600000000001.html", "https://alibaba.com.malo.co/x", "https://malo.co/alibaba.com", "https://u:p@alibaba.com/x", "https://noalibaba.com/x", "javascript:alert(1)"];
  assert.equal(leerCostoAlibaba(respuesta(malos.map((u) => ({ titulo: "x", url: u, precio_min: 1, precio_max: 2 }))), [], CUANDO), null);
  for (const p of [0, -3, 5000, "gratis", null]) assert.equal(leerCostoAlibaba(respuesta([{ titulo: "x", url: url(1), precio_min: p, precio_max: p }]), [], CUANDO), null);
  assert.equal(leerCostoAlibaba("No encontré nada", [], CUANDO), null);
  assert.equal(leerCostoAlibaba('{"anuncios":[]}', [], CUANDO), null);
});

test("sin páginas consultadas se usa lo que hay, pero queda por revisar; el mismo anuncio cuenta una vez", () => {
  const r = leerCostoAlibaba(respuesta([{ titulo: "A", url: url(1), precio_min: 3, precio_max: 2 }, { titulo: "A otra vez", url: `${url(1)}#x`, precio_min: 9, precio_max: 9 }]), [], CUANDO);
  assert.equal(r?.confiable, false);
  assert.equal(r?.anuncios.length, 1);
  assert.deepEqual([r?.anuncios[0].precioMin, r?.anuncios[0].precioMax], [2, 3]);
});

test("una respuesta partida en trozos por las citas se lee igual", () => {
  const t = respuesta([{ titulo: "A", url: url(1), precio_min: 1, precio_max: 2 }]).replace('"titulo":"A"', '"titulo":"A\nB"');
  assert.equal(leerCostoAlibaba(t, [], CUANDO)?.anuncios[0].titulo, "A B");
});

test("las páginas consultadas salen de las dos IA, aunque no las cite", () => {
  const o = extraerRespuesta({ output: [{ type: "web_search_call", action: { type: "search", sources: [{ type: "url", url: url(1) }, { url: "javascript:x" }] } }, { type: "message", content: [{ type: "output_text", text: "{}" }] }] });
  assert.deepEqual("consultadas" in o && o.consultadas, [url(1)]);
  const c = extraerMensaje({ content: [{ type: "web_search_tool_result", content: [{ type: "web_search_result", url: url(2) }] }, { type: "web_search_tool_result", content: { type: "web_search_tool_result_error" } }, { type: "text", text: "{}" }] });
  assert.deepEqual("consultadas" in c && c.consultadas, [url(2)]);
  const e = { instrucciones: "i", texto: "t", imagenes: [] };
  assert.deepEqual((cuerpoRespuesta("gpt-5", { ...e, verConsultadas: true }, true) as Record<string, unknown>).include, ["web_search_call.action.sources"]);
  assert.equal("include" in (cuerpoRespuesta("gpt-5", e, true) as Record<string, unknown>), false);
});

test("el pedido busca el producto y no la marca", () => {
  const p = pedidoCostoAlibaba({ nombre: "Colágeno 90 cápsulas", categoria: null, notas: null });
  assert.match(p.instrucciones, /no con su marca/);
  assert.match(p.instrucciones, /No inventes/);
  assert.match(p.texto, /Colágeno 90 cápsulas/);
});

test("el precio nunca baja de 34,99 y sube cuando el costo no deja margen", () => {
  const barato = sugerirPrecio(2, null, COSTOS_DE_LA_HOJA, null, true);
  assert.equal(barato?.precio, PRECIO_MINIMO_OFERTA);
  // 34,99 − 2 − 6,27 − 2,25
  assert.equal(barato?.quedaParaAnuncios, 24.47);
  // 15 puesto: a 34,99 quedan 11,47, menos de lo que cuesta; a 39,99 quedan 16,47.
  assert.equal(sugerirPrecio(15, null, COSTOS_DE_LA_HOJA, null, false)?.precio, 39.99);
  assert.equal(sugerirPrecio(10, 1.5, COSTOS_DE_LA_HOJA, null, false)?.costoPuesto, 15);
  assert.equal(sugerirPrecio(10, 1.5, COSTOS_DE_LA_HOJA, null, false)?.precio, 39.99);
  assert.equal(sugerirPrecio(400, null, COSTOS_DE_LA_HOJA, null, false), null);
  assert.equal(sugerirPrecio(0, null, COSTOS_DE_LA_HOJA, null, false), null);
  assert.equal(PRECIOS_DE_OFERTA[0], PRECIO_MINIMO_OFERTA);
});

test("lo que se devuelve también cuesta: con peor entrega queda menos", () => {
  const bien = sugerirPrecio(5, null, COSTOS_DE_LA_HOJA, 0.9, false)!;
  const mal = sugerirPrecio(5, null, COSTOS_DE_LA_HOJA, 0.5, false)!;
  assert.ok(mal.quedaParaAnuncios < bien.quedaParaAnuncios);
  assert.equal(sugerirPrecio(5, null, COSTOS_DE_LA_HOJA, 7, false)?.entrega, null);
});

test("lo que encarece traerlo sale de compras con sus gastos cargados", () => {
  const con = [1.2, 1.3, 1.5, 1.6, 9].map((f) => ({ compra: 10, puesto: 10 * f, conGastos: true }));
  assert.equal(factorDeImportacion([...con, { compra: 10, puesto: 10, conGastos: true }, { compra: 0, puesto: 4, conGastos: true }, { compra: null, puesto: null, conGastos: true }]), 1.5);
  // Las que solo tienen el financiamiento no bajan la cuenta.
  assert.equal(factorDeImportacion([...con, ...Array.from({ length: 9 }, () => ({ compra: 10, puesto: 10.2, conGastos: false }))]), 1.5);
  assert.equal(factorDeImportacion(con.slice(0, 4)), null);
});

test("el mínimo: se rechaza un precio nuevo más bajo y se respeta uno viejo que no cambió", () => {
  assert.match(precioBajoElMinimo(29.99) ?? "", /34\.99/);
  assert.equal(precioBajoElMinimo(34.99), null);
  assert.equal(precioBajoElMinimo(null), null);
  assert.equal(precioBajoElMinimo(29.99, 29.99), null);
  assert.ok(precioBajoElMinimo(24.99, 29.99));
});

test("lo guardado se lee solo con la forma conocida", () => {
  assert.equal(costoGuardado({ v: 2 }), null);
  assert.equal(costoGuardado(null), null);
  assert.ok(costoGuardado({ v: 1, costo: 2, anuncios: [] }));
});
