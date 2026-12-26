import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { abrirZip } from "../whatsapp/zip";
import { CUENTA_LILIBOT, digitosParaBuscar, RUTA_ZIP_LILIBOT, urlChatLilibot, VERSION_EXTENSION_LILIBOT } from "./lilibot";

const raiz = fileURLToPath(new URL("../../../", import.meta.url));
const archivos = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? archivos(join(dir, n)) : [join(dir, n)]));

test("busca por los últimos 10 dígitos, con o sin 0, +58 o signos", () => {
  assert.equal(digitosParaBuscar("+58 412-1234567"), "4121234567");
  assert.equal(digitosParaBuscar("04121234567"), "4121234567");
  assert.equal(digitosParaBuscar("584121234567"), "4121234567");
  assert.equal(digitosParaBuscar("4121234567"), "4121234567");
  assert.equal(digitosParaBuscar("(0412) 123 45 67"), "4121234567");
});

test("un teléfono que no sirve no arma dirección", () => {
  assert.equal(digitosParaBuscar(null), null);
  assert.equal(digitosParaBuscar("12345"), null);
  assert.equal(urlChatLilibot(""), null);
});

test("la dirección abre la bandeja de la cuenta y lleva el número en el fragmento (nunca en la consulta)", () => {
  const u = new URL(urlChatLilibot("0412 1234567")!);
  assert.equal(u.origin, "https://panel.lilibot.co");
  assert.equal(u.pathname, "/en/inbox");
  assert.equal(u.searchParams.get("acc"), CUENTA_LILIBOT);
  assert.equal(u.hash, "#ecomfive-buscar=4121234567");
  assert.equal(u.search.includes("412"), false, "el teléfono no va en la parte que viaja al servidor");
});

test("el .zip de la extensión trae lo mismo que la carpeta (si falla: node scripts/generar-zip-extension.mjs ecomfive-lilibot --con-carpeta)", async () => {
  const bytes = readFileSync(join(raiz, "public", RUTA_ZIP_LILIBOT));
  const zip = await abrirZip(new Uint8Array(bytes));
  const origen = archivos(join(raiz, "extension", "ecomfive-lilibot"));
  assert.equal(zip.length, origen.length);
  for (const f of origen) {
    const dentro = zip.find((z) => z.nombre === basename(f));
    assert.ok(dentro, `falta ${basename(f)} en el .zip`);
    // Los archivos van dentro de una carpeta: «Extraer aquí» (7-Zip, WinRAR) no los deja sueltos en Descargas.
    assert.ok(bytes.includes(`ecomfive-lilibot/${basename(f)}`), `${basename(f)} debe ir dentro de la carpeta ecomfive-lilibot`);
    const esperado = /\.(js|json|html|css|txt|md)$/i.test(f) ? Buffer.from(readFileSync(f, "utf8").replace(/\r\n/g, "\n"), "utf8") : readFileSync(f);
    assert.ok(Buffer.from(dentro!.datos).equals(esperado), `${basename(f)} cambió: vuelve a generar el .zip`);
  }
});

test("la versión anunciada es la del manifiesto y la extensión solo actúa en el panel de Lilibot", () => {
  const m = JSON.parse(readFileSync(join(raiz, "extension", "ecomfive-lilibot", "manifest.json"), "utf8")) as { version: string; permissions?: string[]; content_scripts: { matches: string[] }[] };
  assert.equal(VERSION_EXTENSION_LILIBOT, m.version);
  assert.deepEqual(m.content_scripts[0].matches, ["https://panel.lilibot.co/*"]);
  assert.equal(m.permissions, undefined, "no pide permisos");
});

test("las instrucciones de instalación nombran la carpeta y la dirección de Chrome", async () => {
  const { PASOS_INSTALAR_EXTENSION_LILIBOT, PASOS_USAR_EXTENSION_LILIBOT } = await import("./lilibot");
  const texto = PASOS_INSTALAR_EXTENSION_LILIBOT.join(" ");
  assert.match(texto, /ecomfive-lilibot\.zip/);
  assert.match(texto, /chrome:\/\/extensions/);
  assert.match(texto, /Modo de desarrollador/);
  assert.ok(PASOS_USAR_EXTENSION_LILIBOT.length >= 3);
});
