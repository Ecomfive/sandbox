import { test } from "node:test";
import assert from "node:assert/strict";
import { avisoRentabilidad, cuentaDeCampana, precioMasBajo, productoDeHallazgo, reglasIncumplidas, dejaCon, economiaDe, estadoRentable, limitesDeProductos, rentabilidadDe, unidadesDeLinea, unidadesPorNombre, type PedidoEconomia } from "./rentabilidad";
import { costoPorVenta } from "./costos-operacion";

const C = { envio: 6.27, cod: 0, operativo: 2.25 };

test("un 2x1 o un pack cuenta las unidades del producto suelto", () => {
  assert.equal(unidadesPorNombre("🔥Super PROMO 2x1 Shampoo Anticaspa"), 2);
  assert.equal(unidadesPorNombre("Base Corrector Zephoco™ ¡PROMOCIÓN 2X1! - Piel Oscura"), 2);
  assert.equal(unidadesPorNombre("PerfectX™ Terapia Articular | 🔥Compra 1 y lleva 1 GRATIS🔥"), 2);
  assert.equal(unidadesPorNombre("Seapuri | Serum 🔥¡Compra 1 y lleva 2!🔥"), 2);
  assert.equal(unidadesPorNombre("Crema Perfectx Terapia Articular 30g PACK-2"), 2);
  assert.equal(unidadesPorNombre("Shampoo Hoegoa PACK 3"), 3);
  assert.equal(unidadesPorNombre("Magnesio Complex 8en1"), 1);
  assert.equal(unidadesPorNombre("Proteína 240 cápsulas"), 1);
  assert.equal(unidadesPorNombre("Gafas +1.50"), 1);
});

test("las unidades de una línea de 2x1 o pack", () => {
  assert.equal(unidadesDeLinea(1, 2), 2);
  assert.equal(unidadesDeLinea(2, 2), 2);
  assert.equal(unidadesDeLinea(3, 2), 3);
  assert.equal(unidadesDeLinea(1, 3), 1);
  assert.equal(unidadesDeLinea(1, 3, true), 3);
  assert.equal(unidadesDeLinea(2, 3), 2);
  assert.equal(unidadesDeLinea(3, 1), 3);
});

test("la venta y el costo por pedido, en promedio", () => {
  const p = (venta: number, unidades: number, costo: number | null, fuente: PedidoEconomia["fuente"] = "compras_pais"): PedidoEconomia => ({ venta, unidades, costo, fuente, costoUnitario: costo === null ? null : costo / unidades });
  const e = economiaDe("X", [p(29.99, 1, 5), p(49.99, 2, 10), p(29.99, 1, null, null), p(0, 1, 5)]);
  assert.equal(e.pedidos, 3);
  assert.equal(e.venta, 36.66);
  assert.equal(e.unidades, 1.33);
  assert.equal(e.costoProducto, 7.5);
  assert.equal(e.costeados, 2);
  assert.equal(e.costoUnitario, 5);
  assert.equal(e.fuente, "compras_pais");
  assert.equal(economiaDe("Y", []).venta, null);
});

test("hasta qué CPA de Meta no se pierde y cuánto deja cada venta entregada", () => {
  const e = { clave: "X", pedidos: 40, venta: 39.99, unidades: 1.2, costoUnitario: 5, costoProducto: 6, costeados: 40, fuente: "compras_pais" as const };
  // Envía 80 %, entrega 75 %: envíos = 6.27 + 0.25 × 6.27 = 7.84; quedan para anuncios 39.99 − 6 − 7.84 − 2.25 = 23.90; CPA de Meta para no perder = 23.90 × 0.6 = 14.34.
  const costo = costoPorVenta(10, 0.8, 0.75, C);
  const r = rentabilidadDe(e, 0.8, 0.75, C, costo)!;
  assert.equal(r.paraAnuncios, 23.9);
  assert.equal(r.cpaParaNoPerder, 14.34);
  // Con CPA de $10: CPA real 16.67 → ganancia 39.99 − 6 − (16.667 + 7.838 + 2.25) = 7.24.
  assert.equal(r.ganancia, 7.24);
  assert.equal(r.pierde, false);
  const caro = rentabilidadDe(e, 0.8, 0.75, C, costoPorVenta(16, 0.8, 0.75, C))!;
  assert.equal(caro.pierde, true);
  // Producto que no deja nada aunque el anuncio sea gratis.
  assert.equal(rentabilidadDe({ ...e, venta: 12 }, 0.8, 0.75, C, costo)!.cpaParaNoPerder, 0);
});

