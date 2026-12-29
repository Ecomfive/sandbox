import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DIAS_ALERTA, diasEnCalle, rangoDe, resumirTransito, situacionDeSalida, type OrdenEnTransito } from "./en-transito";

const o = (id: string, p: Partial<OrdenEnTransito> = {}): OrdenEnTransito => ({ id, numero: `#${id}`, unidadId: "k", salidaEn: "2026-12-20", total: 10, transportista: null, ...p });

describe("diasEnCalle", () => {
  it("cuenta días enteros en hora de Panamá", () => {
    assert.equal(diasEnCalle("2026-12-20", "2026-12-22"), 2);
    assert.equal(diasEnCalle("2026-12-22T03:00:00Z", "2026-12-22"), 1); // 21 dic, 22:00 en Panamá
  });
  it("sin fecha de salida no se sabe", () => assert.equal(diasEnCalle(null, "2026-12-22"), null));
  it("nunca da negativo", () => assert.equal(diasEnCalle("2026-12-25", "2026-12-22"), 0));
});

describe("rangoDe", () => {
  it("reparte por antigüedad", () => {
    assert.deepEqual([0, 3, 4, 7, 8, 15, 16].map(rangoDe), ["0-3", "0-3", "4-7", "4-7", "8-15", "8-15", "15+"]);
  });
  it("sin dato cae en el rango más nuevo (no se alarma por falta de fecha)", () => assert.equal(rangoDe(null), "0-3"));
});

describe("resumirTransito", () => {
  const unidades = new Map([
    ["1", [{ productoId: "a", cantidad: 2 }]],
    ["2", [{ productoId: "a", cantidad: 1 }, { productoId: "b", cantidad: 3 }]],
    ["3", [{ productoId: "b", cantidad: 1 }]],
  ]);
  const ordenes = [o("1", { salidaEn: "2026-12-21" }), o("2", { salidaEn: "2026-12-10", unidadId: "n", total: 30 }), o("3", { salidaEn: "2026-12-22" })];
  const r = resumirTransito(ordenes, unidades, "2026-12-22");

  it("suma pedidos, unidades y ventas", () => {
    assert.equal(r.pedidos, 3);
    assert.equal(r.unidades, 7);
    assert.equal(r.ventas, 50);
  });
  it("separa por tienda", () => {
    assert.deepEqual(r.porTienda.k, { pedidos: 2, unidades: 3, ventas: 20 });
    assert.deepEqual(r.porTienda.n, { pedidos: 1, unidades: 4, ventas: 30 });
  });
  it("agrupa por producto, del que más sale al que menos, con su pedido más viejo", () => {
    assert.deepEqual(r.productos.map((p) => [p.productoId, p.unidades, p.pedidos, p.masAntiguo]), [["b", 4, 2, 12], ["a", 3, 2, 12]]);
  });
  it(`marca alerta pasados ${DIAS_ALERTA} días y ordena del más viejo`, () => {
    assert.equal(r.alertas, 1);
    assert.deepEqual(r.demorados.map((d) => [d.orden.id, d.dias]), [["2", 12]]);
    assert.equal(r.porRango["8-15"], 1);
    assert.equal(r.porRango["0-3"], 2);
  });
  it("sin pedidos todo es cero", () => {
    const v = resumirTransito([], new Map(), "2026-12-22");
    assert.equal(v.pedidos + v.unidades + v.alertas, 0);
  });
});

describe("situacionDeSalida", () => {
  const base = { salioEn: null, recibido: false, volvioEn: null, guias: [] };
  const guia = (estado: string) => [{ estado, estado_grupo: "en_ruta" }];
  it("un ticket impreso sin más no cuenta", () => assert.equal(situacionDeSalida(base), "sin_registro"));
  it("lo cargado por el delivery o recogido sí", () => assert.equal(situacionDeSalida({ ...base, salioEn: "2026-12-29" }), "en_calle"));
  it("generada, «Recolectado» automático o manifiesto impreso no prueban que salió", () => {
    for (const e of ["Impresion de Manifiesto", "Generado Cliente BD", "Recolectado"]) assert.equal(situacionDeSalida({ ...base, guias: guia(e) }), "guia_sin_recoger");
  });
  it("si el rastreo ya lo muestra con Servientrega, salió", () => {
    for (const e of ["Ingresando a CPL PANAMA", "Inventario CPL PANAMA", "NO HAY QUIEN RECIBA EN DOMICILIO"]) assert.equal(situacionDeSalida({ ...base, guias: guia(e) }), "en_calle");
  });
  it("un ingreso en el historial vale aunque el último estado sea un manifiesto", () => {
    const g = [{ estado: "Impresion de Manifiesto", estado_grupo: "en_ruta", historial: [{ estado: "Generado Cliente BD" }, { estado: "Recolectado" }, { estado: "Ingresando a CPL PANAMA" }, { estado: "Impresion de Manifiesto" }] }];
    assert.equal(situacionDeSalida({ ...base, guias: g }), "en_calle");
  });
  it("una guía anulada no dice nada", () => assert.equal(situacionDeSalida({ ...base, guias: guia("GUIA ANULADA") }), "sin_registro"));
  it("lo que volvió no está en la calle, salvo que haya salido otra vez después", () => {
    assert.equal(situacionDeSalida({ ...base, recibido: true, guias: guia("Asignado a Ruta") }), "volvio");
    assert.equal(situacionDeSalida({ ...base, volvioEn: "2026-12-28T15:00:00Z", guias: guia("Asignado a Ruta") }), "volvio");
    assert.equal(situacionDeSalida({ ...base, salioEn: "2026-12-29", volvioEn: "2026-12-28T15:00:00Z" }), "en_calle");
  });
});
