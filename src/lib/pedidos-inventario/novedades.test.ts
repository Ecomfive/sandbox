import assert from "node:assert/strict";
import test from "node:test";
import { novedadDeItem, novedadesDe } from "./novedades";
import type { EnvioPedido, ItemPedido, PedidoInventario } from "./reglas";

const item = (m: Partial<ItemPedido> = {}): ItemPedido => ({ id: "i1", skuId: "s1", producto: "Antena", codigo: "A1", cantidadPedida: 200, nota: null, cantidadEntregada: null, observacion: null, ...m });
const envio = (m: Partial<EnvioPedido> = {}): EnvioPedido => ({ id: "e1", itemId: "i1", bodegaId: "b1", bodega: "Deposito Externo", cantidadEnviada: 200, cantidadRecibida: 200, nota: null, confirmadoPorNombre: null, traslado: null, ...m });
const pedido = (items: ItemPedido[], envios: EnvioPedido[], m: Partial<PedidoInventario> = {}): PedidoInventario => ({
  id: "p1",
  numero: 11,
  estado: "en_proceso",
  pedidoPor: "u",
  pedidoPorNombre: "Yiletsi",
  creadoEn: "2026-12-09T10:00:00Z",
  responsableNombre: null,
  enviadoEn: null,
  recibidoPorNombre: null,
  recibidoEn: null,
  origen: null,
  traslado: null,
  items,
  envios,
  ...m,
});

test("lo que llegó como se pidió y sin comentario no es novedad", () => {
  assert.equal(novedadDeItem(pedido([item()], []), item(), [envio()]), null);
});

test("lo entregado que despacho todavía no confirma tampoco", () => {
  assert.equal(novedadDeItem(pedido([], []), item(), [envio({ cantidadEnviada: 190, cantidadRecibida: null })]), null);
});

test("inventario mandó menos de lo pedido, o llegó menos de lo mandado", () => {
  assert.equal(novedadDeItem(pedido([], []), item(), [envio({ cantidadEnviada: 190, cantidadRecibida: 190 })])?.llego, 190);
  assert.equal(novedadDeItem(pedido([], []), item(), [envio({ cantidadRecibida: 198 })])?.llego, 198);
});

test("un comentario de despacho es novedad aunque la cantidad esté completa", () => {
  const n = novedadDeItem(pedido([], []), item(), [envio({ nota: "caja golpeada" })]);
  assert.deepEqual(n?.comentarios, ["Deposito Externo: caja golpeada"]);
});

test("un producto en dos bodegas se compara con la suma", () => {
  const envios = [envio({ cantidadEnviada: 150, cantidadRecibida: 150 }), envio({ id: "e2", bodegaId: "b2", cantidadEnviada: 50, cantidadRecibida: 50 })];
  assert.equal(novedadDeItem(pedido([], []), item(), envios), null);
});

test("lo que llegó en 0 queda aunque su confirmación se borre", () => {
  const n = novedadDeItem(pedido([], []), item({ novedadCero: { bodega: "Deposito Externo", nota: "no había" } }), []);
  assert.equal(n?.llego, 0);
  assert.deepEqual(n?.comentarios, ["Deposito Externo: no había"]);
});

test("un pedido cancelado no tiene novedades", () => {
  assert.equal(novedadesDe([pedido([item({ cantidadEntregada: 0 })], [], { estado: "cancelado" })]).length, 0);
});

test("lo gestionado vuelve a quedar pendiente si cambia lo que llegó", () => {
  const antes = novedadDeItem(pedido([], []), item(), [envio({ cantidadRecibida: 190 })])!;
  const gestionado = item({ novedadGestion: "ajusté el stock", novedadGestionadaEn: "2026-12-10T00:00:00Z", novedadHuella: antes.huella });
  assert.equal(novedadDeItem(pedido([], []), gestionado, [envio({ cantidadRecibida: 190 })])?.gestion?.texto, "ajusté el stock");
  assert.equal(novedadDeItem(pedido([], []), gestionado, [envio({ cantidadRecibida: 180 })])?.gestion, null);
});

test("las capturas de lo que se hizo van con la gestión y se van si lo que llegó cambia", () => {
  const antes = novedadDeItem(pedido([], []), item(), [envio({ cantidadRecibida: 190 })])!;
  const capturas = [{ ruta: "novedades/i1/a.png", nombre: "correo.png" }];
  const gestionado = item({ novedadGestion: "envié el correo", novedadGestionadaEn: "2026-12-10T00:00:00Z", novedadHuella: antes.huella, novedadAdjuntos: capturas });
  assert.deepEqual(novedadDeItem(pedido([], []), gestionado, [envio({ cantidadRecibida: 190 })])?.gestion?.capturas, capturas);
  assert.equal(novedadDeItem(pedido([], []), gestionado, [envio({ cantidadRecibida: 180 })])?.gestion, null);
  // Sin capturas, la gestión es la de siempre (sin el campo).
  const sin = item({ novedadGestion: "ajusté", novedadGestionadaEn: "2026-12-10T00:00:00Z", novedadHuella: antes.huella });
  assert.equal("capturas" in (novedadDeItem(pedido([], []), sin, [envio({ cantidadRecibida: 190 })])?.gestion ?? {}), false);
});