test("sin datos suficientes no se calcula", () => {
  const e = { clave: "X", pedidos: 40, venta: 39.99, unidades: 1, costoUnitario: 5, costoProducto: 5, costeados: 40, fuente: "compras_pais" as const };
  assert.equal(rentabilidadDe({ ...e, pedidos: 3 }, 0.8, 0.75, C, null), null);
  assert.equal(rentabilidadDe({ ...e, costoProducto: null }, 0.8, 0.75, C, null), null);
  assert.equal(rentabilidadDe(e, null, 0.75, C, null), null);
  assert.equal(rentabilidadDe(null, 0.8, 0.75, C, null), null);
  assert.equal(rentabilidadDe(e, 0.8, 0.75, C, null)!.ganancia, null);
});

test("el aviso de rentabilidad: pierde, margen fino, sobre el tope y bien", () => {
  const l = limitesDeProductos(
    [{ clave: "X", pedidos: 40, venta: 39.99, unidades: 1, costoUnitario: 6, costoProducto: 6, costeados: 40, fuente: "compras_pais" }],
    () => ({ envio: 0.8, entrega: 0.75 }),
    C,
  ).get("X")!;
  assert.equal(l.cpaParaNoPerder, 14.34);
  assert.equal(dejaCon(l, 10), 7.23);
  assert.equal(estadoRentable(15, 10, l), "pierde");
  assert.equal(estadoRentable(12, 10, l), "sobre_tope_rentable");
  // Con un tope alto, 13 ya es el 91 % del límite.
  assert.equal(estadoRentable(13, 16, l), "margen_fino");
  assert.equal(estadoRentable(8, 10, l), "bien");
  const a = avisoRentabilidad(15, 10, l);
  assert.equal(a.tono, "alerta");
  assert.match(a.texto, /pierde \$1\.10/);
  assert.match(avisoRentabilidad(8, 10, l).texto, /deja \$10\.57/);
  // Sin venta o sin porcentajes no hay límite.
  assert.equal(limitesDeProductos([{ clave: "Y", pedidos: 2, venta: 30, unidades: 1, costoUnitario: 5, costoProducto: 5, costeados: 2, fuente: "compras_pais" }], () => ({ envio: 0.8, entrega: 0.75 }), C).size, 0);
});

test("reglas de producto: precio, utilidad mínima, margen y utilidad al menos igual al costo", () => {
  assert.deepEqual(reglasIncumplidas({ venta: 35, producto: 9, paraAnuncios: 16.54 }), []);
  assert.deepEqual(reglasIncumplidas({ venta: 22.99, producto: 4, paraAnuncios: 4 }), []);
  assert.equal(reglasIncumplidas({ venta: 19.99, producto: 2, paraAnuncios: 8 }).length, 1);
  assert.equal(reglasIncumplidas({ venta: 40, producto: 9, paraAnuncios: 8.99 }).length, 1);
  assert.equal(reglasIncumplidas({ venta: 40, producto: 1, paraAnuncios: 3 }).length, 2);
  assert.equal(reglasIncumplidas({ venta: 20, producto: 12, paraAnuncios: -1 }).length, 4);
});

test("lo que deja una campaña con su producto cuadra con sus partes", () => {
  const l = { venta: 35, producto: 9, paraAnuncios: 16.54, envio: 0.64, entrega: 0.85, cpaParaNoPerder: 9, fuente: "compras_pais" as const, unidades: 1 };
  const c = cuentaDeCampana(340, 34, l, { envio: 6.27, cod: 0, operativo: 2.25 });
  assert.equal(c.entregadas, 18.5);
  assert.equal(c.ganancia, -34.08);
  assert.ok(Math.abs(c.ingresos - c.costoProducto - c.costoEnvios - c.costoOperativo - c.anuncios - c.ganancia) < 0.2);
  assert.equal(c.gananciaPorVenta, -1.84);
  assert.equal(cuentaDeCampana(50, 0, l, { envio: 6.27, cod: 0, operativo: 2.25 }).cpaReal, null);
});

