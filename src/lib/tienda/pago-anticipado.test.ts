import { test } from "node:test";
import assert from "node:assert/strict";
import { bloqueoAlMarcar, bloqueoAlQuitar, codAlQuitar, esperaPago, faltaLevantar, modulosQueAcreditan, NO_APARECE, noSeCobra, pagoConfirmado, prepagoDeFila, textoNoAparece, type PedidoParaMarcar } from "./pago-anticipado";
import { cambioDeDineroBloqueado } from "./gestion-atc";

const PEDIDO: PedidoParaMarcar = { pago_anticipado_en: null, acreditado_en: null, cierre_mes: null, cod_cobrado: null, estado_entrega: "pendiente" };
const FILA = { estado: null, formaPago: null, cobrado: null };

const PAGO = { estado_pago: "PENDING", pago_anticipado_en: null, acreditado_en: null, etiquetas: "CONFIRMADO, CIUDAD" };
const EN = "2026-12-28T15:00:00Z";

test("un pago por adelantado espera a que Conciliación lo acredite, aunque Shopify ya diga «Pagado»", () => {
  const marcado = { ...PAGO, pago_anticipado_en: EN, etiquetas: "CONFIRMADO, CIUDAD, no acreditado" };
  // Con solo el comprobante: en espera, y no se da por pagado.
  assert.deepEqual([esperaPago(marcado), noSeCobra(marcado)], [true, false]);
  assert.deepEqual([esperaPago({ ...marcado, estado_pago: "PAID" }), noSeCobra({ ...marcado, estado_pago: "PAID" })], [true, false]);
  // Sin la etiqueta sigue esperando: quitarla a mano no lo libera.
  assert.equal(esperaPago({ ...marcado, etiquetas: ["CONFIRMADO", "CIUDAD"] }), true);
  // Acreditado: se libera y no se cobra.
  assert.deepEqual([esperaPago({ ...marcado, etiquetas: "CIUDAD, acreditado" }), noSeCobra({ ...marcado, etiquetas: "CIUDAD, acreditado" })], [false, true]);
  assert.deepEqual([esperaPago({ ...marcado, acreditado_en: "2026-12-28" }), noSeCobra({ ...marcado, acreditado_en: "2026-12-28" })], [false, true]);
});

test("«Pagado» en Shopify sin «no acreditado» no confirma uno por adelantado (Kenku #3982): sigue faltando acreditarlo", () => {
  const caso = { ...PAGO, pago_anticipado_en: EN, estado_pago: "PAID", etiquetas: "CONFIRMADO, INTERIOR/SERVIENTREGA, Pedido Pagado" };
  assert.deepEqual([esperaPago(caso), pagoConfirmado(caso)], [true, false]);
  assert.equal(pagoConfirmado({ ...caso, etiquetas: "CONFIRMADO, acreditado" }), true);
  assert.equal(pagoConfirmado({ ...caso, acreditado_en: "2026-12-28" }), true);
  // Un contra entrega, como siempre.
  assert.equal(pagoConfirmado({ ...caso, pago_anticipado_en: null }), true);
  assert.equal(pagoConfirmado({ ...caso, pago_anticipado_en: null, etiquetas: ["no acreditado"] }), false);
});

test("un contra entrega no espera a nadie y se cobra, salvo que Shopify ya lo tenga pagado", () => {
  assert.deepEqual([esperaPago(PAGO), noSeCobra(PAGO)], [false, false]);
  assert.equal(noSeCobra({ ...PAGO, estado_pago: "PAID" }), true);
  assert.equal(noSeCobra({ ...PAGO, estado_pago: "partially_paid" }), false);
  assert.deepEqual([esperaPago(null), noSeCobra(null)], [false, false]);
});

test("una espera que Shopify no soltó se vuelve a intentar; una ya levantada, no", () => {
  const n = (...t: string[]) => t.map((texto) => ({ texto }));
  const espera = "Pagado por adelantado, en espera: con comprobante";
  assert.equal(faltaLevantar(n("Levantó la espera en Shopify: zona bien", espera)), true);
  assert.equal(faltaLevantar(n(espera, "Etiquetas puestas, pero Shopify NO levantó la espera: x")), true);
  assert.equal(faltaLevantar(n(espera, "Levantó la espera en Shopify: el pago por adelantado quedó acreditado", "otra nota")), false);
});

