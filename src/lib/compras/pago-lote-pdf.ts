// El PDF imprimible de un pago por lote de «Pagos asignados» (14 dic 2026, pedido de Hernán): Finanzas paga varias órdenes con una sola transferencia y necesita la hoja con
// las órdenes de ese pago (orden, código de compra, producto, país, unidades, qué pago es y el monto), el total, la referencia y las firmas. Se arma en el navegador con pdf-lib.
// Lógica sin React, con prueba.

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { partirEnLineas, textoPdf } from "../tabla/pdf";
import { etiquetaQuienPaga, totalDePagos } from "./pagos-finanzas";

const ANCHO = 595.28;
const ALTO = 841.89;
const MARGEN = 30;
const UTIL = ANCHO - MARGEN * 2;
/** Lo que queda libre abajo de cada hoja para el pie (total, firmas y número de hoja). */
const PIE = 92;

const TAM = 7.5;
const LINEA = 9;
const TEXTO = rgb(0.09, 0.09, 0.11);
const GRIS = rgb(0.45, 0.45, 0.47);
const CABECERA = rgb(0.93, 0.91, 0.98);
const CEBRA = rgb(0.975, 0.975, 0.98);
const BORDE = rgb(0.75, 0.75, 0.77);

export interface FilaPagoLotePdf {
  orden: string;
  codigo: string | null;
  productos: string[];
  pais: string | null;
  unidades: number | null;
  /** 1 = primer pago al proveedor; 2 = pago por la mercancía recibida. */
  pago: number;
  quien: string | null;
  monto: number | null;
}

export interface PagoLotePdf {
  /** El día del pago (AAAA-MM-DD). */
  dia: string;
  referencia: string | null;
  /** Quién lo registró en el sistema. */
  registradoPor: string | null;
  /** El nombre del archivo del comprobante, si tiene. */
  comprobante: string | null;
  filas: FilaPagoLotePdf[];
}

const dinero = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const entero = (n: number) => n.toLocaleString("en-US");

/** «2026-12-10» → «10/12/2026». */
export function diaPdf(d: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : d;
}

/** Quién paga el lote: el de Finanzas de las órdenes; si son de varios, se nombran todos. */
export function quienPagaLote(filas: readonly Pick<FilaPagoLotePdf, "quien">[]): string {
  const quienes = [...new Set(filas.map((f) => f.quien).filter((q): q is string => !!q))];
  return quienes.length ? quienes.map(etiquetaQuienPaga).join(" / ") : "Sin asignar";
}

