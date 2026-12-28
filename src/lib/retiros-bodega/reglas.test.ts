import assert from "node:assert/strict";
import { test } from "node:test";
import { detectarImagen } from "@/lib/seguridad/imagen";
import { archivoAdmitido, claseDeArchivo, leerArchivosExtra, MAX_ARCHIVOS_RETIRO, leerFecha, leerTipoRetiro, limpiarTexto, rutaDeRetiroValida, cambiosDeRetiro } from "./reglas";

test("un archivo se reconoce por su contenido", () => {
  assert.equal(claseDeArchivo(new TextEncoder().encode("%PDF-1.7 hola"), detectarImagen), "pdf");
  assert.equal(claseDeArchivo(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]), detectarImagen), "imagen");
  assert.equal(claseDeArchivo(new TextEncoder().encode("<html>"), detectarImagen), null);
});

test("las rutas solo valen en su carpeta y sin trucos", () => {
  assert.equal(rutaDeRetiroValida("retiros/abc-orden.pdf"), true);
  for (const r of ["retiros/", "otra/abc.pdf", "retiros/a/b.pdf", "retiros/../x", "retiros/a%2fb", "retiros/a?b", 5]) assert.equal(rutaDeRetiroValida(r), false);
});

test("tipo, fecha y texto", () => {
  assert.equal(leerTipoRetiro("propio"), "propio");
  assert.equal(leerTipoRetiro("otro"), null);
  assert.equal(leerFecha("2026-12-11"), "2026-12-11");
  assert.equal(leerFecha("2026-02-31"), null);
  assert.equal(limpiarTexto("  Retiro   12  ", 50), "Retiro 12");
  assert.equal(limpiarTexto("   ", 50), null);
});

test("el navegador solo sube PDF o imágenes de hasta 15 MB", () => {
  assert.equal(archivoAdmitido({ size: 1000, type: "application/pdf", name: "a.pdf" }), true);
  assert.equal(archivoAdmitido({ size: 1000, type: "", name: "a.png" }), true);
  assert.equal(archivoAdmitido({ size: 20 * 1024 * 1024, type: "image/png", name: "a.png" }), false);
  assert.equal(archivoAdmitido({ size: 1000, type: "text/html", name: "a.html" }), false);
});

test("al editar un retiro se dice qué cambió", () => {
  const antes = { tipo: "propio", titulo: "Ancón", fecha: "2026-12-15", nota: null, archivo: "a.pdf" };
  assert.deepEqual(cambiosDeRetiro(antes, antes), []);
  assert.deepEqual(cambiosDeRetiro(antes, { ...antes, tipo: "deposito_externo", fecha: null, nota: "12 cajas" }), ["De: Nuestro → Depósito externo", "Fecha: 2026-12-15 → —", "Nota: — → 12 cajas"]);
});

test("los archivos extra de un retiro: solo rutas válidas, sin repetir y con tope", () => {
  assert.deepEqual(leerArchivosExtra(undefined, "retiros/a.pdf"), []);
  assert.deepEqual(leerArchivosExtra([{ ruta: "retiros/b.pdf", nombre: " Orden  2 " }], "retiros/a.pdf"), [{ ruta: "retiros/b.pdf", nombre: "Orden 2" }]);
  assert.equal(leerArchivosExtra([{ ruta: "retiros/a.pdf", nombre: "x" }], "retiros/a.pdf"), null, "no repite el principal");
  assert.equal(leerArchivosExtra([{ ruta: "retiros/b.pdf" }, { ruta: "retiros/b.pdf" }], "retiros/a.pdf"), null, "no repite entre sí");
  assert.equal(leerArchivosExtra([{ ruta: "otra/b.pdf" }], null), null, "ruta fuera de su carpeta");
  assert.equal(leerArchivosExtra("retiros/b.pdf", null), null, "no es una lista");
  const muchos = Array.from({ length: MAX_ARCHIVOS_RETIRO }, (_, i) => ({ ruta: `retiros/${i}.pdf`, nombre: "x" }));
  assert.equal(leerArchivosExtra(muchos, "retiros/p.pdf"), null, "con el principal pasa del tope");
  assert.equal(leerArchivosExtra(muchos, null)?.length, MAX_ARCHIVOS_RETIRO);
  assert.equal(leerArchivosExtra([{ ruta: "retiros/z.pdf" }], null, MAX_ARCHIVOS_RETIRO), null, "con los que ya tiene pasa del tope");
});
