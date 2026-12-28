import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { EN_LA_COMPUTADORA, encargoCorreccion, encargoVideo } from "./encargo";
import { apagada, CABECERA_CUENTA, huellaDeCodigo, huellaDeLlave, leerPeticion, PASOS, SIN_SENAL_MS, sinSenal } from "./puente";

const LLAVE = `evp_${"a".repeat(43)}`;
const ID = "11111111-2222-3333-4444-555555555555";

test("la llave da su huella y el código que se pega es esa huella", () => {
  const h = createHash("sha256").update(LLAVE).digest("hex");
  assert.equal(huellaDeLlave(LLAVE), h);
  assert.equal(huellaDeCodigo(` PC-${h} `), h);
  assert.equal(huellaDeCodigo(`pc-${h.toUpperCase()}`), h);
});

test("con el código no se entra, y la llave no se acepta como código", () => {
  const h = huellaDeLlave(LLAVE)!;
  for (const x of [h, `PC-${h}`, "", null, undefined, 5, `${LLAVE}x`, "evp_corta"]) assert.equal(huellaDeLlave(x), null);
  for (const x of [LLAVE, h, `PC-${h}0`, "PC-", null]) assert.equal(huellaDeCodigo(x), null);
});

test("solo pasan las peticiones con forma exacta", () => {
  assert.deepEqual(leerPeticion({ que: "tomar", otra: 1 }), { que: "tomar" });
  assert.deepEqual(leerPeticion({ que: "paso", trabajoId: ID, paso: "Grabando la voz" }), { que: "paso", trabajoId: ID, paso: "Grabando la voz" });
  for (const x of [null, "tomar", {}, { que: "borrar", trabajoId: ID }, { que: "subir" }, { que: "subir", trabajoId: "../x" }, { que: "paso", trabajoId: ID, paso: "<b>" }, { que: "ideas", pedidoId: "1" }]) assert.equal(leerPeticion(x), null);
  assert.deepEqual(leerPeticion({ que: "fallar-ideas", pedidoId: ID, motivo: "" }), { que: "fallar-ideas", pedidoId: ID, motivo: "No se pudo hacer." });
  assert.equal(leerPeticion({ que: "fallar-ideas", trabajoId: ID }), null);
  const f = leerPeticion({ que: "fallar", trabajoId: ID, motivo: `a\n${"b".repeat(500)}` });
  assert.ok(f?.que === "fallar" && f.motivo.length <= 200 && !f.motivo.includes("\n"));
});

test("cuándo se da por perdida", () => {
  const ahora = Date.parse("2026-12-28T15:00:00Z");
  const antes = (ms: number) => new Date(ahora - ms).toISOString();
  assert.equal(sinSenal(antes(SIN_SENAL_MS - 1000), ahora), false);
  assert.equal(sinSenal(antes(SIN_SENAL_MS + 1000), ahora), true);
  assert.equal(sinSenal(null, ahora), true);
  assert.equal(apagada(antes(60_000), ahora), false);
  assert.equal(apagada(undefined, ahora), true);
});

test("el programa de la computadora habla igual que el servidor", () => {
  const py = readFileSync("agentes/puente/puente.py", "utf8");
  assert.deepEqual(JSON.parse(/^PASOS = (\[.*\])$/m.exec(py)![1]), [...PASOS]);
  // 32 bytes en base64 sin relleno son 43 letras: la forma que acepta `huellaDeLlave`.
  assert.ok(py.includes('"evp_" + secrets.token_urlsafe(32)'));
  assert.ok(py.toLowerCase().includes(`h["${CABECERA_CUENTA}"]`));
});

test("los encargos dicen dónde está la foto en cada lugar", () => {
  const c = { producto: "Crema", correccion: "Más corto", conFoto: true, dice: [], reglas: ["Sin precio"] };
  const v = { ...c, ficha: {}, gancho: "g", angulo: "a", guion: ["x"], escenas: "", estilo: { nombre: "n", descripcion: "d", base: "color", ficha: "" } } as Parameters<typeof encargoVideo>[0];
  for (const t of [encargoCorreccion(c), encargoVideo(v)]) assert.ok(t.includes("/mnt/session/uploads (producto.*)") && !t.includes("${"));
  for (const t of [encargoCorreccion(c, EN_LA_COMPUTADORA), encargoVideo(v, EN_LA_COMPUTADORA)]) assert.ok(t.includes("la carpeta entrada (producto.*)") && !t.includes("${") && !t.includes("/mnt/"));
});
