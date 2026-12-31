import assert from "node:assert/strict";
import test from "node:test";
import { diaLargo, diaVisible, fechasRapidas, inicioSemana, puedeMarcar, formaNormal, nombreRepartidor, repartidoresParaCuenta, resumenCierre, seccionDe, tituloTienda, type FilaPanel, bloqueoPorPago, detalleReparto, formaCobrada, instruccionesQueSeQuedan } from "./panel-repartidor";

test("pestañas de Mi ruta: recolectado y sin estado van en ruta", () => {
  assert.equal(seccionDe(null), "ruta");
  assert.equal(seccionDe("RECOLECTADO"), "ruta");
  assert.equal(seccionDe("ENTREGADO"), "entregados");
  assert.equal(seccionDe("POSPUESTO"), "no");
  assert.equal(seccionDe("FALLIDO"), "no");
});

test("nombres y grafías", () => {
  assert.equal(nombreRepartidor("YOSELYN    VIAÑA"), nombreRepartidor("Yoselyn Viaña"));
  assert.equal(formaNormal("MiPOS."), "MIPOS");
  assert.equal(tituloTienda("CLICKSI"), "ClickSi");
  assert.equal(tituloTienda("NUVO"), "Nuvo");
  assert.equal(tituloTienda(null), "Sin tienda");
});

const f = (o: Partial<FilaPanel>): FilaPanel => ({ tienda: "NUVO", estado: "ENTREGADO", formaPago: "EFECTIVO", porCobrar: 30, cobrado: 30, costeEnvio: 3.65, comprobantes: 0, ...o });

test("cierre: lo que el cliente ya pagó cuenta como entrega, no como plata cobrada", () => {
  const r = resumenCierre([f({}), f({ formaPago: null, porCobrar: 0, cobrado: null, prepago: "todo" }), f({ formaPago: "PREVIO PAGO", porCobrar: 0, cobrado: 0, prepago: "todo" }), f({ formaPago: "PREVIO PAGO", porCobrar: null, cobrado: null })]);
  assert.equal(r.entregados, 4);
  assert.equal(r.efectivoTotal, 30);
  assert.deepEqual(r.digitales, []);
});

test("cierre: efectivo y digital por tienda, y el pago de envíos", () => {
  const r = resumenCierre([
    f({}),
    f({ porCobrar: 10.5, cobrado: 10.5 }),
    f({ tienda: "CLICKSI", porCobrar: 20, cobrado: 20 }),
    f({ tienda: "OFERFY", formaPago: "YAPPY", porCobrar: 40, cobrado: null, comprobantes: 1 }),
    f({ tienda: "OFERFY", formaPago: "MiPOS.", porCobrar: 25, cobrado: null, comprobantes: 0 }),
    f({ estado: "FALLIDO", formaPago: null, cobrado: null, comprobantes: 5 }),
    f({ estado: "FALLIDO", formaPago: null, cobrado: null, comprobantes: 0 }),
    f({ estado: "POSPUESTO", formaPago: null, cobrado: null }),
    f({ estado: "RECOLECTADO", formaPago: null, cobrado: null }),
  ]);
  assert.equal(r.pedidos, 9);
  assert.equal(r.enRuta, 1);
  assert.equal(r.entregados, 5);
  assert.equal(r.pospuestos, 1);
  assert.equal(r.fallidos, 2);
  assert.equal(r.fallidosConEvidencia, 1);
  assert.deepEqual(r.efectivo, [
    { tienda: "Nuvo", pedidos: 2, monto: 40.5 },
    { tienda: "ClickSi", pedidos: 1, monto: 20 },
  ]);
  assert.equal(r.efectivoTotal, 60.5);
  assert.deepEqual(r.digitales, [{ tienda: "Oferfy", detalle: "Yappy 1 · Punto de venta 1", monto: 65 }]);
  assert.equal(r.digitalesConComprobante, 1);
  assert.equal(r.digitalesPedidos, 2);
  // 5 entregados + 1 fallido con evidencia; el pospuesto, el fallido sin foto y el que sigue en ruta no se pagan.
  assert.deepEqual(r.pago, { pedidos: 6, monto: 21.9, tarifa: 3.65 });
});

test("fechas del panel", () => {
  assert.equal(diaLargo("2026-11-23"), "Lunes 23/11");
  assert.deepEqual(fechasRapidas("2026-11-24"), [
    { iso: "2026-11-25", texto: "Mañana" },
    { iso: "2026-11-26", texto: "Jue 26/11" },
  ]);
});