test("de qué producto habla un hallazgo", () => {
  assert.equal(productoDeHallazgo("entrega:eoaceite:mala"), "eoaceite");
  assert.equal(productoDeHallazgo("tendencia:Producto:EO Aceite:mes"), "EO Aceite");
  assert.equal(productoDeHallazgo("banda:ctr:alto:no"), null);
});

test("un suplemento no baja de $29.99, cueste lo que cueste", () => {
  const barato = { venta: 27, producto: 2, paraAnuncios: 16 };
  assert.deepEqual(reglasIncumplidas(barato), []);
  const incumple = reglasIncumplidas({ ...barato, suplemento: true });
  assert.equal(incumple.length, 1);
  assert.match(incumple[0], /menos de \$29\.99/);
  // Aunque con sus costos aguantaría menos, el precio más bajo de un suplemento sigue siendo $29.99.
  assert.equal(precioMasBajo({ venta: 33, producto: 2, paraAnuncios: 24, suplemento: true }, 1, 1, 10), 29.99);
});

test("el precio más bajo deja pagar un CPA igual al tope sin perder", () => {
  // Cuesta $14 sin anuncios; con 64 % de envío y 85 % de entrega, un CPA de $10 pide $18.39 por venta entregada.
  const piso = precioMasBajo({ venta: 38, producto: 5, paraAnuncios: 24 }, 0.64, 0.85, 10);
  assert.equal(piso, 32.39);
  assert.ok(Math.abs((piso - 14) * 0.64 * 0.85 - 10) < 0.01);
});

test("el piso va por el rango de precio: $35 desde $40 y $29.99 desde $30", () => {
  const barato = { producto: 2, paraAnuncios: 30 };
  assert.equal(precioMasBajo({ venta: 44, ...barato }, 1, 1, 10), 35);
  assert.equal(precioMasBajo({ venta: 44, ...barato, suplemento: true }, 1, 1, 10), 35);
  assert.equal(precioMasBajo({ venta: 34, producto: 2, paraAnuncios: 24 }, 1, 1, 10), 29.99);
  assert.equal(precioMasBajo({ venta: 28, producto: 2, paraAnuncios: 18 }, 1, 1, 10), 22.99);
});

test("CPA máximo con utilidad mínima e ITBMS (10 dic 2026)", () => {
  const e = { clave: "X", pedidos: 40, venta: 32.1, unidades: 1, costoUnitario: 6, costoProducto: 6, costeados: 40, fuente: "hoja" as const };
  // Sin extras no hay CPA máximo y la cuenta es la de siempre.
  const antes = rentabilidadDe(e, 0.8, 0.75, C, null)!;
  assert.equal(antes.cpaMaximo, undefined);
  assert.equal(antes.paraAnuncios, 16.01);
  // Con ITBMS 7 % la venta neta es $30: quedan 30 − 6 − 7.84 − 2.25 = 13.91; para no perder 13.91 × 0.6 = 8.35; dejando $4, (13.91 − 4) × 0.6 = 5.95.
  const r = rentabilidadDe(e, 0.8, 0.75, { ...C, itbms: 7, reserva: 4 }, null)!;
  assert.deepEqual([r.paraAnuncios, r.cpaParaNoPerder, r.cpaMaximo], [13.91, 8.35, 5.95]);
  // Pasar del máximo sin perder es margen fino.
  const l = { venta: 32.1, producto: 6, paraAnuncios: 13.91, envio: 0.8, entrega: 0.75, cpaParaNoPerder: 8.35, cpaMaximo: 5.95, fuente: "hoja" as const, unidades: 1 };
  assert.equal(estadoRentable(6.5, 10, l), "margen_fino");
  assert.equal(estadoRentable(5, 10, l), "bien");
});
