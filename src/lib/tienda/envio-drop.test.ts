import assert from "node:assert/strict";
import { test } from "node:test";
import { envioDeDrop, type EnvioShopify } from "./envio-drop";

const envio = (extra: Partial<EnvioShopify> = {}): EnvioShopify => ({ status: "SUCCESS", displayStatus: "IN_TRANSIT", createdAt: "2026-12-10T15:00:00Z", trackingInfo: [{ company: "Win", number: "WIN123", url: "https://rastreo.example/WIN123" }], ...extra });

test("sin envíos o con todos cancelados, no hay envío de Drop", () => {
  assert.equal(envioDeDrop([]), null);
  assert.equal(envioDeDrop([envio({ status: "CANCELLED" }), envio({ status: "ERROR" })]), null);
});

test("la transportadora y la guía salen de Shopify, con el estado en palabras", () => {
  const r = envioDeDrop([envio()])!;
  assert.equal(r.transportadora, "Win");
  assert.equal(r.guia, "WIN123");
  assert.equal(r.url, "https://rastreo.example/WIN123");
  assert.equal(r.estado, "En tránsito");
  assert.equal(r.situacion, "en_camino");
});

test("entregado toma la fecha de entrega; fallido se marca aparte", () => {
  const e = envioDeDrop([envio({ displayStatus: "DELIVERED", deliveredAt: "2026-12-14T18:00:00Z" })])!;
  assert.equal(e.situacion, "entregado");
  assert.equal(e.fecha, "2026-12-14T18:00:00Z");
  assert.equal(envioDeDrop([envio({ displayStatus: "ATTEMPTED_DELIVERY" })])!.situacion, "fallido");
});

test("sin estado de rastreo: con guía, «Enviado»; sin guía, «Preparado, sin guía»", () => {
  assert.equal(envioDeDrop([envio({ displayStatus: null })])!.estado, "Enviado");
  const sin = envioDeDrop([envio({ displayStatus: null, trackingInfo: [] })])!;
  assert.equal(sin.estado, "Preparado, sin guía");
  assert.equal(sin.guia, null);
  assert.equal(sin.transportadora, null);
});

test("gana el envío más nuevo y se cuenta cuántos hay; un enlace que no es https no se ofrece", () => {
  const r = envioDeDrop([envio({ createdAt: "2026-12-01T00:00:00Z", trackingInfo: [{ company: "Moving", number: "M1", url: null }] }), envio({ createdAt: "2026-12-09T00:00:00Z", trackingInfo: [{ company: "Win", number: "W9", url: "javascript:alert(1)" }] })])!;
  assert.equal(r.transportadora, "Win");
  assert.equal(r.envios, 2);
  assert.equal(r.url, null);
});