test("el pagado por adelantado lo acredita solo quien concilia, también con la etiqueta", () => {
  const puede = (modulos: string[], adelantado: boolean) => modulosQueAcreditan(adelantado).some((m) => modulos.includes(m));
  const asesor = ["tienda-pedidos", "tienda-confirmacion"];
  const ventas = ["ventas-tiendas", "tienda-reporteria-acreditar"];
  assert.deepEqual([puede(asesor, true), puede(ventas, true), puede(["cobros-tiendas"], true)], [false, false, true]);
  // Un contra entrega, como siempre: Finanzas.
  assert.deepEqual([puede(asesor, false), puede(ventas, false), puede(["cobros-tiendas"], false)], [false, true, false]);
  assert.match(cambioDeDineroBloqueado(["acreditado"], [], puede(ventas, true), "PENDING") ?? "", /acreditado/);
  assert.equal(cambioDeDineroBloqueado(["acreditado"], [], puede(["cobros-tiendas"], true), "PENDING"), null);
});

test("la pregunta al asesor se reconoce por cómo empieza", () => {
  assert.ok(textoNoAparece("").startsWith(NO_APARECE));
  assert.match(textoNoAparece("busqué el 26 y el 27."), /: busqué el 26 y el 27\. Revísalo/);
});

const LISTO = { direccion: "Calle 50, edificio azul", confirmado: true, comprobantes: 1 };

test("marcar exige el pedido listo, el comprobante y que nadie haya cobrado ni acreditado", () => {
  assert.equal(bloqueoAlMarcar(PEDIDO, false, LISTO), null);
  assert.equal(bloqueoAlMarcar({ ...PEDIDO, estado_entrega: null }, false, LISTO), null);
  assert.match(bloqueoAlMarcar(PEDIDO, false, { ...LISTO, comprobantes: 0 })!, /comprobante/);
  assert.match(bloqueoAlMarcar(PEDIDO, false, { ...LISTO, direccion: " " })!, /dirección/);
  assert.match(bloqueoAlMarcar(PEDIDO, false, { ...LISTO, confirmado: false })!, /ciudad o interior/);
  assert.match(bloqueoAlMarcar(PEDIDO, true, LISTO)!, /acreditado/);
  assert.match(bloqueoAlMarcar({ ...PEDIDO, cierre_mes: "CIERRE DIC-2026" }, false, LISTO)!, /acreditado/);
  assert.match(bloqueoAlMarcar({ ...PEDIDO, cod_cobrado: 32.9 }, false, LISTO)!, /\$32\.90/);
  assert.match(bloqueoAlMarcar({ ...PEDIDO, estado_entrega: "cancelada" }, false, LISTO)!, /anulado/);
  assert.match(bloqueoAlMarcar({ ...PEDIDO, pago_anticipado_en: "x" }, false, LISTO)!, /ya está marcado/);
});

test("lo que ya salió o se preparó no puede quedar en espera", () => {
  assert.match(bloqueoAlMarcar({ ...PEDIDO, estado_entrega: "en_transito" }, false, LISTO)!, /Preparado/);
  assert.match(bloqueoAlMarcar({ ...PEDIDO, estado_entrega: "entregada" }, false, LISTO)!, /ya salió/);
  assert.match(bloqueoAlMarcar({ ...PEDIDO, estado_entrega: "devuelta" }, false, LISTO)!, /ya salió/);
});

test("quitar la marca: no si Shopify ya dice «Pagado» ni si se acreditó", () => {
  const marcado = { ...PEDIDO, pago_anticipado_en: "2026-12-28T15:00:00Z" };
  assert.equal(bloqueoAlQuitar(marcado, false, "PENDING"), null);
  assert.match(bloqueoAlQuitar(marcado, false, "PAID")!, /Shopify/);
  assert.match(bloqueoAlQuitar(marcado, true, "PENDING")!, /acreditado/);
  assert.match(bloqueoAlQuitar(PEDIDO, false, "PENDING")!, /no está marcado/);
});

