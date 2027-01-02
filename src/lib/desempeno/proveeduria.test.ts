import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  alPasoActual, alertasProveeduria, cambioPct, compararMes, crucesEntrePaises, entregaPct, franjaDe, gananciaPorMes, leerMeta, mesAnterior, mesElegido, metaVigente, porReponer,
  queCaen, queSuben, resumirDropshippers, resumirEntregas, resumirInventario, serieDeUnidades, tasaDelMes, ultimoDiaDe, type ProductoPais,
} from "./proveeduria";

const venta = (dia: string, pedidas: number, canceladas = 0, devueltas = 0) => ({ producto: 1, dia, pedidas, ordenes: pedidas, canceladas, rechazadas: 0, devueltas });
const prod = (x: Partial<ProductoPais>): ProductoPais => ({ nombre: "P", skuId: null, sku: null, activo: true, stock: 0, netas30: 0, antes: 0, diasInventario: null, costo: null, ...x });

describe("Desempeño › Proveeduría: el mes", () => {
  it("en los primeros días se ve el último mes completo; después, el que corre", () => {
    const meses = ["2026-11", "2026-12", "2027-01"];
    assert.equal(mesElegido(undefined, "2027-01-02", meses), "2026-12");
    assert.equal(mesElegido(undefined, "2027-01-07", meses), "2027-01");
    assert.equal(mesElegido(undefined, "2026-12-31", meses), "2026-12");
    assert.equal(mesElegido("2026-11", "2027-01-20", meses), "2026-11");
    assert.equal(mesElegido("2020-01", "2027-01-20", meses), "2027-01");
  });
  it("cambia de año y conoce el último día", () => {
    assert.equal(mesAnterior("2027-01"), "2026-12");
    assert.equal(mesAnterior("2026-12", -1), "2027-01");
    assert.equal(ultimoDiaDe("2026-02"), "2026-02-28");
  });
  it("un mes completo se compara con el anterior completo; el que corre, con los mismos días", () => {
    const serie = serieDeUnidades([venta("2026-11-05", 10), venta("2026-11-25", 30), venta("2026-12-05", 20, 2, 3), venta("2026-12-20", 5)], "2026-12-10");
    const c = compararMes(serie, "2026-12", "2026-12-10");
    assert.deepEqual([c.enCurso, c.hasta, c.actual.netas, c.anterior.netas], [true, 10, 15, 10]);
    assert.equal(alPasoActual(c, "2026-12"), 47);
    const lleno = compararMes(serieDeUnidades([venta("2026-11-25", 30), venta("2026-12-05", 20)], "2026-12-31"), "2026-12", "2026-12-31");
    assert.deepEqual([lleno.enCurso, lleno.actual.netas, lleno.anterior.netas], [false, 20, 30]);
    assert.equal(alPasoActual(lleno, "2026-12"), null);
  });
  it("sin base no hay cambio que mostrar", () => {
    assert.equal(cambioPct(5, 0), null);
    assert.equal(cambioPct(50, 100), -50);
  });
});

describe("Desempeño › Proveeduría: metas", () => {
  it("vale la del mes o la última puesta antes", () => {
    const metas = [{ mes: "2026-12-01", netas: 15000 }, { mes: "2027-02-01", netas: 18000 }];
    assert.equal(metaVigente(metas, "2026-11"), null);
    assert.deepEqual(metaVigente(metas, "2027-01"), { netas: 15000, desde: "2026-12" });
    assert.equal(metaVigente(metas, "2027-02")?.netas, 18000);
  });
  it("lee miles con punto o coma y rechaza lo que no es un entero", () => {
    assert.deepEqual(leerMeta("15.000"), { netas: 15000 });
    assert.deepEqual(leerMeta(" "), { netas: null });
    for (const malo of ["abc", "-5", "0", "99999999999"]) assert.ok("error" in leerMeta(malo), malo);
  });
});

describe("Desempeño › Proveeduría: inventario", () => {
  it("pone cada producto en su franja", () => {
    assert.equal(franjaDe(prod({ netas30: 30, stock: 0, diasInventario: 0 })), "agota");
    assert.equal(franjaDe(prod({ netas30: 30, stock: 30, diasInventario: 30 })), "sano");
    assert.equal(franjaDe(prod({ netas30: 1, stock: 300, diasInventario: 9000 })), "lento");
    assert.equal(franjaDe(prod({ netas30: -2, stock: 300 })), "quieto");
    assert.equal(franjaDe(prod({ stock: 0 })), null);
    assert.equal(franjaDe(prod({ stock: 50, activo: false })), null);
  });
  it("suma la plata al costo y avisa lo lento o quieto sin costo", () => {
    const r = resumirInventario([prod({ stock: 10, costo: 2 }), prod({ stock: 5 }), prod({ netas30: 30, stock: 30, diasInventario: 30, costo: 1 })]);
    assert.deepEqual([r.plata.quieto, r.unidades.quieto, r.plata.sano, r.sinCosto], [20, 15, 30, 1]);
  });
  it("ordena lo que se agota, sube y cae", () => {
    const l = [prod({ nombre: "a", netas30: 40, antes: 10, diasInventario: 3, stock: 4 }), prod({ nombre: "b", netas30: 90, antes: 100, diasInventario: 0 }), prod({ nombre: "c", netas30: 5, antes: 60, stock: 50, diasInventario: 300 })];
    assert.deepEqual(porReponer(l).map((x) => x.nombre), ["b", "a"]);
    assert.deepEqual(queSuben(l).map((x) => x.nombre), ["a"]);
    assert.deepEqual(queCaen(l).map((x) => x.nombre), ["c", "b"]);
  });
  it("cruza lo que falta en un país con lo que sobra en otro", () => {
    const falta = { ...prod({ sku: "S1", netas30: 550, diasInventario: 0 }), camino: 0 };
    const sobra = { ...prod({ sku: "S1", netas30: 56, stock: 3883, diasInventario: 2080 }), camino: 0 };
    const poco = { ...prod({ sku: "S1", netas30: 1, stock: 20, diasInventario: 600 }), camino: 0 };
    assert.equal(crucesEntrePaises([{ codigo: "PA", productos: [falta] }, { codigo: "MX", productos: [sobra] }])[0].filas.length, 2);
    assert.equal(crucesEntrePaises([{ codigo: "PA", productos: [falta] }, { codigo: "MX", productos: [poco] }]).length, 0);
  });
});

