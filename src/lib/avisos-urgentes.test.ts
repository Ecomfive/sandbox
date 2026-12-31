import assert from "node:assert/strict";
import test from "node:test";
import { contarUrgentes, esSeccionUrgente, hayUrgentes, PREFIJO_ADELANTO, PREFIJO_PRECIO, SIN_URGENTES, textoDeUrgentes, urgentesDeMenu } from "./avisos-urgentes";

const avisos = [
  { titulo: "Despacho pide a inventario: PED-0004", href: "/inventario-pedidos-despacho" },
  { titulo: "PED-0003 fue editado", href: "/inventario-pedidos-despacho" },
  { titulo: "PED-0002 fue enviado", href: "/inventario-despacho/solicitudes" },
  { titulo: "PED-0001 fue enviado", href: "/despacho-ciudad/pedir-inventario" },
  { titulo: "Llega a puerto: OC-0123", href: "/llegadas?tipo=puerto" },
  // No ponen nada en rojo: En Bodega, «¿Cuánto hay?» y una mención.
  { titulo: "En bodega: OC-0100", href: "/llegadas/abc" },
  { titulo: "Nicol pide fotos", href: "/inventario-pedidos-despacho/cuanto-hay" },
  { titulo: "Te mencionaron", href: "/compras/lista" },
];

test("solo los pedidos y la mercancía en puerto ponen el menú en rojo, cada uno en su entrada", () => {
  const u = contarUrgentes(avisos);
  assert.deepEqual(u, { pedidos: 2, solicitudes: 2, llegadas: 1, correcciones: 0, precios: 0, adelantos: 0 });
  assert.ok(hayUrgentes(u));
  assert.deepEqual(
    ["/inventario-pedidos-despacho", "/inventario-despacho", "/llegadas", "/inventario"].map((h) => urgentesDeMenu(u, h)),
    [2, 2, 1, 0],
  );
  assert.ok(!hayUrgentes(SIN_URGENTES));
});

test("el texto dice qué hay y solo se aceptan las secciones conocidas", () => {
  assert.equal(textoDeUrgentes({ pedidos: 1, solicitudes: 0, llegadas: 0, correcciones: 0, precios: 0, adelantos: 0 }), "Hay un aviso de pedido sin ver");
  assert.equal(textoDeUrgentes({ pedidos: 1, solicitudes: 2, llegadas: 4, correcciones: 0, precios: 0, adelantos: 0 }), "Hay 3 avisos de pedidos sin ver y llegó mercancía a puerto");
  assert.equal(textoDeUrgentes({ pedidos: 0, solicitudes: 0, llegadas: 1, correcciones: 0, precios: 0, adelantos: 0 }), "Llegó mercancía a puerto");
  assert.equal(textoDeUrgentes(SIN_URGENTES), "");
  assert.deepEqual([esSeccionUrgente("llegadas"), esSeccionUrgente("toString"), esSeccionUrgente(3)], [true, false, false]);
});

test("una recepción corregida pone en rojo la entrada de Inventario y se dice en el texto", () => {
  const u = contarUrgentes([
    { titulo: "Recepción corregida · ECOM01-0576 · COLAG/NEOCELL", href: "/inventario/recepcion?ver=recibidas&buscar=ECOM01-0576" },
    { titulo: "Recepción corregida · ECOM01-0513 · ROLLOS/ZEBRA", href: "/inventario/recepcion?ver=recibidas&buscar=ECOM01-0513" },
  ]);
  assert.deepEqual(u, { pedidos: 0, solicitudes: 0, llegadas: 0, correcciones: 2, precios: 0, adelantos: 0 });
  assert.ok(hayUrgentes(u));
  assert.equal(urgentesDeMenu(u, "/inventario"), 2);
  assert.equal(esSeccionUrgente("correcciones"), true);
  assert.equal(textoDeUrgentes(u), "Se corrigió lo recibido de un producto");
});

test("un precio por responder pone en rojo Pedidos de tienda", () => {
  const u = contarUrgentes([{ titulo: `${PREFIJO_PRECIO}: #1873 (KENKU)`, href: "/tienda-pedidos?precio=13632491877" }]);
  assert.equal(u.precios, 1);
  assert.ok(hayUrgentes(u));
  assert.equal(urgentesDeMenu(u, "/tienda-pedidos"), 1);
  assert.equal(textoDeUrgentes(u), "Un delivery espera respuesta de un precio");
});

test("un pago por adelantado de un delivery pone en rojo Conciliación bancaria", () => {
  const u = contarUrgentes([{ titulo: `${PREFIJO_ADELANTO}: #150219 (Oferfy)`, href: "/conciliacion-bancaria/cobros-tiendas?adelanto=1" }]);
  assert.equal(u.adelantos, 1);
  assert.equal(u.precios, 0);
  assert.equal(urgentesDeMenu(u, "/conciliacion-bancaria"), 1);
  assert.equal(textoDeUrgentes(u), "Un delivery espera que confirmes un pago por adelantado");
});
