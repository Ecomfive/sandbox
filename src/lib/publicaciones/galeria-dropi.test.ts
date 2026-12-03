import assert from "node:assert/strict";
import { test } from "node:test";
import { galeriaNueva, MAX_FOTOS_GALERIA, normalizarGaleria, resumenGaleria, unirEstadoGaleria } from "./galeria-dropi";

const f = (n: string) => ({ url: `https://x.supabase.co/storage/v1/object/public/wms-productos/publicaciones/p/${n}`, nombre: n });

test("la galería de un cambio: sin confiar en la forma", () => {
  assert.equal(normalizarGaleria(null), null);
  assert.equal(normalizarGaleria({}), null);
  assert.equal(normalizarGaleria({ galeria: { fotos: [] } }), null);
  assert.equal(normalizarGaleria({ galeria: { fotos: [{ url: "http://inseguro/x.jpg", nombre: "x" }] } }), null);
  const g = normalizarGaleria({ galeria: { fotos: [f("a.jpg"), f("a.jpg"), f("b.jpg")], borrar: [1, 2], subidas: [f("a.jpg").url, "https://otra/x.jpg"] } })!;
  assert.deepEqual(g.fotos.map((x) => x.nombre), ["a.jpg", "b.jpg"], "sin repetir");
  // Sin modo no hubo intento: lo que se borra lo decide el favorito en el primero.
  assert.equal(g.borrar, null);
  assert.deepEqual(g.subidas, [f("a.jpg").url], "solo direcciones de la galería");
  const muchas = normalizarGaleria({ galeria: { fotos: Array.from({ length: 20 }, (_, i) => f(`${i}.jpg`)) } })!;
  assert.equal(muchas.fotos.length, MAX_FOTOS_GALERIA);
});

test("lo que devuelve el favorito queda para el reintento", () => {
  const g = galeriaNueva([f("a.jpg"), f("b.jpg")]);
  const u = unirEstadoGaleria(g, { modo: "rehacer", borrar: [5, 6, "x", -1], subir: [f("a.jpg").url, f("b.jpg").url, "https://otra/z.jpg"], subidas: [f("a.jpg").url] });
  assert.equal(u.modo, "rehacer");
  assert.deepEqual(u.borrar, [5, 6]);
  assert.deepEqual(u.subir, [f("a.jpg").url, f("b.jpg").url]);
  assert.deepEqual(u.subidas, [f("a.jpg").url]);
  // Guardada y leída otra vez, sigue igual.
  assert.deepEqual(normalizarGaleria({ galeria: u }), u);
  // Un segundo intento suma lo que subió.
  assert.deepEqual(unirEstadoGaleria(u, { modo: "rehacer", borrar: [5, 6], subir: u.subir, subidas: [f("b.jpg").url] }).subidas, [f("a.jpg").url, f("b.jpg").url]);
  assert.equal(unirEstadoGaleria(g, null), g);
});

test("una galería nueva lleva al final las fotos que esperaban para sumarse", () => {
  const g = galeriaNueva([f("a.jpg")], [f("ia-1.png"), f("a.jpg")]);
  assert.deepEqual(g.fotos.map((x) => x.nombre), ["a.jpg", "ia-1.png"]);
  assert.equal(g.modo, null);
});

test("el resumen: quitar y sumar al final no rehace; otra principal u otro orden, sí", () => {
  const actuales = [{ nombre: "1779000000base.jpg" }, { nombre: "1779000001detalle.jpg" }, { nombre: "1779000002uso.jpg" }];
  const de = (...n: string[]) => n.map((nombre) => ({ nombre, nueva: nombre.startsWith("nueva") }));
  assert.deepEqual(resumenGaleria(actuales, de("1779000000base.jpg", "1779000001detalle.jpg", "1779000002uso.jpg")), { quitar: 0, nuevas: 0, rehacer: false, sinCambios: true });
  assert.deepEqual(resumenGaleria(actuales, de("1779000000base.jpg", "1779000002uso.jpg", "nueva.png")), { quitar: 1, nuevas: 1, rehacer: false, sinCambios: false });
  assert.equal(resumenGaleria(actuales, de("1779000002uso.jpg", "1779000000base.jpg")).rehacer, true, "otra principal");
  assert.equal(resumenGaleria(actuales, de("1779000000base.jpg", "1779000002uso.jpg", "1779000001detalle.jpg")).rehacer, true, "otro orden");
  assert.equal(resumenGaleria(actuales, de("1779000000base.jpg", "nueva.png", "1779000001detalle.jpg")).rehacer, true, "una nueva en medio");
  // El mismo archivo subido otra vez a Dropi (otro número delante) es la misma foto.
  assert.equal(resumenGaleria(actuales, de("1780000000base.jpg", "1779000001detalle.jpg", "1779000002uso.jpg")).sinCambios, true);
});
