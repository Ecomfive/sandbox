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

test("las dos extensiones están, cada una dice para qué sirve y quién la necesita, y solo la de uso es obligatoria", () => {
  assert.deepEqual(EXTENSIONES_DEL_EQUIPO.map((e) => e.id), ["uso", "dropi"]);
  for (const e of EXTENSIONES_DEL_EQUIPO) {
    assert.ok(e.queHace.length > 40 && e.quienes.length > 10);
    assert.ok(e.pasos.length >= 4);
    assert.ok(e.pasos.some((p) => p.includes(e.carpeta)), `${e.nombre}: los pasos no nombran la carpeta ${e.carpeta}`);
  }
  assert.deepEqual(EXTENSIONES_DEL_EQUIPO.filter((e) => e.obligatoria).map((e) => e.id), ["uso"]);
});