describe("Desempeño › Proveeduría: entregas y dropshippers", () => {
  it("solo cuentan los pedidos terminados", () => {
    const e = resumirEntregas([
      { transportadora: "Uno", estado: "ENTREGADO", ordenes: 50 },
      { transportadora: "Uno", estado: "DEVOLUCION", ordenes: 50 },
      { transportadora: "Dos", estado: "RECHAZADO", ordenes: 10 },
      { transportadora: null, estado: "CANCELADO", ordenes: 999 },
      { transportadora: "Dos", estado: "EN CAMINO", ordenes: 999 },
    ]);
    assert.deepEqual([e.entregadas, e.volvieron, e.mayor?.nombre, entregaPct([e])], [50, 60, "Uno", 45]);
    assert.equal(entregaPct([]), null);
  });
  it("junta las cuentas con el mismo nombre y separa a quien dejó de pedir", () => {
    const f = (usuario: number, mes: string, pedidas: number, noEfectivas = 0) => ({ usuario, mes, pedidas, noEfectivas });
    const r = resumirDropshippers(
      [f(1, "2026-12", 10, 2), f(2, "2026-12", 5), f(1, "2026-11", 4), f(3, "2026-11", 9), f(1, "2026-10", 1)],
      new Map([[1, "ALVARO  MEDINA"], [2, "Álvaro Medina"], [3, "Otra Persona"]]),
      "2026-12",
    );
    assert.deepEqual(r.activas.map((x) => [x.nombre, x.cuentas, x.pedidas, x.antes, x.noEfectivas]), [["Alvaro Medina", 2, 15, 4, 2]]);
    assert.deepEqual(r.dejaron.map((x) => x.nombre), ["Otra Persona"]);
    assert.deepEqual(r.meses.at(-1), { mes: "2026-12", cuentas: 2, nuevas: 1 });
    assert.equal(r.meses.length, 8);
  });
});

describe("Desempeño › Proveeduría: dólares", () => {
  const tasas = [{ moneda: "CRC", fecha: "2026-10-18", porUsd: 500 }, { moneda: "CRC", fecha: "2026-10-20", porUsd: 520 }, { moneda: "CRC", fecha: "2026-12-01", porUsd: 400 }];
  it("usa el promedio del mes y, antes de la primera tasa, la primera", () => {
    assert.equal(tasaDelMes(tasas, "CRC", "2026-10"), 510);
    assert.equal(tasaDelMes(tasas, "CRC", "2026-07"), 510);
    assert.equal(tasaDelMes(tasas, "CRC", "2026-11"), 510);
    assert.equal(tasaDelMes(tasas, "USD", "2026-07"), 1);
    assert.equal(tasaDelMes(tasas, "MXN", "2026-07"), null);
  });
  it("suma las plataformas del país y no inventa sin tasa", () => {
    assert.deepEqual(gananciaPorMes([{ mes: "2026-12", moneda: "CRC", ganancia: 4000 }, { mes: "2026-12", moneda: "USD", ganancia: 5 }, { mes: "2026-12", moneda: "MXN", ganancia: 9 }], tasas), { "2026-12": 15 });
  });
});

describe("Desempeño › Proveeduría: lo que pide tu decisión", () => {
  const u = (netas: number) => ({ pedidas: netas, canceladas: 0, volvieron: 0, netas });
  const calma = { comparacion: { actual: u(1000), anterior: u(1000), enCurso: false, hasta: 31 }, entregas: null, reponer: [], dropshippers: null };
  it("nada fuera de lo normal: ninguna alerta", () => assert.deepEqual(alertasProveeduria([{ codigo: "PA", ...calma }], "2026-12"), []));
  it("avisa entregas, caída, compras, dependencia y pedidos sin concretar, cinco como mucho y lo peor de cada tipo primero", () => {
    const ds = { activas: [{ nombre: "Ana", cuentas: 5, pedidas: 500, antes: 0, noEfectivas: 300 }], pedidas: 1000, dejaron: [], meses: [] };
    const rep = [1, 2, 3].map((i) => ({ ...prod({ nombre: `R${i}`, netas30: 50, diasInventario: 0 }), camino: 0 }));
    const mal = { comparacion: { actual: u(300), anterior: u(1000), enCurso: false, hasta: 31 }, entregas: { entregadas: 510, volvieron: 490, mayor: { nombre: "Lenta", entregadas: 370, volvieron: 370 } }, reponer: rep, dropshippers: ds };
    const a = alertasProveeduria([{ codigo: "MX", ...mal }, { codigo: "PA", ...mal }], "2026-12");
    assert.deepEqual(a.map((x) => x.tipo), ["entrega", "caida", "reponer", "dependencia", "sin_concretar"]);
    assert.equal(a[0].titulo, "México: la mitad de los pedidos vuelve");
    assert.match(a[0].detalle, /Lenta llevó el 74 % y devolvió el 50 % de los suyos/);
    assert.equal(a.length, 5);
  });
});
