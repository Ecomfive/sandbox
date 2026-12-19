import assert from "node:assert/strict";
import { test } from "node:test";
import { categoriaDeMovimiento, comisionDeBodega, dineroDeOrden, type MovimientoCartera } from "./pedidos-dinero";

const mov = (id: string, fecha: string, tipo: string, monto: number, descripcion: string): MovimientoCartera => ({ id, fecha, tipo, monto, descripcion, guia: "G1" });

test("pedidos-dinero: clasifica los movimientos por su descripción", () => {
  assert.equal(categoriaDeMovimiento({ tipo: "ENTRADA", descripcion: "ENTRADA POR GANANCIA EN LA ORDEN COMO PROVEEDOR: 1 GUIA: X" }), "ganancia");
  assert.equal(categoriaDeMovimiento({ tipo: "SALIDA", descripcion: "SALIDA POR CORRECCION DE ESTADO DE GUIA COMO PROVEEDOR. ORDEN ID: 1" }), "correccion");
  assert.equal(categoriaDeMovimiento({ tipo: "SALIDA", descripcion: "COBRO DE FLETE POR ORDEN 5 GARANTIA" }), "flete");
  assert.equal(categoriaDeMovimiento({ tipo: "ENTRADA", descripcion: "PAGO POR COMISION DE REFERIDOS. ORDEN ID 1" }), "referidos");
  assert.equal(categoriaDeMovimiento({ tipo: "SALIDA", descripcion: null }), "otro");
});

test("pedidos-dinero: una entregada pagada en dos pagos suma los dos y marca la fecha del último", () => {
  const d = dineroDeOrden([mov("2", "2026-09-20", "ENTRADA", 6, "ENTRADA POR GANANCIA EN LA ORDEN"), mov("1", "2026-09-10", "ENTRADA", 4.5, "ENTRADA POR GANANCIA EN LA ORDEN")], true);
  assert.equal(d.pagado, 10.5);
  assert.equal(d.nPagos, 2);
  assert.equal(d.fechaPago, "2026-09-20");
  assert.equal(d.estadoPago, "pagada");
  assert.equal(d.neto, 10.5);
});

test("pedidos-dinero: pagada y luego cobrada de vuelta", () => {
  const d = dineroDeOrden([mov("1", "2026-09-10", "ENTRADA", 10, "ENTRADA POR GANANCIA EN LA ORDEN"), mov("2", "2026-10-02", "SALIDA", 10, "SALIDA POR CORRECCION DE ESTADO DE GUIA COMO PROVEEDOR")], false);
  assert.equal(d.estadoPago, "pagada_y_cobrada");
  assert.equal(d.correcciones, 10);
  assert.equal(d.neto, 0);
});

test("pedidos-dinero: entregada sin movimientos = sin pago; en camino sin movimientos no aplica; pagada sin entregar avisa", () => {
  assert.equal(dineroDeOrden([], true).estadoPago, "sin_pago");
  assert.equal(dineroDeOrden([], false).estadoPago, "no_aplica");
  assert.equal(dineroDeOrden([mov("1", "2026-09-10", "ENTRADA", 3, "ENTRADA POR GANANCIA EN LA ORDEN")], false).estadoPago, "pagada_sin_entregar");
});

test("pedidos-dinero: separa el flete de la orden del flete de recolección", () => {
  const d = dineroDeOrden([mov("1", "2026-09-10", "SALIDA", 3, "COBRO DE FLETE POR ORDEN 9 GARANTIA"), mov("2", "2026-09-11", "SALIDA", 2, "COBRO DE FLETE POR RECOLECCION DE GARANTIA 9")], true);
  assert.equal(d.flete, 3);
  assert.equal(d.recoleccion, 2);
  assert.equal(d.cobros, 5);
});

test("pedidos-dinero: la comisión es solo de la bodega 280", () => {
  assert.equal(comisionDeBodega(280), 1.5);
  assert.equal(comisionDeBodega(81), 0);
  assert.equal(comisionDeBodega(null), 0);
});
