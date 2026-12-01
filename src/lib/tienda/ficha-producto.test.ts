import assert from "node:assert/strict";
import { test } from "node:test";
import { respuestaNatural, conRespuestaDelEquipo, esDelEquipo, imagenesValidas, leerCandidatas, leerFichaProducto, pedidoInvestigarPregunta, leerRespuestaPregunta, limpiarPregunta, pedidoFichaProducto, pedidoPreguntaProducto, textoPlano, type FichaProducto } from "./ficha-producto";

test("la descripción de Shopify pasa a texto plano", () => {
  assert.equal(textoPlano("<p>Tomar <b>2 cápsulas</b> al día&nbsp;con agua.</p><ul><li>Sin gluten</li><li>Vegano</li></ul><script>x()</script>"), "Tomar 2 cápsulas al día con agua.\n Sin gluten\n Vegano");
  assert.equal(textoPlano(null), "");
});

test("solo imágenes https de Shopify, sin repetir y con tope", () => {
  const u = (n: number) => `https://cdn.shopify.com/s/files/1/${n}.jpg?v=1`;
  assert.deepEqual(imagenesValidas([u(1), u(1), "http://cdn.shopify.com/a.jpg", "https://evil.com/a.jpg", "https://evil.com/cdn.shopify.com/a.jpg", "no es url", "https://shopifycdn.com/x.png"]), [u(1), "https://shopifycdn.com/x.png"]);
  assert.equal(imagenesValidas(Array.from({ length: 20 }, (_, i) => u(i))).length, 8);
});

test("el pedido de la ficha lleva el producto, las fuentes con su origen y las imágenes, sin clientes", () => {
  const p = pedidoFichaProducto({ nombre: "Shilajit", paisNombre: "Panamá", fuentes: [{ etiqueta: "Shopify · Kenku", texto: "Resina natural", origen: "tienda" }], imagenes: ["https://cdn.shopify.com/a.jpg"] });
  assert.match(p.texto, /Producto: Shilajit/);
  assert.match(p.texto, /Shopify · Kenku \(origen «tienda»\)/);
  assert.match(p.texto, /Resina natural/);
  assert.deepEqual(p.imagenes, ["https://cdn.shopify.com/a.jpg"]);
  assert.match(p.instrucciones, /NO la inventes/);
  assert.match(p.instrucciones, /hojilla o de hilo/);
  assert.match(p.instrucciones, /SOLO las que tengan sentido para ESTE tipo de producto/);
});

test("sin texto de las tiendas, el pedido manda a leer las imágenes", () => {
  const p = pedidoFichaProducto({ nombre: "X", paisNombre: "Panamá", fuentes: [], imagenes: ["https://cdn.shopify.com/a.jpg"] });
  assert.match(p.texto, /usa las imágenes/);
});

test("lee la ficha, descarta lo que no viene de las fuentes y lo repetido", () => {
  const f = leerFichaProducto(
    'Va:\n{"resumen":"Cortadora de cabello eléctrica.","preguntas":[{"pregunta":"¿Es de hojilla o de hilo?","respuesta":"De hojilla, según la imagen.","origen":"imagen"},{"pregunta":"¿Es de hojilla o de hilo?","respuesta":"otra","origen":"tienda"},{"pregunta":"¿Dosis?","respuesta":"1 al día","origen":"sugerida"},{"pregunta":"","respuesta":"x","origen":"tienda"}],"faltan":["¿Cada cuánto se afila?","","¿Trae garantía?"]}',
  );
  assert.deepEqual(f, { resumen: "Cortadora de cabello eléctrica.", preguntas: [{ pregunta: "¿Es de hojilla o de hilo?", respuesta: "De hojilla, según la imagen.", origen: "imagen" }], faltan: ["¿Cada cuánto se afila?", "¿Trae garantía?"] });
});

test("una respuesta que no sirve se descarta", () => {
  for (const t of ["", "no sé", "{}", '{"resumen":"","preguntas":[]}', '{"resumen":"x",']) assert.equal(leerFichaProducto(t), null, t);
});

test("la pregunta de la asesora: de la ficha o sugerida, y ante la duda es sugerida", () => {
  assert.deepEqual(leerRespuestaPregunta('{"respuesta":"De hojilla.","origen":"ficha"}'), { respuesta: "De hojilla.", origen: "ficha" });
  assert.equal(leerRespuestaPregunta('{"respuesta":"Quizá.","origen":"sugerida"}')?.origen, "sugerida");
  assert.equal(leerRespuestaPregunta('{"respuesta":"Quizá."}')?.origen, "sugerida");
  assert.equal(leerRespuestaPregunta('{"origen":"ficha"}'), null);
});

test("el pedido de la pregunta lleva la ficha y prohíbe dar dosis inventadas", () => {
  const ficha: FichaProducto = { resumen: "Resina.", preguntas: [{ pregunta: "¿Cómo se usa?", respuesta: "Disuelta en agua.", origen: "tienda" }], faltan: ["¿Cuánto se pausa?"] };
  const p = pedidoPreguntaProducto({ nombre: "Shilajit", ficha, pregunta: "¿cada cuánto lo pauso?" });
  assert.match(p.texto, /P: ¿Cómo se usa\?\nR: Disuelta en agua\./);
  assert.match(p.texto, /Sin confirmar: ¿Cuánto se pausa\?/);
  assert.match(p.instrucciones, /NO des números ni indicaciones médicas/);
});

test("la pregunta se guarda sin teléfonos ni correos", () => {
  assert.equal(limpiarPregunta("  ¿Sirve   para el pelo? escríbeme a ana@correo.com o al +507 6000-0000  "), "¿Sirve para el pelo? escríbeme a o al");
  assert.equal(limpiarPregunta(null), "");
});

