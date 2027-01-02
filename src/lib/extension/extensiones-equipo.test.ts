import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { EXTENSIONES_DEL_EQUIPO } from "./extensiones-equipo";

const raiz = fileURLToPath(new URL("../../../", import.meta.url));

test("cada extensión anuncia la versión de su manifiesto y su .zip existe", () => {
  for (const e of EXTENSIONES_DEL_EQUIPO) {
    const manifiesto = JSON.parse(readFileSync(join(raiz, "extension", e.carpeta, "manifest.json"), "utf8")) as { version: string };
    assert.equal(e.version, manifiesto.version, `${e.nombre}: la versión anunciada no es la del manifiesto`);
    assert.ok(existsSync(join(raiz, "public", e.ruta)), `${e.nombre}: falta ${e.ruta}`);
  }
});

test("las dos extensiones están, cada una dice para qué sirve y quién la necesita, y las dos son obligatorias", () => {
  assert.deepEqual(EXTENSIONES_DEL_EQUIPO.map((e) => e.id), ["uso", "dropi"]);
  for (const e of EXTENSIONES_DEL_EQUIPO) {
    assert.ok(e.queHace.length > 40 && e.quienes.length > 10);
    assert.ok(e.pasos.length >= 4);
    assert.ok(e.pasos.some((p) => p.includes(e.carpeta)), `${e.nombre}: los pasos no nombran la carpeta ${e.carpeta}`);
  }
  assert.deepEqual(EXTENSIONES_DEL_EQUIPO.filter((e) => e.obligatoria).map((e) => e.id), ["uso", "dropi"]);
});

// Los nombres de todos los archivos de un .zip (el directorio central), tal como están guardados, con su carpeta.
function nombresDelZip(bytes: Buffer): string[] {
  const nombres: string[] = [];
  let p = 0;
  while ((p = bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]), p)) >= 0) {
    const largo = bytes.readUInt16LE(p + 28);
    nombres.push(bytes.subarray(p + 46, p + 46 + largo).toString("utf8"));
    p += 46 + largo;
  }
  return nombres;
}

test("cada .zip trae todo dentro de su carpeta: «Extraer aquí» no deja archivos sueltos ni una subcarpeta suelta en Descargas", () => {
  for (const e of EXTENSIONES_DEL_EQUIPO) {
    const nombres = nombresDelZip(readFileSync(join(raiz, "public", e.ruta)));
    assert.ok(nombres.length > 0);
    const sueltos = nombres.filter((n) => !n.startsWith(`${e.carpeta}/`));
    assert.deepEqual(sueltos, [], `${e.nombre}: archivos fuera de la carpeta ${e.carpeta}/ (si falla: node scripts/generar-zip-extension.mjs ${e.carpeta})`);
    assert.ok(nombres.includes(`${e.carpeta}/manifest.json`), `${e.nombre}: el manifest.json debe estar en la raíz de la carpeta`);
  }
});
