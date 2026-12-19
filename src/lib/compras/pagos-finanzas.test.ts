import assert from "node:assert/strict";
import test from "node:test";
import { clavePago, esPagoFinanzas, esQuienPaga, etiquetaQuienPaga, montoPrimerPago, montoSegundoPago, pendientesDeFinanzas, pendientesDePagos, revisarMarcarPagados, totalDePagos, type CompraParaPago } from "./pagos-finanzas";

const compra = (o: Partial<CompraParaPago> = {}): CompraParaPago => ({
  id: "00000000-0000-0000-0000-000000000001",
  etapa: "tracking",
  anulada: false,
  montoTotal: 2780,
  primerPago: null,
  segundoPago: 1390,
  pagadoAProveedor: 1390,
  pago1Quien: null,
  pago2Quien: null,
  ...o,
});

test("el primer pago: el anotado; si no, total − segundo; si no, lo pagado al proveedor", () => {
  assert.equal(montoPrimerPago(compra({ primerPago: 890 })), 890);
  assert.equal(montoPrimerPago(compra()), 1390);
  assert.equal(montoPrimerPago(compra({ montoTotal: null, segundoPago: null, pagadoAProveedor: 500 })), 500);
  assert.equal(montoPrimerPago(compra({ montoTotal: null, segundoPago: null, pagadoAProveedor: null })), null);
});

test("el segundo pago: el anotado; si no, total − primero", () => {
  assert.equal(montoSegundoPago(compra()), 1390);
  assert.equal(montoSegundoPago(compra({ segundoPago: null, primerPago: 1000 })), 1780);
  assert.equal(montoSegundoPago(compra({ segundoPago: null, montoTotal: null })), null);
});

test("a Finanzas le sale solo lo asignado a ella y sin marcar pagado; el segundo pago, solo con la mercancía en bodega", () => {
  const a = compra({ id: "a", pago1Quien: "finanzas_pa", pago2Quien: "finanzas_pa" });
  const b = compra({ id: "b", pago1Quien: null, pago2Quien: "finanzas_mx", etapa: "en_bodega" });
  const c = compra({ id: "c", pago1Quien: "finanzas_cr", etapa: "en_bodega" });
  const d = compra({ id: "d", pago1Quien: "finanzas_pa", anulada: true });
  const e = compra({ id: "e", pago2Quien: "finanzas_cr", etapa: "completado" });
  const f = compra({ id: "f", pago1Quien: "finanzas_mx", etapa: "descartado" });
  const r = pendientesDeFinanzas([a, b, c, d, e, f], new Set([clavePago("c", 1)]));
  assert.deepEqual(r.primeros.map((p) => p.compra.id), ["a"]);
  assert.deepEqual(r.recibida.map((p) => [p.compra.id, p.monto]), [["b", 1390], ["e", 1390]]);
});

test("quién paga: las tres de Finanzas, una por país (9 dic 2026, pedido de Francis); lo demás queda sin asignar", () => {
  assert.equal(etiquetaQuienPaga("finanzas_pa"), "Finanzas PA (María José)");
  assert.equal(etiquetaQuienPaga("finanzas_mx"), "Finanzas MX (Andreina)");
  assert.equal(etiquetaQuienPaga("finanzas_cr"), "Finanzas CR (Yanixia)");
  assert.equal(etiquetaQuienPaga("finanzas_ve"), "Finanzas VE");
  assert.equal(etiquetaQuienPaga("deuda_pais"), "Pago deuda de otro país");
  assert.equal(etiquetaQuienPaga("prestamo_pais"), "Préstamo de otro país");
  assert.equal(etiquetaQuienPaga("tarjeta"), "Tarjeta");
  assert.equal(etiquetaQuienPaga("inventado"), "Sin asignar");
  assert.ok(esPagoFinanzas("finanzas_hn"));
  assert.ok(!esPagoFinanzas("financiamiento"));
  assert.ok(!esPagoFinanzas("tarjeta"));
  assert.equal(etiquetaQuienPaga(null), "Sin asignar");
  assert.ok(esPagoFinanzas("finanzas_mx"));
  assert.ok(!esPagoFinanzas("finanzas"));
  assert.ok(!esPagoFinanzas(null));
});

test("el total suma lo que tiene monto y cuenta lo que no", () => {
  assert.deepEqual(totalDePagos([{ monto: 10.1 }, { monto: null }, { monto: 5.25 }]), { total: 15.35, sinMonto: 1 });
});

test("marcar pagados: día válido y no futuro, y cada pago con su monto", () => {
  const id = "00000000-0000-0000-0000-00000000000a";
  assert.deepEqual(revisarMarcarPagados([{ compraId: id, pago: 1, monto: 10.555 }], "2026-12-05", "2026-12-05"), { dia: "2026-12-05", pagos: [{ compraId: id, pago: 1, monto: 10.56 }] });
  assert.ok("error" in revisarMarcarPagados([], "2026-12-05", "2026-12-05"));
  assert.ok("error" in revisarMarcarPagados([{ compraId: id, pago: 1, monto: 10 }], "2026-12-06", "2026-12-05"));
  assert.ok("error" in revisarMarcarPagados([{ compraId: id, pago: 3, monto: 10 }], "2026-12-05", "2026-12-05"));
  assert.ok("error" in revisarMarcarPagados([{ compraId: id, pago: 2, monto: 0 }], "2026-12-05", "2026-12-05"));
  assert.ok("error" in revisarMarcarPagados([{ compraId: "x", pago: 2, monto: 5 }], "2026-12-05", "2026-12-05"));
});

test("Pagos asignados: con todas las opciones de «Quién paga» sale también lo financiado; Finanzas sigue viendo solo lo suyo", () => {
  const financiada = compra({ id: "00000000-0000-0000-0000-000000000002", pago1Quien: "financiamiento" });
  const deFinanzas = compra({ pago1Quien: "finanzas_pa" });
  const sinAsignar = compra({ id: "00000000-0000-0000-0000-000000000003" });
  const todas = pendientesDePagos([financiada, deFinanzas, sinAsignar], new Set(), esQuienPaga);
  assert.deepEqual(todas.primeros.map((p) => p.compra.pago1Quien), ["financiamiento", "finanzas_pa"]);
  assert.deepEqual(pendientesDeFinanzas([financiada, deFinanzas], new Set()).primeros.map((p) => p.compra.pago1Quien), ["finanzas_pa"]);
  assert.equal(esQuienPaga("prestamo_pais"), true);
  assert.equal(esQuienPaga("cualquiera"), false);
  assert.equal(esQuienPaga(null), false);
});
