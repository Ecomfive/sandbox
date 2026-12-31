import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
import type { FichaControl } from "./control-envios";
import { armarRecibo, reciboPdf } from "./recibo-pdf";

const resumen = {
  porTienda: { NUVO: 80.3, OFERFY: 105.85, KENKU: 43.8 },
  propinas: 5,
  ajustes: 10,
  clicksi: 116.8,
  totalOceans: 244.95,
  lineas: [
    { concepto: "entrega" as const, texto: "entregas", cantidad: 95, tarifa: 3.65, total: 346.75 },
    { concepto: "fallido" as const, texto: "fallidos con evidencia", cantidad: 0, tarifa: 3.65, total: 0 },
  ],
};

const base = {
  numero: "ENV-20261119-JULY-CALLE",
  semana: "del 19 al 25 de noviembre de 2026",
  fechaPago: "2026-11-26",
  formaPago: "Transferencia",
  nombreCompleto: "Nombre Completo",
  nombre: "July Calle",
  cedula: "8-000-000",
  resumen,
  firmadoEn: "26/11/2026 10:42",
  codigo: "ABCD1234",
  firma: null,
};

test("lo mandado antes del 31 dic: tiendas de Oceans en orden, propinas, ajustes con su motivo y ClickSi fuera", () => {
  const d = armarRecibo({
    ...base,
    ajustes: [
      { tipo: "propina", monto: 5, motivo: "Propina" },
      { tipo: "ajuste", monto: 10, motivo: "Reconocimiento" },
    ],
  });
  assert.deepEqual(
    d.lineas.map((l) => l.detalle),
    ["Envíos Oferfy", "Envíos Kenku", "Envíos Nuvo", "Propinas", "Reconocimiento"],
  );
  assert.equal(d.fechaPago, "26/11/2026");
  assert.equal(d.explicacion, "95 entregas × $3.65. Lo de ClickSi ($116.80) lo paga ClickSi aparte y no va en este recibo.");
});

test("el PDF del recibo se arma en una página", async () => {
  const bytes = await reciboPdf(armarRecibo({ ...base, nombreCompleto: "Aníbal Pérez", ajustes: [] }));
  const doc = await PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), 1);
});

test("cada propina y ajuste va dentro de su tienda, y con varias fichas hay una columna por ficha", () => {
  const nuevo = {
    porTienda: { OFERFY: 27, KENKU: -2 },
    propinas: 2,
    ajustes: -12,
    extras: { OFERFY: { propinas: 2, ajustes: 0 }, KENKU: { propinas: 0, ajustes: -12 } },
    sinTienda: 0,
    clicksi: 15,
    totalOceans: 25,
    lineas: [{ concepto: "entrega" as const, texto: "entregas", cantidad: 10, tarifa: 5, total: 50 }],
    fichas: [
      { titulo: "Ciudad", porTienda: { OFERFY: 17, KENKU: 10 }, extras: { OFERFY: { propinas: 2, ajustes: 0 } }, clicksi: 5 },
      { titulo: "Zona 5", porTienda: { OFERFY: 10 }, extras: {}, clicksi: 10 },
    ] as unknown as FichaControl[],
  };
  const ajustes = [{ tipo: "ajuste" as const, monto: -12, motivo: "Paquete perdido #1", tienda: "KENKU" }];
  const d = armarRecibo({ ...base, resumen: nuevo, ajustes });
  assert.deepEqual(d.columnas, ["Ciudad", "Zona 5", "Propinas y ajustes"]);
  assert.deepEqual(d.lineas, [
    { detalle: "Envíos Oferfy", celdas: [15, 10, 2], monto: 27 },
    { detalle: "Envíos Kenku", celdas: [10, 0, -12], monto: -2 },
  ]);
  // Cada renglón cuadra con sus columnas, y todos con el total.
  for (const l of d.lineas) assert.equal(l.celdas!.reduce((x, n) => x + n, 0), l.monto);
  assert.equal(d.lineas.reduce((x, l) => x + l.monto, 0), d.total);
  assert.equal(d.explicacion, "10 entregas × $5.00. Ajustes: -$12.00 Kenku, Paquete perdido #1. Lo de ClickSi ($15.00: Ciudad $5.00, Zona 5 $10.00) lo paga ClickSi aparte y no va en este recibo.");
  // Con una sola ficha: los envíos y lo de más.
  const sola = armarRecibo({ ...base, resumen: { ...nuevo, fichas: [] }, ajustes });
  assert.deepEqual(sola.columnas, ["Envíos", "Propinas y ajustes"]);
  assert.deepEqual(sola.lineas[0].celdas, [25, 2]);
});

test("un recibo con muchos ajustes sigue en otra hoja, sin escribir encima de la firma", async () => {
  const ajustes = Array.from({ length: 30 }, (_, i) => ({ tipo: "ajuste" as const, monto: 1, motivo: `Reconocimiento por la venta número ${i + 1} de la semana` }));
  const doc = await PDFDocument.load(await reciboPdf(armarRecibo({ ...base, ajustes })));
  assert.equal(doc.getPageCount(), 2);
});
