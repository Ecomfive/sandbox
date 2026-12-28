import assert from "node:assert/strict";
import { test } from "node:test";
import { pedidosPosiblesDeGuia, type PedidoPosible } from "./guias-sueltas";

const p = (id: string, fecha: string, total: number, extra: Partial<PedidoPosible> = {}): PedidoPosible => ({ id, numero: `#${id}`, fecha, total, conGuia: false, interior: true, ...extra });
const g = (emision: string, recaudo: number | null) => ({ guia: "G1", emision, recaudo });

test("sugiere los pedidos de interior con el mismo cobro, del más cercano al más lejano", () => {
  const r = pedidosPosiblesDeGuia(g("2026-12-26", 34.99), [p("1", "2026-12-20", 34.99), p("2", "2026-12-25", 34.99), p("3", "2026-12-24", 39.99)]);
  assert.deepEqual(r.map((x) => x.id), ["2", "1"]);
});

test("no sugiere un pedido hecho después de la guía, uno muy viejo ni de otro monto", () => {
  assert.deepEqual(pedidosPosiblesDeGuia(g("2026-12-20", 34.99), [p("1", "2026-12-24", 34.99)]), []);
  assert.deepEqual(pedidosPosiblesDeGuia(g("2026-12-26", 34.99), [p("1", "2026-11-20", 34.99)]), []);
  assert.deepEqual(pedidosPosiblesDeGuia(g("2026-12-26", 34.99), [p("1", "2026-12-24", 29.99)]), []);
});

test("no sugiere pedidos de ciudad ni que ya tienen guía, ni hay sugerencia sin cobro", () => {
  assert.deepEqual(pedidosPosiblesDeGuia(g("2026-12-26", 34.99), [p("1", "2026-12-24", 34.99, { interior: false })]), []);
  assert.deepEqual(pedidosPosiblesDeGuia(g("2026-12-26", 34.99), [p("1", "2026-12-24", 34.99, { conGuia: true })]), []);
  assert.deepEqual(pedidosPosiblesDeGuia(g("2026-12-26", 0), [p("1", "2026-12-24", 34.99)]), []);
  assert.deepEqual(pedidosPosiblesDeGuia(g("2026-12-26", null), [p("1", "2026-12-24", 34.99)]), []);
});

test("sugiere como mucho tres", () => {
  const muchos = ["1", "2", "3", "4", "5"].map((i) => p(i, "2026-12-24", 34.99));
  assert.equal(pedidosPosiblesDeGuia(g("2026-12-26", 34.99), muchos).length, 3);
});
