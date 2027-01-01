import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { contenidoDeNotas, errorFaltaParaCotizar, faltaDeFicha, leerNotas, MAX_NOTAS_PRODUCTO, notasEnEspanol, pideFichaAlCotizar } from "./especificaciones";
import { errorEn } from "./textos";

test("la nota va sin espacios de más, con su límite, y vacía no cuenta", () => {
  assert.equal(leerNotas("  60 ml, incluye cable USB \n"), "60 ml, incluye cable USB");
  for (const v of ["", "   ", null, undefined, 60, { a: 1 }]) assert.equal(leerNotas(v), null);
  assert.equal(leerNotas("x".repeat(900))!.length, MAX_NOTAS_PRODUCTO);
  assert.match(fs.readFileSync("supabase/migrations/1278_notas_producto_proveedor.sql", "utf8"), new RegExp(`between 1 and ${MAX_NOTAS_PRODUCTO}\\)`));
});

test("al equipo le llega en español si se tradujo; si no, como se escribió", () => {
  assert.equal(notasEnEspanol({ notas_producto: "60粒", notas_producto_es: "60 cápsulas" }), "60 cápsulas");
  assert.equal(notasEnEspanol({ notas_producto: "60粒", notas_producto_es: null }), "60粒");
  assert.equal(notasEnEspanol({ notas_producto: null, notas_producto_es: "vieja" }), null);
  assert.equal(notasEnEspanol({}), null, "sin la migración 1278");
});

test("para cotizar hacen falta la foto real y las notas, y el aviso dice cuál", () => {
  assert.deepEqual(faltaDeFicha(null, null), ["foto", "notas"]);
  assert.deepEqual(faltaDeFicha("ruta", "60 ml"), []);
  assert.equal(errorFaltaParaCotizar(["foto", "notas"]), "Para pasarlo a Cotizado falta: la foto real y las notas del producto.");
  for (const falta of [["foto"], ["notas"], ["foto", "notas"]] as const) assert.notEqual(errorEn(errorFaltaParaCotizar([...falta]), "zh"), errorFaltaParaCotizar([...falta]));
});

test("solo se piden al llegar a Cotizado desde antes: nada de lo que ya avanzó se frena", () => {
  assert.ok(pideFichaAlCotizar("enviado_cotizacion", "cotizado"));
  assert.ok(pideFichaAlCotizar("cotizar", "cotizado"));
  for (const [a, b] of [["cotizado", "cotizado"], ["cotizado", "produccion"], ["produccion", "tracking"], ["produccion", "cotizado"], ["cotizar", "enviado_cotizacion"]]) assert.ok(!pideFichaAlCotizar(a, b), `${a} → ${b}`);
});

test("de la nota sale el contenido como va en el nombre", () => {
  for (const [nota, contenido] of [["60 ml, incluye cable USB", "60 ml"], ["Frasco de 90 cápsulas", "90 Cap"], ["90cap", "90 Cap"], ["120 softgels", "120 sg"], ["500 g", "500 gr"], ["2 piezas", "2 Piezas"]] as const) assert.equal(contenidoDeNotas(nota), contenido, nota);
  for (const nota of [null, "Incluye baterías", "1 pieza", "Batería de 3000 mAh", "5 gatos"]) assert.equal(contenidoDeNotas(nota), null, String(nota));
});
