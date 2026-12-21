import assert from "node:assert/strict";
import { test } from "node:test";
import { columnaDinero, columnaPedidos } from "./resumen-columnas";
import { leerMeses } from "./resumen-mensual";

const base = { filas: 0, pedidos: 0, cancelados: 0, rechazados: 0, entregados: 0, estados: {}, ganancia_entregados: 0, ganancia_otros: 0, entregados_sin_pago: 0, ordenes_b280: 0, sin_bodega: 0, flete_garantia: 0, flete_recoleccion_garantia: 0, devolucion_garantia: 0, indemnizaciones: 0, otras_salidas_guia: 0, otros_cobros_sin_guia: 0, pagos_ganancia: 0, retiros: 0, pagos_internacionales: 0, transferencias_enviadas: 0, otras_entradas: 0 };
const sep = leerMeses([{ ...base, periodo: "2026-09-01", pedidos: 100, entregados: 70, cancelados: 5, rechazados: 2, estados: { ENTREGADO: 70, DEVOLUCION: 20, "EN PROCESO DE DEVOLUCION": 6, NOVEDAD: 4, PENDIENTE: 0 }, ganancia_entregados: 1000, ganancia_otros: 20, ordenes_b280: 40, flete_garantia: 10, indemnizaciones: 5, otros_cobros_sin_guia: 3, retiros: 500 }])[0];

test("columna izquierda: pedidos por estado, % de entrega y devoluciones que llegaron a despacho", () => {
  const [pedidos, devoluciones] = columnaPedidos(sep, 8, "/x");
  assert.deepEqual(pedidos.lineas.slice(0, 5).map((l) => l.etiqueta), ["Pedidos del mes", "Entregado", "Devolución", "Novedad", "En proceso de devolución"]);
  assert.equal(pedidos.lineas.find((l) => l.etiqueta === "% de entrega")?.valor, 0.7);
  assert.ok(!pedidos.lineas.some((l) => l.etiqueta === "Pendiente"), "un estado con 0 no sale");
  const v = (e: string) => devoluciones.lineas.find((l) => l.etiqueta === e);
  assert.equal(v("Devueltas (estado Devolución)")?.valor, 20);
  assert.equal(v("Ya llegaron a despacho")?.valor, 12);
  assert.equal(v("Sin llegar a despacho")?.valor, 8);
  assert.equal(v("Sin llegar a despacho")?.tipo, "aviso");
  assert.equal(v("Devolución en camino o en bodega")?.valor, 6);
});

test("columna izquierda: sin el Seguimiento no inventa cuántas llegaron", () => {
  const [, devoluciones] = columnaPedidos(sep, null);
  assert.ok(!devoluciones.lineas.some((l) => l.etiqueta.includes("llegar") || l.etiqueta.includes("llegaron")));
  const [, todas] = columnaPedidos(sep, 99);
  assert.equal(todas.lineas.find((l) => l.etiqueta === "Ya llegaron a despacho")?.valor, 0);
});

test("columna derecha: ganancia, comisión B280, coste y la billetera separada", () => {
  const sinCoste = columnaDinero(sep);
  const cierre = sinCoste[0].lineas;
  assert.equal(cierre.find((l) => l.etiqueta === "Ganancia total")?.valor, 1020);
  assert.equal(cierre.find((l) => l.etiqueta === "Comisión B280")?.valor, 60);
  assert.equal(cierre.find((l) => l.etiqueta === "Coste de productos entregados")?.valor, null);
  assert.equal(sinCoste[1].lineas.at(-1)?.valor, 18);
  assert.equal(sinCoste[2].lineas.find((l) => l.etiqueta === "Retiros de saldo")?.valor, 500);
  const conCoste = columnaDinero({ ...sep, coste_productos: 300.456, unidades_sin_costo: 3, entregados_sin_detalle: 2 });
  assert.equal(conCoste[0].lineas.find((l) => l.etiqueta === "Coste de productos entregados")?.valor, 300.46);
  assert.equal(conCoste[0].lineas.filter((l) => l.tipo === "aviso").length, 2);
});

test("columna derecha: la compensación por garantía se abre en sus cinco partes y suman el total", () => {
  const gasto = columnaDinero(sep)[1].lineas;
  const v = (e: string) => gasto.find((l) => l.etiqueta === e)?.valor ?? NaN;
  const partes = ["Flete por garantía", "Flete por recolección de garantía", "Devolución de dinero por garantía", "Indemnizaciones", "Otras salidas con guía"].map(v);
  assert.ok(partes.every((x) => !Number.isNaN(x)), "salen los cinco renglones");
  assert.equal(Math.round(partes.reduce((a, b) => a + b, 0) * 100) / 100, v("Total compensación por garantía"));
});
