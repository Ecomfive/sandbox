import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { diaPanama, planificarOrden, problemaDeLineas, salidaDe, type OrdenConciliar } from "./salidas-venta";

const linea = (sku: string | null, maestro: string | null, producto = "Producto") => ({ producto, sku, skuMaestroId: maestro, cantidad: 1 });
const orden = (p: Partial<OrdenConciliar> = {}): OrdenConciliar => ({ fase: "despachada", stockReservado: false, stockDescontado: false, salidaEn: "2026-12-21T15:00:00Z", lineas: [linea("A1", "m1")], ...p });

describe("diaPanama", () => {
  it("una fecha sin hora se toma tal cual", () => assert.equal(diaPanama("2026-12-21"), "2026-12-21"));
  it("pasa la hora UTC al día de Panamá", () => {
    assert.equal(diaPanama("2026-12-22T03:00:00Z"), "2026-12-21");
    assert.equal(diaPanama("2026-12-21T15:00:00Z"), "2026-12-21");
  });
  it("sin dato o dato roto devuelve null", () => {
    assert.equal(diaPanama(null), null);
    assert.equal(diaPanama("nada"), null);
  });
});

describe("salidaDe", () => {
  it("toma el primer momento conocido", () => {
    assert.equal(salidaDe({ despachada_en: "a", entregada_en: "b", fecha: "c" }), "a");
    assert.equal(salidaDe({ entregada_en: "b", fecha: "c" }), "b");
    assert.equal(salidaDe({ fecha_envio: "d", fecha: "c" }), "d");
    assert.equal(salidaDe({}), null);
  });
});

describe("planificarOrden", () => {
  const desde = "2026-12-21";
  it("descuenta un pedido despachado desde el corte", () => assert.deepEqual(planificarOrden(orden(), desde), { accion: "despachar" }))
  it("también el entregado y el devuelto: salieron", () => {
    assert.deepEqual(planificarOrden(orden({ fase: "entregada" }), desde), { accion: "despachar" })
    assert.deepEqual(planificarOrden(orden({ fase: "devuelta" }), desde), { accion: "despachar" })
  });
  it("no toca lo que salió antes del corte", () => assert.deepEqual(planificarOrden(orden({ salidaEn: "2026-12-20T20:00:00Z" }), desde), { accion: "nada" }))
  it("el día de corte cuenta completo (hora de Panamá)", () => assert.deepEqual(planificarOrden(orden({ salidaEn: "2026-12-21T05:30:00Z" }), desde), { accion: "despachar" }))
  it("no descuenta dos veces", () => assert.deepEqual(planificarOrden(orden({ stockDescontado: true }), desde), { accion: "nada" }))
  it("un pedido sin salir no se toca", () => {
    assert.deepEqual(planificarOrden(orden({ fase: "por_confirmar" }), desde), { accion: "nada" })
    assert.deepEqual(planificarOrden(orden({ fase: "confirmada" }), desde), { accion: "nada" })
    assert.deepEqual(planificarOrden(orden({ fase: null }), desde), { accion: "nada" })
  });
  it("sin fecha de salida no adivina", () => assert.deepEqual(planificarOrden(orden({ salidaEn: null }), desde), { accion: "nada" }))
  it("un pedido solo con servicios (sin líneas de producto) no descuenta", () => assert.deepEqual(planificarOrden(orden({ lineas: [] }), desde), { accion: "nada" }))
  it("una línea sin SKU frena todo el pedido y lo dice", () => {
    const p = planificarOrden(orden({ lineas: [linea("A1", "m1"), linea(null, null, "Spray Bee Venom")] }), desde);
    assert.deepEqual(p, { accion: "problema", detalle: "1 línea sin SKU: Spray Bee Venom" })
  });
  it("un SKU sin producto vinculado también frena", () => {
    const p = planificarOrden(orden({ lineas: [linea("ZZ9", null)] }), desde);
    assert.deepEqual(p, { accion: "problema", detalle: "SKU sin producto en el sistema: ZZ9" })
  });
  it("un cancelado que había reservado libera; si no, nada", () => {
    assert.deepEqual(planificarOrden(orden({ fase: "cancelada", stockReservado: true }), desde), { accion: "liberar" })
    assert.deepEqual(planificarOrden(orden({ fase: "cancelada" }), desde), { accion: "nada" })
    assert.deepEqual(planificarOrden(orden({ fase: "cancelada", stockReservado: true, stockDescontado: true }), desde), { accion: "nada" })
  });
});

describe("problemaDeLineas", () => {
  it("todo vinculado: sin problema", () => assert.equal(problemaDeLineas([linea("A", "m")]), null));
  it("junta los dos tipos", () => {
    assert.equal(problemaDeLineas([linea(null, null, "X"), linea(null, null, "Y"), linea("B", null)]), "2 líneas sin SKU: X, Y · SKU sin producto en el sistema: B");
  });
});
