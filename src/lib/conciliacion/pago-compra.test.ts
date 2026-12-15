import assert from "node:assert/strict";
import { test } from "node:test";
import { emparejar, type LineaEmp, type PagoCompraEmp } from "./emparejar";
import { TIPOS_DESGLOSE, clavePagoCompra, descripcionDeOrden, desglosePago, pagosDeClaves, revisarCargos, type OrdenDelPago } from "./pago-compra";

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

test("desglose: el total del banco informativo y una línea por orden ya clasificada; sin diferencia si coincide", () => {
  const d = desglosePago("p1", 300, [orden("300", 100), orden("301", 200)], "compra", "S54641");
  assert.deepEqual(d.map((x) => [x.parte, x.monto]), [["total", 300], ["orden", 100], ["orden", 200]]);
  const [total, o1] = d;
  assert.deepEqual([total.unidad, total.tipo, total.enEerr, total.enFlujo], ["INFORMACIÓN", "total", false, false]);
  assert.match(total.descripcion, /S54641 · 2 órdenes · ECOM01-0300, ECOM01-0301/);
  assert.deepEqual([o1.unidad, o1.tipo, o1.enEerr, o1.enFlujo], ["ECOMFIVE", "compra", false, true]);
  assert.equal(o1.clave, clavePagoCompra("p1", "300"));
  assert.equal(total.clave, clavePagoCompra("p1", "total"));
});

test("desglose de un pago al financista: cada orden sale como devolución al financista", () => {
  const d = desglosePago("f1", 24472.8, [orden("300", 24472.8, { orden: "PAG-0002", proveedor: null })], "financiamiento", "PAG-0002");
  assert.equal(d[1].tipo, "financiamiento");
  assert.equal(d[1].descripcion, "Devolución al financista · PAG-0002 · ECOM01-0300");
  assert.match(d[0].descripcion, /^Transferencia al financista · PAG-0002/);
  assert.deepEqual(TIPOS_DESGLOSE.financiamiento, ["Importación - Devolución al financista", "Importación - Compra de mercancia PAGO PRESTAMO"]);
});

test("desglose: el banco cobró de más → diferencia de cambio en contra, en el EERR; órdenes + diferencia dan el banco", () => {
  const d = desglosePago("p1", 9728.3, [orden("300", 5000), orden("301", 4716)]);
  const dif = d.at(-1)!;
  assert.deepEqual([dif.tipo, dif.monto, dif.unidad, dif.enEerr, dif.enFlujo], ["en_contra", 12.3, "ECOMFIVE", true, true]);
  assert.equal(Math.round(d.filter((x) => x.parte !== "total").reduce((a, x) => a + x.monto, 0) * 100), 972830);
  assert.match(dif.descripcion, /ECOM01-0300, ECOM01-0301/);
});

test("desglose: el banco cobró de menos → diferencia a favor", () => {
  const d = desglosePago("p1", -995, [orden("300", 1000)]);
  assert.equal(d.at(-1)!.tipo, "a_favor");
  assert.equal(d.at(-1)!.monto, 5);
});

test("desglose: sin órdenes no crea nada (ni el total ni la diferencia)", () => {
  assert.deepEqual(desglosePago("p1", 100, []), []);
});

test("un pago de Financiamientos se propone como pago al financista", () => {
  const [p] = proponer(linea(-24472.8), [{ id: "f1", dia: "2026-12-09", total: 24472.8, ordenes: 3, referencia: null, origen: "financiamiento", codigo: "PAG-0002" }]);
  assert.equal(p.partes[0].clase, "pago_financiamiento");
  assert.match(p.detalle, /Pago al financista PAG-0002/);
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

test("comisión de la transferencia: sale en su línea de Comisiones bancarias con su ITBMS y el resto queda como diferencia", () => {
  const ordenes = [orden("300", 5000), orden("301", 4716)];
  const d = desglosePago("p1", 9758.3, ordenes, "compra", null, { comision: 35, itbms: 2.45 });
  const comision = d.find((x) => x.parte === "comision")!;
  assert.deepEqual([comision.monto, comision.itbms, comision.tipo, comision.unidad, comision.enEerr, comision.enFlujo], [37.45, 2.45, "comision", "ECOMFIVE", true, true]);
  assert.equal(comision.clave, clavePagoCompra("p1", "comision"));
  const dif = d.find((x) => x.parte === "en_contra")!;
  assert.equal(dif.monto, 4.85);
  // Órdenes + comisión + diferencia dan exactamente lo del banco.
  assert.equal(Math.round(d.filter((x) => x.parte !== "total").reduce((a, x) => a + x.monto * 100, 0)), 975830);
  // Si la comisión explica todo lo que sobra, no hay línea de diferencia.
  assert.equal(desglosePago("p1", 9753.45, ordenes, "compra", null, { comision: 35, itbms: 2.45 }).some((x) => x.parte === "en_contra" || x.parte === "a_favor"), false);
  assert.deepEqual(TIPOS_DESGLOSE.comision, ["Comisiones bancarias"]);
});

test("revisar la comisión: vacío no cambia nada, no pasa de lo que sobra y el ITBMS pide comisión", () => {
  const ordenes = [{ monto: 5000 }, { monto: 4716 }];
  assert.deepEqual(revisarCargos(9758.3, ordenes, undefined), { cargos: null });
  assert.deepEqual(revisarCargos(9758.3, ordenes, { comision: 0, itbms: 0 }), { cargos: null });
  assert.deepEqual(revisarCargos(9758.3, ordenes, { comision: 35, itbms: 2.45 }), { cargos: { comision: 35, itbms: 2.45 } });
  assert.ok("error" in revisarCargos(9758.3, ordenes, { comision: 50, itbms: 0 }));
  assert.ok("error" in revisarCargos(9716, ordenes, { comision: 1, itbms: 0 }));
  assert.ok("error" in revisarCargos(9758.3, ordenes, { comision: 0, itbms: 2 }));
  assert.ok("error" in revisarCargos(9758.3, ordenes, { comision: -1, itbms: 0 }));
  assert.ok("error" in revisarCargos(9758.3, ordenes, { comision: "x", itbms: 0 }));
});

test("desglose: cada línea (órdenes, comisión y diferencia) lleva la referencia del pago y la del banco, sin repetirlas", () => {
  const d = desglosePago("p1", 320, [orden("300", 100), orden("301", 200)], "financiamiento", "PAG-0002", { comision: 5, itbms: 0.35 }, "S54585");
  for (const x of d) {
    assert.match(x.descripcion, /PAG-0002/, x.parte);
    assert.match(x.descripcion, /S54585/, x.parte);
    assert.equal(x.descripcion.match(/PAG-0002/g)?.length, 1, x.parte);
    assert.ok(x.descripcion.length <= 500);
  }
  // Sin referencias no agrega nada.
  assert.doesNotMatch(desglosePago("p1", 300, [orden("300", 300)])[1].descripcion, /ref\./);
});
