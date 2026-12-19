import assert from "node:assert/strict";
import test from "node:test";
import { cambioDeAviso, estimarDemanda, estimarPlazo, evaluarCobertura, mediana, plazoPlausible } from "./motor";

/** 30 días: `antes` por día los primeros 23 y `ultimos` por día la última semana. */
const serie = (antes: number, ultimos: number) => [...Array(23).fill(antes), ...Array(7).fill(ultimos)] as number[];

test("la demanda pesa más lo reciente que el promedio de 30 días", () => {
  const d = estimarDemanda(serie(2, 6), 100);
  // Promedio ciego de 30 días = (23·2 + 7·6) / 30 ≈ 2,93; el estimado debe ir claramente por encima.
  assert.ok(d.porDia > 4, `esperaba más de 4, salió ${d.porDia}`);
  assert.equal(d.tendencia, "sube");
  assert.equal(d.confianza, "alta");
  assert.equal(d.agotado, false);
});

test("un producto que se frena se marca a la baja", () => {
  const d = estimarDemanda(serie(6, 1), 100);
  assert.equal(d.tendencia, "baja");
  assert.ok(d.porDia < 3.5);
});

test("con muy pocas ventas usa el promedio de 30 días y confianza baja", () => {
  const v = Array(30).fill(0);
  v[29] = 3;
  const d = estimarDemanda(v, 50);
  assert.equal(d.confianza, "baja");
  assert.ok(Math.abs(d.porDia - 0.1) < 1e-9);
  assert.equal(d.tendencia, "estable");
});

test("agotado: no confunde los ceros de ahora con falta de demanda", () => {
  // Vendía 5 por día y hace 6 días se agotó: los últimos 6 días son 0.
  const v = [...Array(24).fill(5), ...Array(6).fill(0)];
  const d = estimarDemanda(v, 0);
  assert.equal(d.agotado, true);
  assert.equal(d.diasSinVender, 6);
  assert.equal(d.porDia, 5);
});

test("sin stock pero vendiendo hoy no cuenta como agotado por quiebre", () => {
  const d = estimarDemanda(serie(3, 3), 0);
  assert.equal(d.agotado, false);
});

test("las devoluciones no dejan la demanda en negativo", () => {
  const d = estimarDemanda(Array(30).fill(-1), 10);
  assert.equal(d.porDia, 0);
});

const base = { porDia: 10, plazoDias: 40, margenDias: 7, coberturaDias: 30 };

test("urgente: se agota antes de que llegue una compra nueva", () => {
  const c = evaluarCobertura({ ...base, stock: 200, enCamino: [] });
  // 200 / 10 = 20 días contra 40 de plazo.
  assert.equal(c.nivel, "urgente");
  assert.equal(Math.round(c.diasStock!), 20);
  // 10 × (40 + 7 + 30) − 200 = 570
  assert.equal(c.sugerido, 570);
});

test("pedir: alcanza hasta que llegue lo nuevo, pero sin margen", () => {
  const c = evaluarCobertura({ ...base, stock: 430, enCamino: [] });
  assert.equal(c.nivel, "pedir");
});

test("vigilar: alcanza, a menos de 15 días de tener que pedir", () => {
  const c = evaluarCobertura({ ...base, stock: 560, enCamino: [] });
  assert.equal(c.nivel, "vigilar");
  assert.equal(c.sugerido, 210);
});

test("ok: alcanza con holgura y no sugiere nada", () => {
  const c = evaluarCobertura({ ...base, stock: 1000, enCamino: [] });
  assert.equal(c.nivel, "ok");
  assert.equal(c.sugerido, 0);
});

test("lo que ya viene se descuenta de lo sugerido y de la urgencia", () => {
  const sin = evaluarCobertura({ ...base, stock: 100, enCamino: [] });
  const con = evaluarCobertura({ ...base, stock: 100, enCamino: [{ unidades: 500, etaDias: null }] });
  assert.equal(sin.nivel, "urgente");
  assert.equal(con.nivel, "vigilar");
  assert.equal(sin.sugerido - con.sugerido, 500);
});

test("el hueco: se agota antes de que llegue lo que viene", () => {
  // Stock para 10 días y lo que viene llega en 25: 15 días sin stock; y con eso alcanza para el plazo.
  const c = evaluarCobertura({ ...base, stock: 100, enCamino: [{ unidades: 1000, etaDias: 25 }] });
  assert.equal(c.huecoDias, 15);
  assert.equal(c.nivel, "pedir");
});

test("sin ventas no hay nada que cubrir", () => {
  const c = evaluarCobertura({ ...base, porDia: 0, stock: 0, enCamino: [] });
  assert.equal(c.nivel, "ok");
});

test("el plazo sale de las compras del producto, luego del país, luego del valor por defecto", () => {
  assert.deepEqual(estimarPlazo([30, 50, 40], [10, 10, 10], 45), { dias: 40, origen: "producto", muestras: 3 });
  assert.deepEqual(estimarPlazo([30], [50, 60, 70], 45), { dias: 60, origen: "pais", muestras: 3 });
  assert.deepEqual(estimarPlazo([], [50], 45), { dias: 45, origen: "defecto", muestras: 0 });
});

test("mediana y plazos plausibles", () => {
  assert.equal(mediana([]), null);
  assert.equal(mediana([4, 1, 3]), 3);
  assert.equal(mediana([1, 2, 3, 4]), 2.5);
  assert.equal(plazoPlausible(2), false);
  assert.equal(plazoPlausible(45), true);
  assert.equal(plazoPlausible(900), false);
});

test("un aviso solo se repite si es nuevo o empeoró", () => {
  assert.equal(cambioDeAviso(null, "pedir"), "nuevo");
  assert.equal(cambioDeAviso("vigilar", "pedir"), "subio");
  assert.equal(cambioDeAviso("pedir", "pedir"), "sigue");
  assert.equal(cambioDeAviso("urgente", "pedir"), "bajo");
});
