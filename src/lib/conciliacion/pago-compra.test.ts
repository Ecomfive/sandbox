import assert from "node:assert/strict";
import { test } from "node:test";
import { emparejar, type LineaEmp, type PagoCompraEmp } from "./emparejar";
import { clavePagoCompra, descripcionDeOrden, desglosePago, pagosDeClaves, type OrdenDelPago } from "./pago-compra";

const orden = (id: string, monto: number, extra: Partial<OrdenDelPago> = {}): OrdenDelPago => ({
  id,
  pago: 1,
  monto,
  codigo: `ECOM01-0${id}`,
  orden: `OC-${id}`,
  proveedor: "Shen Zhen",
  producto: null,
  ...extra,
});
const linea = (monto: number, fecha = "2026-12-09"): LineaEmp => ({ id: "l1", fecha, monto, descripcion: "TRANSFERENCIA INTERNACIONAL", referencia: null, referenciaExtra: null, clase: "otro" as LineaEmp["clase"] });
const pago = (total: number, dia = "2026-12-09"): PagoCompraEmp => ({ id: "p1", dia, total, ordenes: 8, referencia: null });
const proponer = (l: LineaEmp, p: PagoCompraEmp[]) => emparejar([l], { movimientos: [], cobros: [], ordenes: [], pagosCompra: p }).elegidas;

test("desglose: una línea por orden y sin diferencia si el banco coincide", () => {
  const d = desglosePago("p1", 300, [orden("300", 100), orden("301", 200)]);
  assert.equal(d.length, 2);
  assert.deepEqual(d.map((x) => x.monto), [100, 200]);
  assert.ok(d.every((x) => x.tipo === null));
  assert.equal(d[0].clave, clavePagoCompra("p1", "300"));
});

test("desglose: el banco cobró de más → diferencia en contra; la suma da el banco", () => {
  const d = desglosePago("p1", 9728.3, [orden("300", 5000), orden("301", 4716)]);
  const dif = d.at(-1)!;
  assert.equal(dif.tipo, "en_contra");
  assert.equal(dif.monto, 12.3);
  assert.equal(Math.round(d.reduce((a, x) => a + x.monto, 0) * 100), 972830);
  assert.match(dif.descripcion, /ECOM01-0300, ECOM01-0301/);
});

test("desglose: el banco cobró de menos → diferencia a favor", () => {
  const d = desglosePago("p1", -995, [orden("300", 1000)]);
  assert.equal(d.at(-1)!.tipo, "a_favor");
  assert.equal(d.at(-1)!.monto, 5);
});

test("desglose: sin órdenes no crea nada (ni la diferencia sola)", () => {
  assert.deepEqual(desglosePago("p1", 100, []), []);
});

test("la descripción lleva el código, la orden, el proveedor y qué pago es", () => {
  assert.equal(descripcionDeOrden(orden("300", 1, { pago: 2, producto: "Crema" })), "Pago a proveedor · ECOM01-0300 · OC-300 · Shen Zhen · segundo pago · Crema");
  assert.equal(descripcionDeOrden(orden("300", 1, { codigo: null, proveedor: " " })), "Pago a proveedor · OC-300 · primer pago");
});

test("pagosDeClaves saca el id del pago de las claves del libro", () => {
  assert.deepEqual([...pagosDeClaves(["conc-pago:abc:m1", "conc-pago:abc:dif", "conc:xyz", null])], ["abc"]);
});

test("un débito por la suma exacta propone el pago, sin confirmarlo solo", () => {
  const [p] = proponer(linea(-9716), [pago(9716)]);
  assert.equal(p.partes[0].clase, "pago_compra");
  assert.equal(p.partes[0].monto, -9716);
  assert.equal(p.auto, false);
  assert.match(p.detalle, /8 órdenes/);
});

test("acepta una diferencia pequeña y la dice; rechaza una grande, otro día lejano o un crédito", () => {
  const [p] = proponer(linea(-9728.3), [pago(9716)]);
  assert.match(p.detalle, /diferencia de 12\.30 de más/);
  assert.equal(proponer(linea(-11000), [pago(9716)]).length, 0);
  assert.equal(proponer(linea(-9716, "2026-12-20"), [pago(9716)]).length, 0);
  assert.equal(proponer(linea(9716), [pago(9716)]).length, 0);
});

test("el exacto gana a uno con diferencia", () => {
  const [p] = proponer(linea(-1000), [{ ...pago(990), id: "otro" }, pago(1000)]);
  assert.equal(p.partes[0].id, "p1");
});