test("se marca hoy y los dos días anteriores de la semana; mirar, cualquier día de los últimos 90", () => {
  assert.equal(inicioSemana("2026-11-24"), "2026-11-23");
  assert.equal(inicioSemana("2026-11-23"), "2026-11-23");
  assert.equal(inicioSemana("2026-11-29"), "2026-11-23");
  assert.equal(puedeMarcar("2026-11-23", "2026-11-26"), false);
  assert.equal(puedeMarcar("2026-11-24", "2026-11-26"), true);
  // El lunes empieza de nuevo: lo del sábado ya no se marca, pero se puede volver a mirar con el selector de fecha.
  assert.equal(puedeMarcar("2026-11-28", "2026-11-30"), false);
  assert.equal(diaVisible("2026-11-28", "2026-11-30"), "2026-11-28");
  assert.equal(diaVisible(undefined, "2026-11-30"), "2026-11-30");
  assert.equal(diaVisible("2026-12-01", "2026-11-30"), "2026-11-30");
  assert.equal(diaVisible("2026-08-01", "2026-11-30"), "2026-11-30");
  assert.equal(diaVisible("2026-11-31", "2026-11-30"), "2026-11-30");
  assert.equal(diaVisible("basura", "2026-11-26"), "2026-11-26");
});

test("con el pago en espera, o sin poder leerlo, no se entrega con ninguna forma de pago", () => {
  for (const previo of [true, false]) {
    assert.match(bloqueoPorPago("espera", previo)!, /no lo entregues/);
    assert.match(bloqueoPorPago("sin_leer", previo)!, /No se pudo revisar/);
  }
  assert.match(bloqueoPorPago(null, true)!, /ya no aparece como pagado/);
  assert.match(bloqueoPorPago("parte", true)!, /ya no aparece como pagado/);
  assert.equal(bloqueoPorPago("todo", true), null);
  assert.equal(bloqueoPorPago(null, false), null);
  assert.equal(bloqueoPorPago("parte", false), null);
});

test("a un repartidor registrado en Control de envíos se le puede crear cuenta aunque no esté en la lista de Monday", () => {
  assert.deepEqual(repartidoresParaCuenta(["YOSELYN VIAÑA", "ANA PEREZ"], ["Yoselyn  Viaña", "LUIS MORA", "luis mora", "CARLOS RUIZ", ""]), ["YOSELYN VIAÑA", "ANA PEREZ", "CARLOS RUIZ", "LUIS MORA"]);
});

test("cambio o retiro: qué se retira y qué se entrega, y no se pierde al anotar otra cosa", () => {
  assert.deepEqual(detalleReparto("CAMBIO: Retirar: talla M · Entregar: talla L"), { retirar: "talla M", entregar: "talla L" });
  assert.deepEqual(detalleReparto("Entregado tarde"), { retirar: null, entregar: null });
  const queda = instruccionesQueSeQuedan("RETIRO", "RETIRO: Retirar: Cámara · Cobró $5.00 por EFECTIVO");
  assert.equal(queda, "RETIRO: Retirar: Cámara");
  // Pospuesto dos veces: sigue saliendo qué retirar.
  assert.deepEqual(detalleReparto(instruccionesQueSeQuedan("RETIRO", `Reprogramó · pasa al 02/01 · ${queda}`)), { retirar: "Cámara", entregar: null });
  assert.equal(instruccionesQueSeQuedan("EFECTIVO", "Retirar: algo"), null);
  assert.equal(instruccionesQueSeQuedan("CAMBIO", null), null);
});

test("cierre: lo cobrado en un cambio o retiro va a efectivo o a digital según cómo pagó; sin cobro no suma", () => {
  assert.equal(formaCobrada("RETIRO", "RETIRO: Retirar: A · Cobró $5.00 por EFECTIVO"), "EFECTIVO");
  assert.equal(formaCobrada("YAPPY", "Cobró $5.00 por EFECTIVO"), "YAPPY");
  const r = resumenCierre([
    f({ formaPago: "RETIRO", porCobrar: 5, cobrado: 5, comentario: "RETIRO: Retirar: A · Cobró $5.00 por EFECTIVO" }),
    f({ formaPago: "CAMBIO", porCobrar: 3, cobrado: 3, comprobantes: 1, comentario: "Cobró $3.00 por YAPPY" }),
    f({ formaPago: "CAMBIO", porCobrar: 0, cobrado: 0 }),
  ]);
  assert.equal(r.efectivoTotal, 5);
  assert.equal(r.digitalesTotal, 3);
  assert.equal(r.digitalesPedidos, 1);
  assert.equal(r.entregados, 3);
});
