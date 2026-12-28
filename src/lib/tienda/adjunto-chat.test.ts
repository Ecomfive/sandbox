import assert from "node:assert/strict";
import { test } from "node:test";
import { archivoAdmitido, queHacerAlPegar, tipoParaGuardar } from "./adjunto-chat";

test("un archivo sin tipo toma el de su extensión", () => {
  assert.equal(tipoParaGuardar({ name: "comprobante.PDF", type: "" }), "application/pdf");
  assert.equal(tipoParaGuardar({ name: "pago.xlsx", type: "application/octet-stream" }), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  assert.equal(tipoParaGuardar({ name: "captura", type: "image/png" }), "image/png");
  assert.equal(tipoParaGuardar({ name: "raro.xyz", type: "" }), undefined);
});

test("qué archivos admite el chat", () => {
  assert.equal(archivoAdmitido({ name: "a.pdf", type: "application/pdf" }), true);
  assert.equal(archivoAdmitido({ name: "a.pdf", type: "" }), true);
  assert.equal(archivoAdmitido({ name: "nota.m4a", type: "" }), true);
  assert.equal(archivoAdmitido({ name: "voz", type: "audio/webm" }), true);
  assert.equal(archivoAdmitido({ name: "programa.exe", type: "application/x-msdownload" }), false);
  assert.equal(archivoAdmitido({ name: "foto.webp", type: "image/webp" }), false);
});

test("pegar: una captura se adjunta, un PDF también, y el texto se pega como texto", () => {
  assert.equal(queHacerAlPegar(undefined, "hola"), null);
  assert.equal(queHacerAlPegar({ name: "image.png", type: "image/png" }, ""), "archivo");
  assert.equal(queHacerAlPegar({ name: "image.png", type: "image/png" }, "celdas copiadas"), "archivo");
  assert.equal(queHacerAlPegar({ name: "recibo.pdf", type: "application/pdf" }, ""), "archivo");
  assert.equal(queHacerAlPegar({ name: "recibo.pdf", type: "application/pdf" }, "recibo.pdf"), null);
  assert.equal(queHacerAlPegar({ name: "setup.exe", type: "application/x-msdownload" }, ""), "no_admitido");
  assert.equal(queHacerAlPegar({ name: "foto.webp", type: "image/webp" }, ""), "no_admitido");
});