/** «pago-lote-2026-12-10-S08994.pdf»: el día y la referencia (solo letras, números y guiones), para encontrarlo después. */
export function nombreArchivoPagoLote(dia: string, referencia: string | null): string {
  const ref = (referencia ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return `pago-lote-${dia}${ref ? `-${ref}` : ""}.pdf`;
}

/** El PDF del pago por lote, A4 vertical; si las órdenes no caben en una hoja sigue en las siguientes con el encabezado de la tabla. */
export async function pagoLoteAPdf(p: PagoLotePdf): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(textoPdf(`Pago del ${diaPdf(p.dia)}${p.referencia ? ` - Ref. ${p.referencia}` : ""}`));
  doc.setAuthor("Ecomfive");
  doc.setCreator("Ecomfive Business OS");
  const fuente = await doc.embedFont(StandardFonts.Helvetica);
  const negrita = await doc.embedFont(StandardFonts.HelveticaBold);

  // Columnas: # | orden | código | producto | país | unidades | pago | monto.
  const w = { num: 20, orden: 54, codigo: 66, pais: 30, unidades: 46, pago: 72, monto: 66 };
  const wProducto = UTIL - (w.num + w.orden + w.codigo + w.pais + w.unidades + w.pago + w.monto);
  const xs = [MARGEN];
  for (const ancho of [w.num, w.orden, w.codigo, wProducto, w.pais, w.unidades, w.pago, w.monto]) xs.push(xs[xs.length - 1] + ancho);
  const [x0, xOrden, xCodigo, xProducto, xPais, xUnidades, xPago, xMonto, xFin] = xs;

  const medir = (s: string, f: PDFFont = fuente, tam = TAM) => f.widthOfTextAtSize(s, tam);
  const izquierda = (pg: PDFPage, t: string, x: number, y: number, f: PDFFont = fuente, tam = TAM) => pg.drawText(textoPdf(t), { x, y, size: tam, font: f, color: TEXTO });
  const derecha = (pg: PDFPage, t: string, hasta: number, y: number, f: PDFFont = fuente, tam = TAM) => pg.drawText(textoPdf(t), { x: hasta - medir(textoPdf(t), f, tam) - 4, y, size: tam, font: f, color: TEXTO });
  const centro = (pg: PDFPage, t: string, desde: number, hasta: number, y: number, f: PDFFont = fuente, tam = TAM) =>
    pg.drawText(textoPdf(t), { x: desde + (hasta - desde - medir(textoPdf(t), f, tam)) / 2, y, size: tam, font: f, color: TEXTO });

  const total = totalDePagos(p.filas);
  const unidades = p.filas.reduce((a, f) => a + (f.unidades ?? 0), 0);
  const paginas: PDFPage[] = [];

  function cabeceraTabla(pg: PDFPage, y: number): number {
    const alto = 20;
    pg.drawRectangle({ x: x0, y: y - alto, width: UTIL, height: alto, color: CABECERA, borderColor: BORDE, borderWidth: 0.6 });
    const yt = y - alto / 2 - 2.5;
    centro(pg, "#", x0, xOrden, yt, negrita, 7);
    izquierda(pg, "ORDEN", xOrden + 4, yt, negrita, 7);
    izquierda(pg, "CÓDIGO", xCodigo + 4, yt, negrita, 7);
    izquierda(pg, "PRODUCTO", xProducto + 4, yt, negrita, 7);
    centro(pg, "PAÍS", xPais, xUnidades, yt, negrita, 7);
    derecha(pg, "UNIDADES", xPago, yt, negrita, 7);
    izquierda(pg, "PAGO", xPago + 4, yt, negrita, 7);
    derecha(pg, "MONTO", xFin, yt, negrita, 7);
    return y - alto;
  }

  function nuevaHoja(primera: boolean): { pg: PDFPage; y: number } {
    const pg = doc.addPage([ANCHO, ALTO]);
    paginas.push(pg);
    let y = ALTO - MARGEN;
    pg.drawText("ECOMFIVE", { x: MARGEN, y: y - 8, size: 8, font: fuente, color: GRIS });
    pg.drawText("PAGO A PROVEEDOR POR LOTE", { x: MARGEN, y: y - 28, size: 16, font: negrita, color: TEXTO });
    y -= 40;
    if (primera) {
      const datos: [string, string][] = [
        ["Pagado el", diaPdf(p.dia)],
        ["Referencia", p.referencia || "-"],
        ["Quién paga", quienPagaLote(p.filas)],
        ["Registrado por", p.registradoPor || "-"],
        ["Órdenes", `${p.filas.length} (${entero(unidades)} unidades)`],
        ["Comprobante", p.comprobante || "Sin comprobante"],
      ];
      // Dos columnas de datos.
      datos.forEach(([k, v], i) => {
        const x = MARGEN + (i % 2) * (UTIL / 2);
        const yy = y - 12 - Math.floor(i / 2) * 14;
        pg.drawText(textoPdf(`${k}:`), { x, y: yy, size: 8.5, font: negrita, color: TEXTO });
        const linea = partirEnLineas(textoPdf(v), (s) => medir(s, fuente, 8.5), UTIL / 2 - 82, 1)[0] ?? "";
        pg.drawText(linea, { x: x + 76, y: yy, size: 8.5, font: fuente, color: TEXTO });
      });
      y -= 12 + 14 * Math.ceil(datos.length / 2) + 4;
      // El total, bien visible.
      pg.drawRectangle({ x: MARGEN, y: y - 26, width: UTIL, height: 26, color: CABECERA, borderColor: BORDE, borderWidth: 0.6 });
      pg.drawText("TOTAL PAGADO", { x: MARGEN + 8, y: y - 17, size: 10, font: negrita, color: TEXTO });
      const t = dinero(total.total);
      pg.drawText(t, { x: xFin - medir(t, negrita, 13) - 8, y: y - 18, size: 13, font: negrita, color: TEXTO });
      y -= 36;
    } else y -= 4;
    return { pg, y: cabeceraTabla(pg, y) };
  }

  let { pg, y } = nuevaHoja(true);
  p.filas.forEach((f, i) => {
    const producto = f.productos.length ? f.productos.join(" + ") : "-";
    const lineas = partirEnLineas(textoPdf(producto), (s) => medir(s), wProducto - 8, 3);
    const alto = Math.max(18, lineas.length * LINEA + 8);
    if (y - alto < MARGEN + PIE) ({ pg, y } = nuevaHoja(false));
    if (i % 2 === 1) pg.drawRectangle({ x: x0, y: y - alto, width: UTIL, height: alto, color: CEBRA });
    pg.drawLine({ start: { x: x0, y: y - alto }, end: { x: xFin, y: y - alto }, thickness: 0.4, color: BORDE });
    const ym = y - alto / 2 - 2.5;
    centro(pg, String(i + 1), x0, xOrden, ym, fuente);
    izquierda(pg, f.orden, xOrden + 4, ym);
    izquierda(pg, f.codigo ?? "-", xCodigo + 4, ym, negrita);
    const altoTexto = lineas.length * LINEA;
    lineas.forEach((l, j) => pg.drawText(l, { x: xProducto + 4, y: y - (alto - altoTexto) / 2 - TAM - j * LINEA + 1.5, size: TAM, font: fuente, color: TEXTO }));
    centro(pg, f.pais ?? "-", xPais, xUnidades, ym);
    derecha(pg, f.unidades == null ? "-" : entero(f.unidades), xPago, ym);
    izquierda(pg, f.pago === 1 ? "Primer pago" : "Mercancía recibida", xPago + 4, ym);
    derecha(pg, f.monto == null ? "-" : dinero(f.monto), xFin, ym, negrita);
    y -= alto;
  });

  // Fila del total al final de la tabla.
  const altoTotal = 20;
  if (y - altoTotal < MARGEN + PIE) ({ pg, y } = nuevaHoja(false));
  pg.drawRectangle({ x: x0, y: y - altoTotal, width: UTIL, height: altoTotal, color: CABECERA, borderColor: BORDE, borderWidth: 0.6 });
  const yt = y - altoTotal / 2 - 3;
  izquierda(pg, `TOTAL (${p.filas.length} ${p.filas.length === 1 ? "orden" : "órdenes"})`, xOrden + 4, yt, negrita, 8);
  derecha(pg, entero(unidades), xPago, yt, negrita, 8);
  derecha(pg, dinero(total.total), xFin, yt, negrita, 8);
  if (total.sinMonto) pg.drawText(textoPdf(`${total.sinMonto} sin monto registrado: no suman al total.`), { x: MARGEN, y: y - altoTotal - 11, size: 7, font: fuente, color: GRIS });

  // Firmas en la última hoja; número de hoja en todas.
  const yFirma = MARGEN + 34;
  const firma = (texto: string, x: number) => {
    pg.drawLine({ start: { x, y: yFirma }, end: { x: x + 200, y: yFirma }, thickness: 0.5, color: TEXTO });
    pg.drawText(texto, { x, y: yFirma - 11, size: 7.5, font: fuente, color: GRIS });
  };
  firma("Elaborado por (nombre y firma)", MARGEN);
  firma("Autorizado por (nombre y firma)", xFin - 200);
  paginas.forEach((h, i) => {
    const t = `Hoja ${i + 1} de ${paginas.length}`;
    h.drawText(t, { x: xFin - medir(t, fuente, 7.5), y: MARGEN - 8, size: 7.5, font: fuente, color: GRIS });
  });
  return doc.save();
}
