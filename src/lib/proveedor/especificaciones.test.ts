import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { formatearNombreProducto } from "@/lib/producto/nombre-producto";
import {
  CLAVES_UNIDAD,
  contenidoParaNombre,
  ERROR_CONTENIDO,
  ERROR_FALTA_FICHA,
  ERROR_MEDIDAS,
  ERROR_PESO,
  especificacionesDeFila,
  faltaDeFicha,
  filaDeEspecificaciones,
  especificacionesEnIdioma,
  SIN_ESPECIFICACIONES,
  textoEspecificaciones,
  UNIDADES_CONTENIDO,
  validarEspecificaciones,
  type Especificaciones,
} from "./especificaciones";
import { errorEn } from "./textos";

const COMPLETA: Especificaciones = { contenidoCantidad: 60, contenidoUnidad: "capsulas", peso: 120, largo: 8, ancho: 8, alto: 14.5 };

test("lee lo que escribe el proveedor, con punto o con coma, y deja vacío lo que falta", () => {
  assert.deepEqual(validarEspecificaciones({ contenidoCantidad: "60", contenidoUnidad: "capsulas", peso: "120", largo: "8", ancho: 8, alto: "14,5" }), COMPLETA);
  assert.deepEqual(validarEspecificaciones({}), SIN_ESPECIFICACIONES);
  assert.deepEqual(validarEspecificaciones(null), SIN_ESPECIFICACIONES);
  assert.deepEqual(validarEspecificaciones({ contenidoUnidad: "ml" }), SIN_ESPECIFICACIONES, "la unidad sola no cuenta");
});

test("rechaza lo que no es válido", () => {
  for (const c of [{ contenidoCantidad: "0", contenidoUnidad: "ml" }, { contenidoCantidad: "60" }, { contenidoCantidad: "60", contenidoUnidad: "toString" }, { contenidoCantidad: "abc", contenidoUnidad: "ml" }]) assert.deepEqual(validarEspecificaciones(c), { error: ERROR_CONTENIDO });
  // «0.12» son kilos: el peso va en gramos.
  for (const peso of ["0.12", "-5", "100001", "1e3", "Infinity"]) assert.deepEqual(validarEspecificaciones({ peso }), { error: ERROR_PESO }, peso);
  for (const largo of ["0", "501", "8x8"]) assert.deepEqual(validarEspecificaciones({ largo }), { error: ERROR_MEDIDAS }, largo);
});

test("para marcar enviado hacen falta la foto y todas las especificaciones", () => {
  assert.deepEqual(faltaDeFicha(null, SIN_ESPECIFICACIONES), ["foto", "contenido", "peso", "medidas"]);
  assert.deepEqual(faltaDeFicha("ruta", COMPLETA), []);
  assert.deepEqual(faltaDeFicha(null, COMPLETA), ["foto"]);
  assert.deepEqual(faltaDeFicha("ruta", { ...COMPLETA, alto: null }), ["medidas"]);
});

test("se guardan y se leen igual, y se escriben en una línea", () => {
  assert.deepEqual(especificacionesDeFila(filaDeEspecificaciones(COMPLETA)), COMPLETA);
  assert.deepEqual(especificacionesDeFila({}), SIN_ESPECIFICACIONES, "sin la migración 1266");
  assert.equal(textoEspecificaciones(COMPLETA), "60 cápsulas · 120 g · 8 × 8 × 14.5 cm");
  assert.equal(textoEspecificaciones(COMPLETA, "zh"), "60 胶囊 (capsules) · 120 g · 8 × 8 × 14.5 cm");
  assert.equal(textoEspecificaciones({ ...SIN_ESPECIFICACIONES, contenidoCantidad: 1, contenidoUnidad: "piezas", largo: 10 }), "1 pieza · 10 × — × — cm");
  assert.equal(textoEspecificaciones(null), "");
  const guardado = textoEspecificaciones(COMPLETA);
  assert.equal(especificacionesEnIdioma(guardado, "zh"), textoEspecificaciones(COMPLETA, "zh"));
  assert.equal(especificacionesEnIdioma(guardado, "es"), guardado);
  assert.equal(especificacionesEnIdioma("8 × 8 × 14 cm", "zh"), "8 × 8 × 14 cm");
});

test("el contenido va en el nombre con la abreviatura de la regla de nombres", () => {
  assert.equal(contenidoParaNombre(COMPLETA), "60 Cap");
  assert.equal(contenidoParaNombre({ ...COMPLETA, contenidoCantidad: 1, contenidoUnidad: "piezas" }), null);
  assert.equal(contenidoParaNombre(SIN_ESPECIFICACIONES), null);
  for (const u of CLAVES_UNIDAD) {
    const c = contenidoParaNombre({ ...COMPLETA, contenidoCantidad: 1200, contenidoUnidad: u })!;
    assert.equal(formatearNombreProducto(c), c, u);
  }
});

test("las unidades son las mismas que admite la base y los errores salen en chino", () => {
  const sql = fs.readFileSync("supabase/migrations/1266_ficha_proveedor.sql", "utf8");
  const lista = /contenido_unidad in \(([^)]+)\)/.exec(sql)![1].split(",").map((x) => x.trim().replaceAll("'", ""));
  assert.deepEqual(lista, Object.keys(UNIDADES_CONTENIDO));
  for (const e of [ERROR_CONTENIDO, ERROR_PESO, ERROR_MEDIDAS, ERROR_FALTA_FICHA]) assert.notEqual(errorEn(e, "zh"), e);
});
