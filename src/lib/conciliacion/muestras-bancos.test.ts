import assert from "node:assert/strict";
import test from "node:test";
import { parseExtracto } from "@/lib/extractos/parse";
import { leerHoja } from "./leer-excel";

// Datos inventados con la forma de los archivos que bajan los bancos (diciembre 2026). Sin nombres ni montos reales.

test("el Excel de movimientos de BAC: 12 filas de encabezado antes de los títulos y el resumen al final", () => {
  const vacia = Array(11).fill(null);
  const filas = [
    vacia,
    [null, null, null, null, "DETALLE DE MOVIMIENTOS DEL PERÍODO"],
    vacia, vacia,
    ["Encabezado"],
    ["Nombre", "EMPRESA DEMO, S.A.", null, null, null, null, null, "Saldo Inicial", null, "100.00"],
    ["Producto", "100000001", null, null, null, "USD", null, "Saldo en Libros", null, "150.00"],
    ["Fecha", "2026-12-03"],
    ["Mensaje"],
    vacia, vacia, vacia,
    ["Fecha", "Referencia", null, "Código", "Descripción", null, null, "Débitos", "Créditos", "Balance*"],
    [null, null, null, null, "Saldo Inicial", null, null, null, null, "100.00"],
    ["01/12/2026", "400000001", null, "DF", "DEPOSITO EN EFECTIVO", null, null, "0.00", "60.00", "160.00"],
    ["02/12/2026", "8000001", null, "FE", "COMISION", null, null, "10.00", "0.00", "150.00"],
    vacia,
    ["Cuadro de Resumen"],
    ["Código", "Código Movimiento", null, null, null, null, null, "Cantidad", "Montos", "Cantidad", "Montos"],
    ["DF", "Deposito en efectivo", null, null, null, null, null, "0", 0, "1", 60],
  ];
  const h = leerHoja("Report1", filas)!;
  assert.equal(h.formato, "bac");
  assert.deepEqual(h.lineas.map((l) => [l.fecha, l.monto, l.saldo]), [["2026-12-01", 60, 160], ["2026-12-02", -10, 150]]);
  // Solo la fila del saldo inicial queda descartada: el cuadro de resumen no se lee.
  assert.equal(h.descartadas.length, 1);
});

test("la tarjeta de crédito de Banco General: cargos salen, pagos entran", () => {
  const filas = [
    ["", "", "", "", "", "", "", ""],
    ["Movimientos de tarjetas de crédito"],
    ["**** 0000  VISA DEMO"],
    [""], [""], [""],
    ["Cuenta", "Tarjeta \t", "Fecha transacción", "Fecha proceso", "Descripción ", "Referencia", "Cargos (Db)", "Pagos (Cr)"],
    ["**** 0000", "**** 0000", "01/12/2026", "01/12/2026", "GRACIAS POR SU PAGO", "VT0001", "", 300],
    ["**** 0000", "**** 1111", "30/11/2026", "01/12/2026", "SERVICIO DEMO", "VT0002", 25.5, ""],
  ];
  const h = leerHoja("BGRCardExcelReport", filas)!;
  assert.equal(h.formato, "generico");
  assert.deepEqual(h.lineas.map((l) => [l.fecha, l.monto, l.referencia]), [["2026-12-01", 300, "VT0001"], ["2026-11-30", -25.5, "VT0002"]]);
});

test("el CSV de Yappy en UTF-8 sin BOM: «mié» y «mar» antes de la fecha", () => {
  const csv = [
    "Fecha;Hora;Referencia;Nombre del cliente;Celular;Comentario;Estado;Punto de cobro;Identificador;Motivo de pago;Sub-Total;Propina;Descuento;Impuesto;Total;ID Grupo;ID Caja;ID Recurrencia",
    "mié 02/12/2026;15:04:48;AAAAA-00000001;CLIENTE DEMO ;+50760000000;;Procesada;tiendademo;-;-;.00;.00;.00;.00;32.90;-;-;-",
    "mar 01/12/2026;16:45:53;BBBBB-00000002;CLIENTA DEMO;+50760000001;pago;Procesada;tiendademo;-;-;.00;.00;.00;.00;1,059.99;-;-;-",
  ].join("\r\n");
  const bytes = new TextEncoder().encode(csv);
  const { headers, filas } = parseExtracto(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  assert.equal(filas[0][3], "CLIENTE DEMO ");
  const h = leerHoja("transacciones_yappy", [headers, ...filas])!;
  assert.equal(h.formato, "yappy");
  assert.deepEqual(h.cobros.map((c) => [c.fecha, c.monto_bruto]), [["2026-12-02", 32.9], ["2026-12-01", 1059.99]]);
  assert.equal(h.descartadas.length, 0);
});

test("un CSV en Windows-1252 también se lee", () => {
  // «Descripción» con ó en Latin-1 (0xF3).
  const bytes = new Uint8Array([...new TextEncoder().encode("Fecha,Descripci"), 0xf3, ...new TextEncoder().encode("n,Monto\r\n01/12/2026,PAGO,10.00")]);
  const { headers } = parseExtracto(bytes.buffer);
  assert.equal(headers[1], "Descripción");
});
