import assert from "node:assert/strict";
import { test } from "node:test";
import { pedidoDeGuiaSuelta, sinRepetir, type PedidoPosible } from "./guias-sueltas";

const p = (id: string, fecha: string, total: number, extra: Partial<PedidoPosible> = {}): PedidoPosible => ({ id, numero: `#${id}`, fecha, total, conGuia: false, interior: true, ...extra });
const g = (emision: string, recaudo: number | null) => ({ guia: "G1", emision, recaudo, factura: null });

test("une la guía al único pedido de interior con el mismo cobro y fecha cercana", () => {
  assert.equal(pedidoDeGuiaSuelta(g("2026-12-26", 34.99), [p("1", "2026-12-24", 34.99), p("2", "2026-12-24", 39.99)])?.id, "1");
});

test("no une si hay dos pedidos posibles o ninguno", () => {
  assert.equal(pedidoDeGuiaSuelta(g("2026-12-26", 34.99), [p("1", "2026-12-24", 34.99), p("2", "2026-12-25", 34.99)]), null);
  assert.equal(pedidoDeGuiaSuelta(g("2026-12-26", 34.99), [p("1", "2026-12-24", 29.99)]), null);
});

test("no une un pedido hecho después de la guía ni uno muy viejo", () => {
  assert.equal(pedidoDeGuiaSuelta(g("2026-12-20", 34.99), [p("1", "2026-12-24", 34.99)]), null);
  assert.equal(pedidoDeGuiaSuelta(g("2026-12-26", 34.99), [p("1", "2026-11-20", 34.99)]), null);
});

test("no une a pedidos de ciudad ni que ya tienen guía, ni guías sin cobro", () => {
  assert.equal(pedidoDeGuiaSuelta(g("2026-12-26", 34.99), [p("1", "2026-12-24", 34.99, { interior: false })]), null);
  assert.equal(pedidoDeGuiaSuelta(g("2026-12-26", 34.99), [p("1", "2026-12-24", 34.99, { conGuia: true })]), null);
  assert.equal(pedidoDeGuiaSuelta(g("2026-12-26", 0), [p("1", "2026-12-24", 34.99)]), null);
  assert.equal(pedidoDeGuiaSuelta(g("2026-12-26", null), [p("1", "2026-12-24", 34.99)]), null);
});

test("dos guías que eligen el mismo pedido no se unen", () => {
  assert.deepEqual(sinRepetir([{ guia: "A", pedido: "1" }, { guia: "B", pedido: "1" }, { guia: "C", pedido: "2" }]), [{ guia: "C", pedido: "2" }]);
});
