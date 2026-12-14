import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
import { diaPdf, nombreArchivoPagoLote, pagoLoteAPdf, quienPagaLote, type FilaPagoLotePdf } from "./pago-lote-pdf";

const fila = (i: number, o: Partial<FilaPagoLotePdf> = {}): FilaPagoLotePdf => ({
  orden: `OC-${900 + i}`,
  codigo: `ECOM03-0${170 + i}`,
  productos: ["Colágeno Bio-Peptides en polvo NEOCELL"],
  pais: "CR",
  unidades: 1000 + i,
  pago: 2,
  quien: "finanzas_cr",
  monto: 100.5,
  ...o,
});

test("el día se lee día/mes/año", () => {
  assert.equal(diaPdf("2026-12-10"), "10/12/2026");
});

test("quién paga: uno solo, varios o sin asignar", () => {
  assert.match(quienPagaLote([fila(1), fila(2)]), /^Finanzas CR/);
  assert.match(quienPagaLote([fila(1), fila(2, { quien: "finanzas_pa" })]), / \/ /);
  assert.equal(quienPagaLote([fila(1, { quien: null })]), "Sin asignar");
});

test("el nombre del archivo lleva el día y la referencia limpia", () => {
  assert.equal(nombreArchivoPagoLote("2026-12-10", "S08994"), "pago-lote-2026-12-10-S08994.pdf");
  assert.equal(nombreArchivoPagoLote("2026-12-10", " Ref/ACH  #12 "), "pago-lote-2026-12-10-Ref-ACH-12.pdf");
  assert.equal(nombreArchivoPagoLote("2026-12-10", null), "pago-lote-2026-12-10.pdf");
});

test("arma el PDF: una hoja con pocas órdenes y más hojas con muchas", async () => {
  const datos = { dia: "2026-12-10", referencia: "S08994", registradoPor: "Francis Aponte", comprobante: "comprobante.pdf" };
  const corto = await PDFDocument.load(await pagoLoteAPdf({ ...datos, filas: [fila(1), fila(2, { monto: null, productos: [] })] }));
  assert.equal(corto.getPageCount(), 1);
  const largo = await PDFDocument.load(await pagoLoteAPdf({ ...datos, filas: Array.from({ length: 60 }, (_, i) => fila(i)) }));
  assert.ok(largo.getPageCount() >= 2);
});
