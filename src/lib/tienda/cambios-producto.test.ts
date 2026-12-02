import { test } from "node:test";
import assert from "node:assert/strict";
import { cobroCambio, diasDesdeEntrega, estadoCambio, lineaCronologiaCambio, numeroCambio, opcionesCambio, pedidoCambiable, siguienteCambio, textoPlazo, zonaCambio, type VarianteCambio } from "./cambios-producto";
import { PATRONES_128, svgCode128, valoresCode128 } from "./codigo-128";

const total = (r: ReturnType<typeof cobroCambio>) => ("error" in r ? r.error : r.total);

test("cobro: decisión del cliente paga un envío por zona, más el cargo si lo abrió", () => {
  assert.equal(total(cobroCambio({ motivo: "cliente", zona: "ciudad", abierto: false })), 3.5);
  assert.equal(total(cobroCambio({ motivo: "cliente", zona: "interior", abierto: false })), 6.5);
  assert.equal(total(cobroCambio({ motivo: "cliente", zona: "ciudad", abierto: true })), 10);
  assert.equal(total(cobroCambio({ motivo: "cliente", zona: "interior", abierto: true })), 13);
  assert.match(String(total(cobroCambio({ motivo: "cliente", zona: null, abierto: false }))), /zona/);
});

test("cobro: lo cubre la tienda, salvo el envío equivocado que el cliente abrió", () => {
  for (const motivo of ["fabrica", "danado", "cantidad"] as const) {
    assert.equal(total(cobroCambio({ motivo, zona: "ciudad", abierto: true })), 0);
    assert.equal(total(cobroCambio({ motivo, zona: null, abierto: false })), 0);
  }
  assert.equal(total(cobroCambio({ motivo: "equivocado", zona: "interior", abierto: false })), 0);
  assert.equal(total(cobroCambio({ motivo: "equivocado", zona: "interior", abierto: true })), 6.5);
});

test("número y cuántos cambios: C1; C2 solo por envío equivocado; máximo 2; el cancelado libera", () => {
  assert.equal(numeroCambio("#1987", 1), "#1987-C1");
  assert.equal(numeroCambio("k1987", 2), "#K1987-C2");
  assert.deepEqual(siguienteCambio([], "cliente"), { secuencia: 1 });
  assert.ok("error" in siguienteCambio([{ secuencia: 1, estado: "despachado" }], "cliente"));
  assert.deepEqual(siguienteCambio([{ secuencia: 1, estado: "despachado" }], "equivocado"), { secuencia: 2 });
  assert.ok("error" in siguienteCambio([{ secuencia: 1, estado: "despachado" }, { secuencia: 2, estado: "por_despachar" }], "equivocado"));
  assert.deepEqual(siguienteCambio([{ secuencia: 1, estado: "cancelado" }], "cliente"), { secuencia: 1 });
});

test("plazo de 10 días desde la entrega", () => {
  const ahora = Date.parse("2026-12-02T15:00:00Z");
  assert.equal(diasDesdeEntrega("2026-11-26T17:00:00Z", ahora), 6);
  assert.equal(diasDesdeEntrega(null, ahora), null);
  assert.equal(textoPlazo(6).fuera, false);
  assert.match(textoPlazo(6).texto, /quedan 4 de 10/);
  assert.equal(textoPlazo(10).fuera, false);
  assert.equal(textoPlazo(11).fuera, true);
  assert.equal(pedidoCambiable({ estado_entrega: "entregada" }), null);
  assert.ok(pedidoCambiable({ estado_entrega: "en_transito", fase: "despachada" }));
});

test("zona del pedido", () => {
  assert.equal(zonaCambio("Ciudad"), "ciudad");
  assert.equal(zonaCambio("Interior"), "interior");
  assert.equal(zonaCambio(null), null);
});

const v = (id: string, productoId: string, precio: number, disponible: number | null, extra: Partial<VarianteCambio> = {}): VarianteCambio => ({ id, productoId, producto: `P${productoId}`, variante: id, precio, skuMaestroId: `s${id}`, noFisico: false, disponible, ...extra });

test("opciones: mismo, otra variante del mismo producto u otro producto del mismo precio; sin stock al final", () => {
  const original = v("a1", "1", 29.9, 5);
  const todas = [original, v("a2", "1", 29.9, 0), v("b1", "2", 29.9, 3), v("c1", "3", 29.9, 0), v("d1", "4", 19.9, 9), v("e1", "5", 29.9, 4, { noFisico: true })];
  assert.deepEqual(opcionesCambio("mismo", original, todas, 1).map((o) => o.varianteId), ["a1"]);
  assert.deepEqual(opcionesCambio("variante", original, todas, 1).map((o) => [o.varianteId, o.sinStock]), [["a2", true]]);
  assert.deepEqual(opcionesCambio("otro", original, todas, 1).map((o) => [o.varianteId, o.sinStock]), [["b1", false], ["c1", true]]);
  assert.equal(opcionesCambio("otro", original, todas, 4).find((o) => o.varianteId === "b1")?.sinStock, true);
});

test("estado: por despachar, en ruta, falta retiro y terminado", () => {
  const base = { estado: "por_despachar", retira: true, retiroEstado: null, entregado: false, programado: false };
  assert.equal(estadoCambio(base).clave, "por_despachar");
  assert.equal(estadoCambio({ ...base, programado: true }).clave, "en_ruta");
  assert.equal(estadoCambio({ ...base, estado: "despachado", entregado: true }).texto, "Entregado · falta retiro");
  assert.equal(estadoCambio({ ...base, estado: "despachado", entregado: true, retiroEstado: "bueno" }).clave, "terminado");
  assert.equal(estadoCambio({ ...base, retira: false, estado: "despachado", entregado: true }).texto, "Entregado");
  assert.equal(estadoCambio({ ...base, estado: "cancelado" }).clave, "cancelado");
});

test("la línea de la cronología", () => {
  assert.equal(
    lineaCronologiaCambio({ numero: "#1987-C1", tipo: "otro", original: "1 × Organizador", nuevo: "1 × Lámpara", motivo: "cliente", abierto: false, retira: true, cobro: 3.5 }),
    "Cambio #1987-C1: 1 × Organizador → 1 × Lámpara · Solicitud del cliente · se retira el original · cobrar al entregar $3.50",
  );
});

test("Code 128: cada símbolo suma 11 módulos (el final 13) y el control es el de la norma", () => {
  assert.equal(PATRONES_128.length, 107);
  PATRONES_128.forEach((p, i) => assert.equal([...p].reduce((t, d) => t + Number(d), 0), i === 106 ? 13 : 11, `patrón ${i}`));
  assert.equal(new Set(PATRONES_128).size, 107);
  // «1987-C1»: inicio B 104; datos 17 25 24 23 13 35 17; control (104 + 17 + 50 + 72 + 92 + 65 + 210 + 119) % 103 = 729 % 103 = 8.
  assert.deepEqual(valoresCode128("1987-C1"), [104, 17, 25, 24, 23, 13, 35, 17, 8, 106]);
  assert.equal(valoresCode128("ñ"), null);
  assert.match(svgCode128("1987-C1") ?? "", /^<svg[^>]+viewBox="0 0 \d+ 56"/);
});
