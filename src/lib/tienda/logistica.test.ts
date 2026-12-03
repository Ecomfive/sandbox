import assert from "node:assert/strict";
import test from "node:test";
import { anuladoPorEtiqueta, diasDesde, etapaConEntrega, etapaLogistica, listoParaPreparar, transportistaDe } from "./logistica";

test("etapa de logística", () => {
  assert.equal(etapaLogistica("confirmado"), "por_preparar");
  assert.equal(etapaLogistica("en_camino"), "en_ruta");
  assert.equal(etapaLogistica("entregado"), "entregado");
  assert.equal(etapaLogistica("nuevo"), null);
  assert.equal(etapaLogistica("cancelado"), null);
});

test("transportista: la guardada o la de la etiqueta de zona", () => {
  assert.equal(transportistaDe(null, ["easysell_cod_form", "INTERIOR/SERVIENTREGA", "Confirmada"]), "Servientrega");
  assert.equal(transportistaDe(null, "CIUDAD, Confirmada"), null);
  assert.equal(transportistaDe("Uno Express", ["INTERIOR/SERVIENTREGA"]), "Uno Express");
  assert.equal(transportistaDe(null, ["INTERIOR / fletes chiriqui"]), "Fletes Chiriqui");
});

test("listo para preparar según la fecha que pidió el cliente y la zona", () => {
  const hoy = "2026-11-12";
  const p = (fecha: string) => ({ fecha, tipo: "para" as const, cita: "" });
  assert.equal(listoParaPreparar(null, "Ciudad", hoy), true);
  assert.equal(listoParaPreparar(p("2026-11-13"), "Ciudad", hoy), true);
  assert.equal(listoParaPreparar(p("2026-11-14"), "Ciudad", hoy), false);
  assert.equal(listoParaPreparar(p("2026-11-14"), "Interior", hoy), true);
  assert.equal(listoParaPreparar(p("2026-11-19"), "Interior", hoy), false);
  assert.equal(diasDesde("2026-11-05", hoy), 7);
  assert.equal(diasDesde("2026-11-13", hoy), 0);
});

test("etapa con la entrega de Monday", () => {
  assert.equal(etapaConEntrega("en_camino", { grupo: "entregado" }), "entregado");
  assert.equal(etapaConEntrega("en_camino", { grupo: "rechazado" }), "devuelto");
  assert.equal(etapaConEntrega("en_camino", { grupo: "en_ruta" }), "en_ruta");
  assert.equal(etapaConEntrega("en_camino", null), "en_ruta");
  // Monday no cambia lo que todavía no sale.
  assert.equal(etapaConEntrega("confirmado", { grupo: "entregado" }), "por_preparar");
});

test("anulado por la etiqueta del equipo", () => {
  assert.equal(anuladoPorEtiqueta(["ANULADO/VERIFICADO", "CIUDAD", "easysell_cod_form"]), true);
  assert.equal(anuladoPorEtiqueta("Cancelado, CIUDAD, easysell_cod_form"), true);
  assert.equal(anuladoPorEtiqueta(["anulado"]), true);
  assert.equal(anuladoPorEtiqueta(["ANULADO VERIFICADO", "CIUDAD"]), true);
  assert.equal(anuladoPorEtiqueta(["CIUDAD", "Confirmada", "easysell_cod_form"]), false);
  assert.equal(anuladoPorEtiqueta(["Carrito recuperado", "easysell-abandoned-checkout"]), false);
  assert.equal(anuladoPorEtiqueta(null), false);
});

test("etiqueta de Monday en Pedidos (13 nov 2026): el estado del repartidor; DESINTEGRADO de los asesores manda; de interior, SISCORE", async () => {
  const { etiquetaEntrega } = await import("./entregas-monday");
  const base = { grupo: "en_ruta" as const, repartidor: "JULY CALLE", fecha: null, causa: null };
  assert.equal(etiquetaEntrega(null), null);
  assert.equal(etiquetaEntrega({ ...base, estado: "pospuesto" }), "POSPUESTO");
  assert.equal(etiquetaEntrega({ ...base, estado: "RECOLECTADO" }), "RECOLECTADO");
  assert.equal(etiquetaEntrega({ ...base, estado: "POSPUESTO", asesores: "DESINTEGRADO" }), "DESINTEGRADO");
  assert.equal(etiquetaEntrega({ ...base, estado: "FALLIDO", asesores: "PROCESADO" }), "FALLIDO");
  assert.equal(etiquetaEntrega({ ...base, estado: "POSPUESTO", asesores: "Rechazado" }), "RECHAZADO");
  assert.equal(etiquetaEntrega({ ...base, estado: "Impresion de guia", fuente: "siscore" }), "Servientrega: Impresion de guia");
  assert.equal(etiquetaEntrega({ ...base, estado: null }), null);
});

