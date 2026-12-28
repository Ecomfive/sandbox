import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { unirEnPdf } from "./unir-pdf";

/** Un JPEG de 2 × 1 píxeles (ancho), válido. */
const JPEG = Uint8Array.from(
  Buffer.from(
    "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAIBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//aAAgBAQAAAAE//9k=",
    "base64",
  ),
);

async function pdfDe(hojas: number): Promise<Uint8Array> {
  const d = await PDFDocument.create();
  for (let i = 0; i < hojas; i++) d.addPage([200, 300]);
  return d.save();
}

test("une los PDF y las imágenes en el orden dado", async () => {
  const r = await unirEnPdf([
    { nombre: "a.pdf", tipo: "pdf", bytes: await pdfDe(2) },
    { nombre: "foto.jpg", tipo: "imagen", bytes: JPEG },
    { nombre: "b.pdf", tipo: "pdf", bytes: await pdfDe(1) },
  ]);
  assert.equal(r.paginas, 4);
  assert.deepEqual(r.fallidos, []);
  const hojas = (await PDFDocument.load(r.bytes)).getPages().map((h) => [h.getWidth(), h.getHeight()]);
  assert.deepEqual(hojas, [[200, 300], [200, 300], [792, 612], [200, 300]]);
});

test("un archivo dañado se anota y los demás siguen", async () => {
  const r = await unirEnPdf([
    { nombre: "roto.pdf", tipo: "pdf", bytes: new TextEncoder().encode("esto no es un PDF") },
    { nombre: "bien.pdf", tipo: "pdf", bytes: await pdfDe(1) },
  ]);
  assert.equal(r.paginas, 1);
  assert.deepEqual(r.fallidos, ["roto.pdf"]);
});

test("si nada sirve no hay PDF", async () => {
  const r = await unirEnPdf([{ nombre: "roto.jpg", tipo: "imagen", bytes: new Uint8Array([1, 2, 3]) }]);
  assert.equal(r.paginas, 0);
  assert.equal(r.bytes.length, 0);
  assert.deepEqual(r.fallidos, ["roto.jpg"]);
});
