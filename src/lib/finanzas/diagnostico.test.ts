import assert from "node:assert/strict";
import { test } from "node:test";
import { diagnosticar, saltoCosto } from "./diagnostico";
import { armarEerr, type FilaEerr, type Seccion } from "./eerr";

const MESES = ["2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01"];
const f = (periodo: string, tipo: string, seccion: Seccion, monto: number): FilaEerr => ({ periodo, unidad_id: "u", tipo, orden: 1, seccion, signo: seccion === "ingresos" ? 1 : -1, monto });
const mes = (m: string, x: { costo?: number; envio?: number; mkt?: number; adm?: number } = {}) => [
  f(m, "Ingresos", "ingresos", 1000),
  f(m, "Costo de mercancía", "costo_ventas", x.costo ?? 250),
  f(m, "Shipping Deliverys", "costo_ventas", x.envio ?? 100),
  f(m, "Meta", "marketing", x.mkt ?? 200),
  f(m, "Alquiler", "administracion", x.adm ?? 150),
];
const con = (ultimo: Parameters<typeof mes>[1], meses = MESES) => {
  const filas = meses.flatMap((m, i) => mes(m, i === meses.length - 1 ? ultimo : {}));
  return diagnosticar(armarEerr(filas, meses), new Set(meses), meses[meses.length - 1])!;
};

test("todo en lo habitual: nada falla", () => {
  const d = con({});
  assert.equal(d.primero, null);
  assert.equal(d.margenEbitda, 30);
});

test("señala el primero que falla, en orden, con lo que vale", () => {
  const d = con({ envio: 130, mkt: 300 });
  assert.equal(d.primero?.clave, "envio");
  assert.equal(d.primero?.monto, 30);
  assert.equal(d.pasos.find((p) => p.clave === "publicidad")?.estado, "falla");
  assert.equal(d.pasos.find((p) => p.clave === "mercancia")?.actual, 25);
});

test("un salto del costo manda sobre lo demás, también si baja o si falta el costo", () => {
  assert.equal(con({ costo: 500 }).primero?.clave, "confianza");
  assert.equal(con({ costo: 100 }).primero?.clave, "confianza");
  assert.equal(con({ costo: 0, envio: 0 }).primero?.clave, "confianza");
});

test("con menos de 3 meses anteriores no compara contra lo habitual", () => {
  const d = con({ mkt: 900 }, MESES.slice(0, 3));
  assert.equal(d.primero, null);
  assert.equal(d.pasos.find((p) => p.clave === "publicidad")?.estado, "sin_historia");
});

test("saltoCosto", () => {
  assert.equal(saltoCosto({ ingresos: 100, costo: 50 }, { ingresos: 100, costo: 25 }), 25);
  assert.equal(saltoCosto({ ingresos: 100, costo: 50 }, null), null);
  assert.equal(saltoCosto({ ingresos: 100, costo: 50 }, { ingresos: 100, costo: 0 }), null);
});
