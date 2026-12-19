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

import { diasDeRotacion, estimarVentaSostenida, ritmoRealDeLotes, rotacionDeLotes, topePorRotacion, ventaDePlanificacion } from "./motor";

test("venta sostenida: el promedio de los días a la venta, sin las rachas de agotado", () => {
  // 100 días vendiendo 10, 20 días agotado (0), 60 días vendiendo 10: la racha no baja el promedio.
  const v = [...Array(100).fill(10), ...Array(20).fill(0), ...Array(60).fill(10)];
  const s = estimarVentaSostenida(v)!;
  assert.equal(s.porDia, 10);
  assert.equal(s.diasActivos, 130);
});

test("venta sostenida: sin historia suficiente no hay nada que decir", () => {
  assert.equal(estimarVentaSostenida(Array(30).fill(5)), null);
  assert.equal(estimarVentaSostenida(Array(90).fill(0)), null);
});

test("un pico se recorta a 1,5 veces la venta sostenida; sin pico queda igual", () => {
  const s = estimarVentaSostenida(Array(180).fill(20))!;
  assert.deepEqual(ventaDePlanificacion(77, s), { porDia: 30, pico: true });
  assert.deepEqual(ventaDePlanificacion(28, s), { porDia: 28, pico: false });
  assert.deepEqual(ventaDePlanificacion(77, null), { porDia: 77, pico: false });
});

test("rotación de lotes: cuántos días tardó en venderse lo que trajo", () => {
  const ventas = new Map<string, number>();
  for (let i = 0; i < 100; i++) ventas.set(new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10), 10);
  // Un lote de 500 que llegó el 1 sep: se vende a 10 por día → 50 días. Uno de 5.000 todavía no se vende.
  const r = rotacionDeLotes(
    [{ numero: "OC-1", unidades: 500, llegada: "2026-09-01" }, { numero: "OC-2", unidades: 5000, llegada: "2026-09-01" }],
    ventas,
    "2026-12-09",
    { ritmo: 10 },
  );
  const uno = r.find((x) => x.numero === "OC-1")!;
  assert.equal(uno.diasEnVender, 50);
  const dos = r.find((x) => x.numero === "OC-2")!;
  assert.equal(dos.diasEnVender, null);
  assert.equal(dos.vendidas, 500, "en orden de llegada, lo primero que se vende es el lote 1");
  assert.equal(dos.diasProyectados, 550);
});

test("el sobrante del lote anterior atrasa al siguiente (primero en entrar, primero en salir)", () => {
  // Vende 10 por día desde el 1 de septiembre. Llegó un lote de 1.000 el 1 sep (100 días) y otro de 1.000 el 1 oct.
  // El segundo no empieza a venderse hasta que se acaba el primero: 2.000 u. a 10 por día = 200 días desde el 1 sep → 170 días desde el 1 oct.
  const ventas = new Map<string, number>();
  for (let i = 0; i < 250; i++) ventas.set(new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10), 10);
  const r = rotacionDeLotes(
    [{ numero: "A", unidades: 1000, llegada: "2026-09-01" }, { numero: "B", unidades: 1000, llegada: "2026-10-01" }],
    ventas,
    "2027-05-08",
  );
  assert.equal(r.find((x) => x.numero === "A")!.diasEnVender, 100);
  assert.equal(r.find((x) => x.numero === "B")!.diasEnVender, 170);
});

test("el sobrante inicial se deduce del stock de hoy", () => {
  // Quedaban 400 u. antes de llegar un lote de 600; se venden 10 por día y hoy hay 0 → todo se vendió: 1.000 en 100 días.
  const ventas = new Map<string, number>();
  for (let i = 0; i < 100; i++) ventas.set(new Date(Date.UTC(2026, 8, 1 + i)).toISOString().slice(0, 10), 10);
  const r = rotacionDeLotes([{ numero: "A", unidades: 600, llegada: "2026-09-01" }], ventas, "2026-12-09", { stock: 0 });
  // sobrante = 0 − 600 + 1000 = 400; el lote termina cuando lo vendido llega a 1.000 → día 100.
  assert.equal(r[0].diasEnVender, 100);
});

test("el tope por rotación: los días de inventario que se aceptan, al ritmo real de los lotes", () => {
  const lote = (u: number, d: number) => ({ numero: "x", unidades: u, llegada: "2026-01-01", vendidas: u, diasEnVender: d, diasDesdeLlegada: d, diasProyectados: null });
  assert.equal(diasDeRotacion([lote(2000, 160)]), null, "con un solo lote no hay base");
  assert.equal(diasDeRotacion([lote(2000, 160), lote(1000, 200), lote(2000, 120)]), 160);
  // 2.000 en 160 d = 12,5/día; 1.000 en 200 d = 5/día; 2.000 en 120 d = 16,7/día → la mediana es 12,5/día.
  const ritmo = ritmoRealDeLotes([lote(2000, 160), lote(1000, 200), lote(2000, 120)]);
  assert.equal(ritmo, 12.5);
  assert.equal(topePorRotacion(27, ritmo, 120, 30), 1500, "12,5 por día × 120 días");
  assert.equal(topePorRotacion(27, 1, 120, 30), 810, "nunca menos de un mes de venta al ritmo de planificación");
  assert.equal(topePorRotacion(27, null, 120, 30), null);
});
