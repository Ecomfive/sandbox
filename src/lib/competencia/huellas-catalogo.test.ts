// Las fotos del catálogo de la competencia (datos de terceros: Dropi, Drop, Effi) se bajan solo con `descargarPublico`
// (auditoría de seguridad, 7 dic 2026). El archivo es "server-only", así que se revisa su código; la guardia ya se prueba en
// src/lib/seguridad/url-externa.test.ts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import { revisarUrlPublica } from "../seguridad/url-externa";

const codigo = readFileSync(resolve(__dirname, "huellas-catalogo.ts"), "utf8");

test("huellasCatalogo baja las fotos con descargarPublico y un tope de tamaño, sin fetch directo", () => {
  assert.doesNotMatch(codigo, /\bfetch\(/);
  assert.match(codigo, /descargarPublico\(f\.foto_url, MAX_BYTES_FOTO\)/);
  assert.match(codigo, /const MAX_BYTES_FOTO = \d/);
});

test("una foto del catálogo que apunta a la red interna no se baja", async () => {
  for (const url of ["http://127.0.0.1/a.jpg", "http://169.254.169.254/latest/meta-data", "http://[::ffff:7f00:1]/a.jpg", "http://10.0.0.5:8080/a.jpg", "file:///etc/passwd"]) {
    assert.ok("error" in (await revisarUrlPublica(url)), url);
  }
});
