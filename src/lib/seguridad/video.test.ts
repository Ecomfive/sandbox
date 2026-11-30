import assert from "node:assert/strict";
import test from "node:test";
import { detectarVideo } from "./video";

const caja = (marca: string) => new Uint8Array([0, 0, 0, 0x20, ...Buffer.from("ftyp"), ...Buffer.from(marca), 0, 0, 0, 0]);

test("videos por su firma: MP4 de Android, MOV de iPhone y WebM", () => {
  assert.deepEqual(detectarVideo(caja("isom")), { tipo: "video/mp4", extension: "mp4" });
  assert.deepEqual(detectarVideo(caja("mp42")), { tipo: "video/mp4", extension: "mp4" });
  assert.deepEqual(detectarVideo(caja("qt  ")), { tipo: "video/quicktime", extension: "mov" });
  assert.deepEqual(detectarVideo(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2])), { tipo: "video/webm", extension: "webm" });
});

test("lo que empieza parecido pero no es video no pasa: HEIC, AVIF, M4A, JPG, texto", () => {
  assert.equal(detectarVideo(caja("heic")), null);
  assert.equal(detectarVideo(caja("avif")), null);
  assert.equal(detectarVideo(caja("M4A ")), null);
  assert.equal(detectarVideo(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), null);
  assert.equal(detectarVideo(new Uint8Array(Buffer.from("<html><script>"))), null);
  assert.equal(detectarVideo(new Uint8Array([0, 0, 0])), null);
});
