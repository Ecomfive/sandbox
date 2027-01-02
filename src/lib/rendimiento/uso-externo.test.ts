import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { enActividadDelSistema, VERSION_EXTENSION_USO, versionAlDia, esMinutoExterno, limpiarSeccion, plataformaDeRutaExterna, RUTA_ICOMFLY, RUTA_SISCORE, rutaExterna, revisarLatidoExterno, usoHaceSegDeExtension } from "./uso-externo";

test("la sección se queda solo con palabras y dos partes", () => {
  assert.equal(limpiarSeccion("dashboard/orders"), "dashboard/orders");
  assert.equal(limpiarSeccion("Dashboard/Orders/lista"), "dashboard/orders");
});

test("un número, un id o algo raro no entra en la sección", () => {
  assert.equal(limpiarSeccion("orders/48213"), "orders");
  assert.equal(limpiarSeccion("orders/a3f9c2d1-77"), "orders");
  assert.equal(limpiarSeccion("cliente@correo.com/orders"), "orders");
  assert.equal(limpiarSeccion(42), "");
  assert.equal(limpiarSeccion(null), "");
});

test("un minuto trae plataforma y sección limpia", () => {
  assert.deepEqual(revisarLatidoExterno({ plataforma: "dropi", seccion: "orders/123", version: "0.1.0" }), { tipo: "minuto", plataforma: "dropi", seccion: "orders", estricto: false, version: "0.1.0" });
});

test("iComfly es una plataforma más, pero sus minutos van con los del sistema", () => {
  assert.deepEqual(revisarLatidoExterno({ plataforma: "icomfly", seccion: "admin/chats", estricto: true, version: "0.3.0" }), { tipo: "minuto", plataforma: "icomfly", seccion: "admin/chats", estricto: true, version: "0.3.0" });
  assert.equal(enActividadDelSistema("icomfly"), true);
  assert.equal(enActividadDelSistema("dropi"), false);
  assert.equal(esMinutoExterno(RUTA_ICOMFLY), true);
  assert.equal(esMinutoExterno("/tienda-pedidos"), false);
  // Solo `true` cuenta como uso estricto: cualquier otra cosa no.
  assert.equal(revisarLatidoExterno({ plataforma: "icomfly", estricto: "true" }) && (revisarLatidoExterno({ plataforma: "icomfly", estricto: "true" }) as { estricto: boolean }).estricto, false);
  // El uso estricto del sistema es de hasta 75 s: lo que anota la extensión queda de un lado o del otro.
  assert.equal(usoHaceSegDeExtension(true) <= 75, true);
  assert.equal(usoHaceSegDeExtension(false) > 75, true);
});

test("sin plataforma es solo la señal de que la extensión está puesta", () => {
  assert.deepEqual(revisarLatidoExterno({ version: "0.1.0" }), { tipo: "senal", version: "0.1.0" });
});

test("una plataforma desconocida o un cuerpo raro se rechaza", () => {
  assert.equal(revisarLatidoExterno({ plataforma: "facebook", seccion: "" }), null);
  assert.equal(revisarLatidoExterno("hola"), null);
  assert.equal(revisarLatidoExterno(null), null);
});

test("una versión rara no se guarda", () => {
  assert.deepEqual(revisarLatidoExterno({ version: "<script>" }), { tipo: "senal", version: null });
});

test("la versión que se exige es la del manifiesto de la extensión", () => {
  const manifiesto = JSON.parse(readFileSync(fileURLToPath(new URL("../../../extension/ecomfive-uso/manifest.json", import.meta.url)), "utf8")) as { version: string };
  assert.equal(VERSION_EXTENSION_USO, manifiesto.version);
});

test("una extensión está al día con la versión de ahora o una más nueva; sin versión o rara, no", () => {
  assert.equal(versionAlDia("0.3.0"), true);
  assert.equal(versionAlDia("0.3.1"), true);
  assert.equal(versionAlDia("0.10.0"), true);
  assert.equal(versionAlDia("1.0"), true);
  assert.equal(versionAlDia("0.2.0"), false);
  assert.equal(versionAlDia("0.2.9"), false);
  assert.equal(versionAlDia(null), false);
  assert.equal(versionAlDia("<script>"), false);
  assert.equal(versionAlDia("0.2.0", "0.2.0"), true);
});

test("Servientrega (SISCORE) también va con los minutos del sistema, con su propia ruta", () => {
  assert.deepEqual(revisarLatidoExterno({ plataforma: "siscore", seccion: "informes", estricto: true, version: "0.3.0" }), { tipo: "minuto", plataforma: "siscore", seccion: "informes", estricto: true, version: "0.3.0" });
  assert.equal(enActividadDelSistema("siscore"), true);
  assert.equal(rutaExterna("siscore"), RUTA_SISCORE);
  assert.equal(plataformaDeRutaExterna(RUTA_SISCORE), "siscore");
  assert.equal(plataformaDeRutaExterna(RUTA_ICOMFLY), "icomfly");
  assert.equal(plataformaDeRutaExterna("/tienda-pedidos/logistica"), null);
  assert.equal(esMinutoExterno(RUTA_SISCORE), true);
});
