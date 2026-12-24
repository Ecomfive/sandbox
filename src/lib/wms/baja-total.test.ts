import assert from "node:assert/strict";
import test from "node:test";
import { motivoDeBaja, planDeBajaEnBodega, textoDeLoQueQueda, totalDeBaja, type LoteDeBaja, type StockDeBaja } from "./baja-total";

const stock = (m: Partial<StockDeBaja> = {}): StockDeBaja => ({ skuId: "s1", bodegaId: "b1", fisico: 100, reservado: 0, danado: 0, inspeccion: 0, retenido: 0, ...m });

test("sin nada con otro destino, sale todo el físico", () => {
  const l = planDeBajaEnBodega(stock(), [], false);
  assert.equal(l.unidades, 100);
  assert.equal(l.queda, 0);
  assert.equal(l.aviso, null);
  assert.deepEqual(l.operaciones, [{ skuId: "s1", bodegaId: "b1", loteId: null, unidades: 100 }]);
});

test("lo reservado, dañado, retenido o en inspección no se toca y se dice por qué", () => {
  const l = planDeBajaEnBodega(stock({ reservado: 5, danado: 2, retenido: 1 }), [], false);
  assert.equal(l.unidades, 92);
  assert.equal(l.queda, 8);
  assert.match(l.aviso ?? "", /Quedan 5 reservadas para pedidos, 2 dañadas y 1 retenida: se resuelven aparte: lo dañado y lo retenido, en Defectuosos\./);
  const nada = planDeBajaEnBodega(stock({ fisico: 4, reservado: 4 }), [], false);
  assert.equal(nada.unidades, 0);
  assert.deepEqual(nada.operaciones, []);
  assert.match(nada.aviso ?? "", /No sale nada: 4 reservadas para pedidos\. Se resuelven aparte/);
});

test("un saldo negativo o en cero no genera movimientos", () => {
  assert.equal(planDeBajaEnBodega(stock({ fisico: -3 }), [], false).unidades, 0);
  assert.match(planDeBajaEnBodega(stock({ fisico: -3 }), [], false).aviso ?? "", /negativo/);
  assert.equal(planDeBajaEnBodega(stock({ fisico: 0 }), [], false).operaciones.length, 0);
});

test("con vencimiento sale cada lote entero, uno por movimiento", () => {
  const lotes: LoteDeBaja[] = [
    { skuId: "s1", bodegaId: "b1", loteId: "l1", codigo: "Vence 2027-01-01", cantidad: 60 },
    { skuId: "s1", bodegaId: "b1", loteId: "l2", codigo: "Vence 2027-06-01", cantidad: 40 },
    { skuId: "s1", bodegaId: "b1", loteId: "l3", codigo: "viejo", cantidad: 0 },
    { skuId: "s2", bodegaId: "b1", loteId: "l9", codigo: "otro producto", cantidad: 7 },
  ];
  const l = planDeBajaEnBodega(stock(), lotes, true);
  assert.equal(l.unidades, 100);
  assert.deepEqual(l.operaciones.map((o) => [o.loteId, o.unidades]), [["l1", 60], ["l2", 40]]);
});

test("con vencimiento no se toca si hay unidades con otro destino o si los lotes no cuadran", () => {
  const lotes: LoteDeBaja[] = [{ skuId: "s1", bodegaId: "b1", loteId: "l1", codigo: "a", cantidad: 100 }];
  const conOtras = planDeBajaEnBodega(stock({ danado: 1 }), lotes, true);
  assert.equal(conOtras.unidades, 0);
  assert.match(conOtras.aviso ?? "", /no se sabe de qué lote/);
  const noCuadra = planDeBajaEnBodega(stock({ fisico: 120 }), lotes, true);
  assert.equal(noCuadra.unidades, 0);
  assert.match(noCuadra.aviso ?? "", /no suman/);
});

test("el total y el motivo", () => {
  assert.equal(totalDeBaja([{ unidades: 100 }, { unidades: 25 }]), 125);
  assert.deepEqual(motivoDeBaja("  se saca  del   sistema "), { motivo: "Baja total del producto: se saca del sistema" });
  assert.ok("error" in motivoDeBaja(""));
  assert.ok("error" in motivoDeBaja("ok"));
  assert.ok("error" in motivoDeBaja(null));
  assert.equal(textoDeLoQueQueda(stock()), "");
});
