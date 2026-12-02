import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { abrirZip } from "../whatsapp/zip";
import { RUTA_ZIP_EXTENSION, VERSION_EXTENSION_DESCARGA } from "./descarga-extension";

const raiz = fileURLToPath(new URL("../../../", import.meta.url));
const ruta = (...p: string[]) => join(raiz, ...p);
const archivos = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? archivos(join(dir, n)) : [join(dir, n)]));

test("el .zip de la extensión trae lo mismo que la carpeta (si falla: node scripts/generar-zip-extension.mjs)", async () => {
  const zip = await abrirZip(new Uint8Array(readFileSync(ruta("public", RUTA_ZIP_EXTENSION))));
  const origen = archivos(ruta("extension", "ecomfive-dropi"));
  assert.equal(zip.length, origen.length, "el .zip tiene otra cantidad de archivos que la carpeta");
  for (const f of origen) {
    const nombre = basename(f);
    const dentro = zip.find((z) => z.nombre === nombre);
    assert.ok(dentro, `falta ${nombre} en el .zip`);
    // Los textos se comparan sin los CR: en Windows git los deja con CRLF y en GitHub con LF (el zip va siempre con LF).
    const esperado = /\.(js|json|html|css|txt|md)$/i.test(f) ? Buffer.from(readFileSync(f, "utf8").replace(/\r\n/g, "\n"), "utf8") : readFileSync(f);
    assert.ok(Buffer.from(dentro!.datos).equals(esperado), `${nombre} cambió: vuelve a generar el .zip`);
  }
});

test("la versión que se anuncia es la del manifiesto de la extensión", () => {
  const manifiesto = JSON.parse(readFileSync(ruta("extension", "ecomfive-dropi", "manifest.json"), "utf8")) as { version: string };
  assert.equal(VERSION_EXTENSION_DESCARGA, manifiesto.version);
});
