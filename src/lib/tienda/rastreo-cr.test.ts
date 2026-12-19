import { test } from "node:test";
import assert from "node:assert/strict";
import { apellidosParaMoovin, empresaDeEnvio, esperaTrasFallo, eventosNuevos, fechaPuertaAPuerta, guiaValida, leerMoovin, leerPuertaAPuerta, leerWyn, situacionDeTexto } from "./rastreo-cr";

test("la transportadora sale del nombre de Drop o, con «Other», de la forma de la guía", () => {
  assert.equal(empresaDeEnvio("Wyn Plataforma Envio", "MLCR000786984SD"), "wyn");
  assert.equal(empresaDeEnvio("Moovin", "2941429"), "moovin");
  assert.equal(empresaDeEnvio("Puerta a Puerta", "EPAP530101741CCE6"), "pap");
  assert.equal(empresaDeEnvio("Other", "MLCR000473062SD"), "wyn");
  assert.equal(empresaDeEnvio(null, "EPAP1"), "pap");
  assert.equal(empresaDeEnvio("Correos", "ABC"), null);
});

test("solo pasan guías con letras, números y guiones", () => {
  assert.equal(guiaValida(" mlcr000786984sd "), "MLCR000786984SD");
  assert.equal(guiaValida("12"), null);
  assert.equal(guiaValida("a b"), null);
  assert.equal(guiaValida(5), null);
});

test("Moovin: los apellidos a probar, el primero antes", () => {
  assert.deepEqual(apellidosParaMoovin("Ana Zambrano Obando"), ["Zambrano", "Obando"]);
  assert.deepEqual(apellidosParaMoovin("Ana María Zambrano Obando"), ["Zambrano", "Obando", "María"]);
  assert.deepEqual(apellidosParaMoovin("Luis Mora"), ["Mora"]);
  assert.deepEqual(apellidosParaMoovin("Luis"), ["Luis"]);
  assert.deepEqual(apellidosParaMoovin(null), []);
});

test("Wyn: estado, situación y movimientos con la hora de Costa Rica", () => {
  const r = leerWyn("MLCR000786984SD", {
    data: {
      status: "in-transit",
      statusStepName: "En almacén intermedio",
      lastEventDescription: "Recepción de paquete en Warehouse MailAmericas",
      events: [
        { status: "Warehouse Intermedio", date: "2026-12-18", time: "19:00", description: "Recepción de paquete en Warehouse MailAmericas" },
        { status: "Orden creada", date: "2026-12-18", time: "15:56", description: "Etiqueta impresa" },
      ],
    },
  });
  assert.ok(r);
  assert.equal(r.estado, "En almacén intermedio");
  assert.equal(r.situacion, "transito");
  assert.equal(r.eventos.length, 2);
  assert.equal(r.eventos[0].titulo, "Orden creada");
  assert.equal(r.eventos[0].fecha, "2026-12-18T15:56:00-06:00");
  assert.equal(leerWyn("X", { data: { status: "delivered", events: [] } })?.situacion, "entregado");
});

test("Moovin: la recolección programada todavía no es tránsito; lo entregado sí se reconoce", () => {
  const r = leerMoovin("2941429", {
    ok: true,
    data: {
      status: "INROUTEPICKUP",
      listStatus: [
        { date: "2026-12-19T17:39:58Z", status: "INROUTEPICKUP", title: "Recolección programada a lo largo del día", description: "El mensajero tiene asignada la recolección." },
        { date: "2026-12-19T17:36:37Z", status: "PREPARE", title: "Por preparar", description: "El remitente está preparando el paquete." },
      ],
    },
  });
  assert.ok(r);
  assert.equal(r.situacion, "creado");
  assert.equal(r.eventos[0].titulo, "Por preparar");
  assert.equal(r.estado, "Recolección programada a lo largo del día");
  assert.equal(leerMoovin("1", { data: { status: "DELIVERED", listStatus: [{ date: "2026-12-20T15:00:00Z", status: "DELIVERED", title: "Entregado" }] } })?.situacion, "entregado");
  assert.equal(leerMoovin("1", { data: { listStatus: "no" } }), null);
});

test("Puerta a Puerta: fecha en palabras y líneas del historial", () => {
  assert.equal(fechaPuertaAPuerta("19 de diciembre de 2026 a 8:52 a. m."), "2026-12-19T08:52:00-06:00");
  assert.equal(fechaPuertaAPuerta("1 de enero de 2027 a 12:05 p. m."), "2027-01-01T12:05:00-06:00");
  assert.equal(fechaPuertaAPuerta("ayer"), null);
  const r = leerPuertaAPuerta("EPAP530101741CCE6", { lineas: ["Factura: EPAP530101741CCE6", "Creado - 19 de diciembre de 2026 a 8:52 a. m.", "Entregado - 20 de diciembre de 2026 a 3:10 p. m."] });
  assert.ok(r);
  assert.equal(r.situacion, "entregado");
  assert.equal(r.eventos.length, 2);
  assert.equal(leerPuertaAPuerta("X", { lineas: ["nada"] }), null);
});

test("situación por texto: novedad y devolución antes que entregado", () => {
  assert.equal(situacionDeTexto("No entregado - cliente ausente"), "novedad");
  assert.equal(situacionDeTexto("En devolución al remitente"), "devolucion");
  // El final de una devolución no es una entrega al cliente (19 dic 2026).
  assert.equal(situacionDeTexto("Devolución entregada"), "devuelto");
  assert.equal(situacionDeTexto("Entregado al remitente"), "devuelto");
  assert.equal(situacionDeTexto("Envío cancelado"), "cancelado");
  assert.equal(situacionDeTexto("Entregado"), "entregado");
  assert.equal(situacionDeTexto("Entregado"), "entregado");
  assert.equal(situacionDeTexto("En reparto"), "reparto");
  assert.equal(situacionDeTexto("algo raro"), null);
});

test("movimientos nuevos y espera tras un fallo", () => {
  const a = [{ fecha: "1", titulo: "A", detalle: null }];
  assert.deepEqual(eventosNuevos(a, [...a, { fecha: "2", titulo: "B", detalle: null }]).map((e) => e.titulo), ["B"]);
  assert.equal(esperaTrasFallo(1), 30 * 60_000);
  assert.equal(esperaTrasFallo(3), 120 * 60_000);
  assert.equal(esperaTrasFallo(20), 12 * 60 * 60_000);
});