test("una respuesta del equipo se agrega arriba y quita la duda", () => {
  const ficha: FichaProducto = { resumen: "R", preguntas: [{ pregunta: "¿Es de hilo?", respuesta: "vieja", origen: "tienda" }], faltan: ["¿Cuánto se pausa?"] };
  const nueva = conRespuestaDelEquipo(ficha, "¿Cuánto se pausa?", "Una semana, dice el proveedor.");
  assert.deepEqual(nueva.preguntas[0], { pregunta: "¿Cuánto se pausa?", respuesta: "Una semana, dice el proveedor.", origen: "equipo", por: null });
  assert.deepEqual(nueva.faltan, []);
  assert.equal(conRespuestaDelEquipo(nueva, "¿es de hilo?", "No, de hojilla.").preguntas.filter((p) => p.pregunta.toLowerCase() === "¿es de hilo?").length, 1);
});

test("una respuesta del equipo lleva su nombre y su origen; corregirla la reemplaza; la de internet se conserva igual", () => {
  const ficha: FichaProducto = { resumen: "R", preguntas: [{ pregunta: "¿Dura la batería?", respuesta: "vieja", origen: "tienda" }], faltan: ["¿Cuánto dura la batería?", "¿Garantía?"] };
  const a = conRespuestaDelEquipo(ficha, "¿Cuánto dura la batería?", "Unas 2 horas.", { origen: "internet", por: "Ana" });
  assert.deepEqual(a.preguntas[0], { pregunta: "¿Cuánto dura la batería?", respuesta: "Unas 2 horas.", origen: "internet", por: "Ana" });
  assert.deepEqual(a.faltan, ["¿Garantía?"]);
  const b = conRespuestaDelEquipo(a, "¿cuánto dura la batería?", "2 horas, dice despacho.", { por: "Luis" });
  assert.equal(b.preguntas.filter((p) => p.pregunta.toLowerCase() === "¿cuánto dura la batería?").length, 1);
  assert.deepEqual([b.preguntas[0].origen, b.preguntas[0].por, b.preguntas[0].respuesta], ["equipo", "Luis", "2 horas, dice despacho."]);
  assert.deepEqual(a.preguntas.filter(esDelEquipo).length, 1);
  assert.equal(esDelEquipo({ origen: "tienda" }), false);
});

test("investigar en internet: el pedido pide fuentes, prohíbe inventar y no da consejos médicos", () => {
  const p = pedidoInvestigarPregunta({ nombre: "Shilajit", paisNombre: "Panamá", resumen: "Resina natural.", pregunta: "¿Cuánto se pausa?" });
  assert.match(p.texto, /Pregunta del cliente: ¿Cuánto se pausa\?/);
  assert.match(p.instrucciones, /no inventes/);
  assert.match(p.instrucciones, /fuente seria/);
  assert.deepEqual(p.imagenes, []);
});

test("las posibles respuestas de internet se limpian, sin repetir y con tope de 3", () => {
  const t = JSON.stringify({ candidatas: [{ respuesta: "  Dos   horas. ", fuente: "Fabricante" }, { respuesta: "dos horas.", fuente: "Blog" }, { respuesta: "x" }, { respuesta: "Tres horas", fuente: "" }, { respuesta: "Cuatro horas" }, { respuesta: "Cinco horas" }] });
  assert.deepEqual(leerCandidatas("Aquí va " + t), [
    { respuesta: "Dos horas.", fuente: "Fabricante" },
    { respuesta: "Tres horas", fuente: "" },
    { respuesta: "Cuatro horas", fuente: "" },
  ]);
  for (const x of ["", "no sé", "{}", '{"candidatas": "nada"}']) assert.deepEqual(leerCandidatas(x), [], x);
});

test("una respuesta para el cliente no lleva enlaces ni citas y se corta al final de una frase", () => {
  const cruda =
    "La autonomía ronda los 40 minutos por carga, con 2 horas de carga. ([manualslib.tech](https://www.manualslib.tech/es-419/guide/327100/x.html?utm_source=openai)) Otro modelo requiere 1 hora y 50 minutos. ([manualslib.tech](https://www.manualslib.tech/es";
  assert.equal(respuestaNatural(cruda, 350), "La autonomía ronda los 40 minutos por carga, con 2 horas de carga. Otro modelo requiere 1 hora y 50 minutos.");
  assert.equal(respuestaNatural("Mira [la ficha](https://x.com/a) del fabricante.", 200), "Mira la ficha del fabricante.");
  assert.equal(respuestaNatural("Dura 2 horas (). Sí.", 200), "Dura 2 horas. Sí.");
  const larga = "Primera frase de prueba muy corta. " + "Segunda frase bastante más larga que sigue y sigue. ".repeat(10);
  assert.equal(respuestaNatural(larga, 80), "Primera frase de prueba muy corta.");
  assert.match(respuestaNatural("a ".repeat(300), 50), /…$/);
  assert.equal(respuestaNatural(null, 10), "");
});

test("las posibles respuestas de internet salen limpias, sin enlaces y con la fuente corta", () => {
  const t = JSON.stringify({ candidatas: [{ respuesta: "Unos 40 minutos por carga. ([sitio](https://sitio.com/x?utm=1))", fuente: "Manual del modelo X ([sitio](https://sitio.com/x))" }] });
  assert.deepEqual(leerCandidatas(t), [{ respuesta: "Unos 40 minutos por carga.", fuente: "Manual del modelo X" }]);
  assert.match(pedidoInvestigarPregunta({ nombre: "X", paisNombre: "Panamá", resumen: "", pregunta: "¿Cuánto dura?" }).instrucciones, /NUNCA pongas enlaces/);
});