test("al quitarla, un contra entrega se vuelve a cobrar entero", () => {
  assert.equal(codAlQuitar({ metodo_pago: "efectivo", total: "32.90", estado_entrega: "pendiente" }), 32.9);
  assert.equal(codAlQuitar({ metodo_pago: "otro", total: 32.9, estado_entrega: "pendiente" }), null);
  assert.equal(codAlQuitar({ metodo_pago: "efectivo", total: 32.9, estado_entrega: "cancelada" }), null);
});

test("la fila del repartidor: todo, parte o nada", () => {
  const pagados = new Set(["a", "b"]);
  assert.equal(prepagoDeFila(FILA, ["a"], pagados), "todo");
  assert.equal(prepagoDeFila(FILA, ["a", "b"], pagados), "todo");
  assert.equal(prepagoDeFila(FILA, ["a", "c"], pagados), "parte");
  assert.equal(prepagoDeFila(FILA, ["c"], pagados), null);
  assert.equal(prepagoDeFila(FILA, [], pagados), null);
  // Un complemento o un cambio del mismo pedido se cobra aparte.
  assert.equal(prepagoDeFila({ ...FILA, formaPago: "COMPLEMENTO" }, ["a"], pagados), null);
  // Lo que el repartidor ya cobró se respeta.
  assert.equal(prepagoDeFila({ estado: "ENTREGADO", formaPago: "EFECTIVO", cobrado: 20 }, ["a"], pagados), null);
  assert.equal(prepagoDeFila({ estado: "ENTREGADO", formaPago: "YAPPY", cobrado: null }, ["a"], pagados), null);
  assert.equal(prepagoDeFila({ estado: "ENTREGADO", formaPago: "PREVIO PAGO", cobrado: null }, ["a"], pagados), "todo");
  // Un pago sin confirmar manda: la fila no se entrega todavía.
  const espera = new Set(["z"]);
  assert.equal(prepagoDeFila(FILA, ["z"], pagados, espera), "espera");
  assert.equal(prepagoDeFila(FILA, ["a", "z"], pagados, espera), "espera");
  assert.equal(prepagoDeFila({ ...FILA, formaPago: "CAMBIO" }, ["z"], pagados, espera), null);
  assert.equal(prepagoDeFila({ estado: "ENTREGADO", formaPago: "EFECTIVO", cobrado: 20 }, ["z"], pagados, espera), null);
});

test("un adelantado «Pagado» en Shopify y sin etiquetas de pago sigue esperando a Conciliación", () => {
  const suelto = { ...PAGO, pago_anticipado_en: EN, estado_pago: "PAID", etiquetas: "CONFIRMADO, CIUDAD" };
  assert.deepEqual([esperaPago(suelto), noSeCobra(suelto)], [true, false]);
  // Y «no acreditado» no se le quita a mano, esté o no pagado en Shopify; quien concilia sí puede.
  assert.match(cambioDeDineroBloqueado([], ["No acreditado"], false, "PENDING", true)!, /Conciliación/);
  assert.equal(cambioDeDineroBloqueado([], ["no acreditado"], false, "PENDING"), null);
  assert.equal(cambioDeDineroBloqueado([], ["no acreditado"], true, "PENDING", true), null);
});

test("un pedido sin su pago confirmado que se prepara en Shopify se deshace solo si es reciente y sin guía", async () => {
  const { salidaSinPago } = await import("./pago-anticipado");
  const ahora = Date.parse("2026-12-29T18:00:00Z");
  const envio = (creadoEn: string, conGuia = false, entregado = false) => ({ creadoEn, conGuia, entregado });
  assert.equal(salidaSinPago([], ahora), null);
  assert.equal(salidaSinPago([envio("2026-12-29T17:30:00Z")], ahora), "deshacer");
  assert.equal(salidaSinPago([envio("2026-12-29T17:30:00Z", true)], ahora), "avisar");
  assert.equal(salidaSinPago([envio("2026-12-29T17:30:00Z", false, true)], ahora), "avisar");
  assert.equal(salidaSinPago([envio("2026-12-28T14:40:00Z")], ahora), null);
  assert.equal(salidaSinPago([envio("2026-12-28T14:40:00Z"), envio("2026-12-29T17:30:00Z")], ahora), "avisar");
});