test("A verificar (13 nov 2026): en camino sin registro y cerrados que Monday o Servientrega contradicen; los anulados no", async () => {
  const { razonAVerificar } = await import("./logistica");
  assert.match(String(razonAVerificar({ estado: "en_camino", entrega: null })), /Sin registro/);
  assert.equal(razonAVerificar({ estado: "en_camino", entrega: { grupo: "en_ruta", estado: "POSPUESTO" } }), null);
  assert.equal(razonAVerificar({ estado: "en_camino", entrega: null, etiquetas: ["ANULADO/VERIFICADO"] }), null);
  assert.match(String(razonAVerificar({ estado: "entregado", entrega: { grupo: "rechazado", estado: "RECHAZADO" } })), /entregado y Monday dice RECHAZADO/);
  assert.match(String(razonAVerificar({ estado: "devuelto", entrega: { grupo: "entregado", estado: "Entregada", fuente: "siscore" } })), /devuelto y Servientrega dice Entregada/);
  assert.equal(razonAVerificar({ estado: "devuelto", entrega: { grupo: "devuelto", estado: "DEVOLUCION ENTREGADA", fuente: "siscore" } }), null);
  assert.equal(razonAVerificar({ estado: "confirmado", entrega: null }), null);
});

test("entregado en el sistema y todavía en ruta en Monday: hay que verificarlo", async () => {
  const { razonAVerificar } = await import("./logistica");
  assert.match(String(razonAVerificar({ estado: "entregado", entrega: { grupo: "en_ruta", estado: "POSPUESTO" } })), /Monday dice POSPUESTO/);
  assert.equal(razonAVerificar({ estado: "entregado", entrega: { grupo: "en_ruta", estado: "EN REPARTO", fuente: "siscore" } }), null);
});

import { diasSinMovimiento, entregaPromedio, estadosDeGuia, sinTransportista } from "./logistica";

test("como Mi Reto Digital (1 dic 2026): días sin movimiento, sin transportista, entrega promedio y estados de guía", () => {
  const hoy = "2026-12-01";
  assert.equal(diasSinMovimiento({ entrega: { movidoEn: "2026-11-27" }, despachadoEn: "2026-11-20", creado: "2026-11-18T15:00:00Z" }, hoy), 4);
  assert.equal(diasSinMovimiento({ entrega: null, despachadoEn: "2026-11-29T20:00:00Z", creado: "2026-11-18T15:00:00Z" }, hoy), 2);
  assert.equal(diasSinMovimiento({ creado: "2026-11-30T12:00:00Z" }, hoy), 1);
  assert.equal(sinTransportista({ entrega: null }), true);
  assert.equal(sinTransportista({ entrega: { grupo: "en_ruta" } }), false);
  const ps = [
    { despachadoEn: "2026-11-20", entrega: { fuente: "monday", grupo: "entregado", fecha: "2026-11-22" } },
    { despachadoEn: "2026-11-20", entrega: { fuente: "monday", grupo: "entregado", fecha: "2026-11-23" } },
    { despachadoEn: "2026-11-20", entrega: { fuente: "siscore", grupo: "entregado", fecha: "2026-11-24" } },
    { despachadoEn: null, entrega: { fuente: "siscore", grupo: "entregado", fecha: "2026-11-24" } },
    { despachadoEn: "2026-11-20", entrega: { fuente: "siscore", grupo: "en_ruta", fecha: "2026-11-24" } },
  ];
  assert.deepEqual(entregaPromedio(ps, "Ciudad"), { dias: 2.5, pedidos: 2 });
  assert.deepEqual(entregaPromedio(ps, "Interior"), { dias: 4, pedidos: 1 });
  assert.deepEqual(entregaPromedio([], "Interior"), { dias: null, pedidos: 0 });
  assert.deepEqual(estadosDeGuia([{ entrega: { estado: "Inventario CPL PANAMA" } }, { entrega: null }, { entrega: { estado: "Inventario  CPL PANAMA" } }]), [
    { estado: "Inventario CPL PANAMA", n: 2 },
    { estado: "Sin registro", n: 1 },
  ]);
});
