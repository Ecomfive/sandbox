import assert from "node:assert/strict";
import { test } from "node:test";
import { aniosDeRenta, cajaMinimaVigente, calcularCajaMinima, calcularFreno, leerColchon, rentaPorApartar, saldoAFavor, semanasDelFreno } from "./caja-minima";
import { estimarRenta } from "./inventario-contable";
import { armarProyeccion, semanasProyeccion, type Linea } from "./proyeccion-caja";

const HOY = "2026-12-21"; // lunes
const SEMANAS = semanasProyeccion(HOY);
const linea = (concepto: Linea["concepto"], valores: number[]): Linea => ({ concepto, detalle: concepto, valores: Array.from({ length: 13 }, (_, i) => valores[i] ?? 0) });

test("semanasDelFreno: 30 días desde un lunes tocan 5 semanas", () => assert.equal(semanasDelFreno(SEMANAS, HOY), 5));

test("calcularCajaMinima: dos meses de fijos más la semana con más compras, con colchón", () => {
  const nomina = linea("nomina", Array(13).fill(1200)); // 1200 × 52/12 = 5200 al mes
  const c = calcularCajaMinima({ recurrentes: [{ monto: 800 }], lineas: [nomina, linea("compras", [0, 3000, 0, 0, 0, 0, 9000]), linea("mercancia", [500, 500])], semanas: SEMANAS, hoy: HOY, colchon: 0.2 })!;
  assert.equal(c.fijosMes, 6000);
  assert.equal(c.pagoMercancia, 3500); // la de la semana 7 queda fuera de los 30 días
  assert.equal(c.monto, 18600);
  assert.equal(calcularCajaMinima({ recurrentes: [], lineas: [], semanas: SEMANAS, hoy: HOY, colchon: 0.2 }), null);
});

test("cajaMinimaVigente: manda la escrita a mano", () => {
  const calc = { clave: "caja_minima_calculada", valor: { monto: 18600 } };
  assert.equal(cajaMinimaVigente([{ clave: "caja_minima", valor: 5000 }, calc]), 5000);
  assert.equal(cajaMinimaVigente([{ clave: "caja_minima", valor: 0 }, calc]), 18600);
  assert.equal(cajaMinimaVigente([]), 0);
  assert.equal(leerColchon(0), 0);
  assert.equal(leerColchon("x"), 0.2);
});

test("calcularFreno: reparte lo que queda sobre el mínimo y el impuesto en la semana más baja", () => {
  const proyeccion = armarProyeccion([linea("compras", [0, 10000]), linea("ventas", [0, 0, 20000])], SEMANAS, 40000);
  const base = { proyeccion, hoy: HOY, cajaMinima: 18000, impuesto: 4000 };
  const f = calcularFreno({ ...base, saldoSocios: 50000 });
  assert.deepEqual([f.cajaMasBaja, f.semanaMasBaja, f.repartible, f.limite, f.mercancia], [30000, 1, 8000, "caja", 10000]);
  const s = calcularFreno({ ...base, saldoSocios: 3000 });
  assert.deepEqual([s.repartible, s.limite], [3000, "saldo"]);
  const no = calcularFreno({ ...base, cajaMinima: 30000, saldoSocios: 50000 });
  assert.deepEqual([no.repartible, no.falta], [0, 4000]);
  assert.equal(calcularFreno({ ...base, saldoSocios: -10 }).repartible, 0);
});

test("calcularFreno: si la caja solo sube, la más baja es la de hoy", () => {
  const f = calcularFreno({ proyeccion: armarProyeccion([linea("ventas", [100])], SEMANAS, 1000), hoy: HOY, cajaMinima: 0, impuesto: 0, saldoSocios: 9999 });
  assert.deepEqual([f.cajaMasBaja, f.semanaMasBaja, f.repartible], [1000, null, 1000]);
});

test("renta por apartar: la parte ya generada menos lo registrado; hasta marzo cuenta el año anterior", () => {
  const r = estimarRenta({ meses: 6, ingresos: 300000, utilidadAntesImpuesto: 50000, registrado: 2000 });
  assert.equal(rentaPorApartar(r, 6, 2000), 10500); // 25 % de 50 000 − 2 000
  assert.equal(rentaPorApartar(null, 6, 0), 0);
  assert.deepEqual(aniosDeRenta("2027-01-10"), [{ anio: 2026, meses: 12 }]);
  assert.deepEqual(aniosDeRenta("2027-03-10"), [{ anio: 2026, meses: 12 }, { anio: 2027, meses: 2 }]);
  assert.deepEqual(aniosDeRenta("2026-12-25"), [{ anio: 2026, meses: 11 }]);
});

test("saldoAFavor: un socio que retiró de más no achica lo de los demás", () => {
  assert.equal(saldoAFavor([{ saldo: { m: 500 } }, { saldo: { m: -200 } }], "m"), 500);
  assert.equal(saldoAFavor([], undefined), 0);
});
