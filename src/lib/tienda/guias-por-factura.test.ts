import assert from "node:assert/strict";
import test from "node:test";
import { claveDeNumero, numerosDeFactura, unirGuiaPorFactura, type GuiaParaUnir, type OrdenCandidata } from "./guias-por-factura";

const orden = (id: string, numero: string, unidad: string, fecha = "2026-12-01", total: number | null = 30): OrdenCandidata => ({ id, numero, unidad_id: unidad, fecha, total });
const guia = (extra: Partial<GuiaParaUnir> = {}): GuiaParaUnir => ({ guia: "7224", tienda_id: "oferfy", numero_pedido: "#148547", fecha_emision: "2026-12-05", recaudo: null, ...extra });
const unidades = (id: string) => new Set(id === "oferfy" ? ["u-oferfy"] : id === "kenku" ? ["u-kenku"] : []);
const mapa = (...os: OrdenCandidata[]) => new Map(os.map((o) => [claveDeNumero(o.numero), [o]] as const));

test("los números de una factura: uno, dos pedidos juntos o texto que no es un pedido", () => {
  assert.deepEqual(numerosDeFactura("#45800"), ["45800"]);
  assert.deepEqual(numerosDeFactura("#45800,#45802"), ["45800", "45802"]);
  assert.deepEqual(numerosDeFactura("#CS20258"), ["CS20258"]);
  assert.deepEqual(numerosDeFactura("ROBERTO LIC ADUANAS"), []);
  assert.deepEqual(numerosDeFactura(null), []);
  assert.deepEqual(numerosDeFactura("#45800, #45800"), ["45800"]);
});

test("una guía con el número de un pedido de su tienda se une a ese pedido", () => {
  const u = unirGuiaPorFactura(guia(), mapa(orden("o1", "#148547", "u-oferfy")), unidades);
  assert.deepEqual(u, { guia: "7224", orden_id: "o1", otras_ordenes: [], deOtraTienda: false });
});

test("con dos pedidos en la factura, el primero va en la guía y el otro en «otras»", () => {
  const u = unirGuiaPorFactura(guia({ numero_pedido: "#45800,#45802" }), mapa(orden("a", "#45800", "u-oferfy"), orden("b", "#45802", "u-oferfy")), unidades);
  assert.equal(u?.orden_id, "a");
  assert.deepEqual(u?.otras_ordenes, ["b"]);
});

test("si solo se encuentra uno de los dos pedidos, la guía se une a ese", () => {
  const u = unirGuiaPorFactura(guia({ numero_pedido: "#45800,#99999" }), mapa(orden("a", "#45800", "u-oferfy")), unidades);
  assert.equal(u?.orden_id, "a");
  assert.deepEqual(u?.otras_ordenes, []);
});

test("una guía de Kenku que salió por la cuenta de Oferfy se une a su pedido y queda marcada como de otra tienda", () => {
  const u = unirGuiaPorFactura(guia({ numero_pedido: "#2589", recaudo: 32.9 }), mapa(orden("k1", "#2589", "u-kenku", "2026-12-01", 32.9)), unidades);
  assert.equal(u?.orden_id, "k1");
  assert.equal(u?.deOtraTienda, true);
});

test("el pedido de otra tienda no se une si el cobro de la guía no cuadra con su total", () => {
  assert.equal(unirGuiaPorFactura(guia({ numero_pedido: "#2589", recaudo: 99.99 }), mapa(orden("k1", "#2589", "u-kenku", "2026-12-01", 32.9)), unidades), null);
});

test("el pedido de otra tienda no se une si es de hace más de 45 días", () => {
  assert.equal(unirGuiaPorFactura(guia({ numero_pedido: "#2589", fecha_emision: "2026-12-20" }), mapa(orden("k1", "#2589", "u-kenku", "2026-09-01")), unidades), null);
  assert.equal(unirGuiaPorFactura(guia({ numero_pedido: "#2589", fecha_emision: "2026-12-20" }), mapa(orden("k1", "#2589", "u-kenku", "2026-12-10")), unidades)?.orden_id, "k1");
});

test("un número que es de dos pedidos de tiendas distintas no se une a ninguno", () => {
  const m = new Map([["2589", [orden("k1", "#2589", "u-kenku"), orden("c1", "#2589", "u-clicksi")]]]);
  assert.equal(unirGuiaPorFactura(guia({ numero_pedido: "#2589" }), m, unidades), null);
});

test("si el número está en la propia tienda y en otra, manda el de la propia", () => {
  const m = new Map([["2589", [orden("o1", "#2589", "u-oferfy"), orden("k1", "#2589", "u-kenku")]]]);
  const u = unirGuiaPorFactura(guia({ numero_pedido: "#2589" }), m, unidades);
  assert.equal(u?.orden_id, "o1");
  assert.equal(u?.deOtraTienda, false);
});

test("una guía emitida antes que el pedido no se une", () => {
  assert.equal(unirGuiaPorFactura(guia({ fecha_emision: "2026-11-20" }), mapa(orden("o1", "#148547", "u-oferfy", "2026-12-01")), unidades), null);
});

test("sin número de pedido en la factura, la guía sigue suelta", () => {
  assert.equal(unirGuiaPorFactura(guia({ numero_pedido: "ROBERTO LIC ADUANAS" }), new Map(), unidades), null);
});
