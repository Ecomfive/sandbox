import assert from "node:assert/strict";
import { test } from "node:test";
import { USO_ESTRICTO_SEG, desfaseConServidor, esperaAlProximoLatido, punteroSeMovio, segundosSinUso, usoDentroDelMinuto } from "./latido";

const t = (min: number, seg: number, ms = 0) => Date.UTC(2026, 11, 21, 10, min, seg, ms);

test("el próximo aviso cae siempre en el segundo 30 del reloj del servidor", () => {
  for (const [min, seg] of [[0, 0], [0, 5], [0, 10], [0, 29], [0, 31], [0, 45], [0, 59]]) {
    const espera = esperaAlProximoLatido(t(min, seg));
    const llega = new Date(t(min, seg) + espera);
    assert.equal(llega.getUTCSeconds(), 30, `desde :${seg}`);
    assert.ok(espera >= 20_000 && espera <= 80_000, `espera ${espera} desde :${seg}`);
  }
});

test("si falta menos de 20 s para el :30, espera al del minuto siguiente", () => {
  assert.equal(esperaAlProximoLatido(t(3, 15)), 75_000);
  assert.equal(esperaAlProximoLatido(t(3, 10)), 20_000);
  assert.equal(esperaAlProximoLatido(t(3, 40)), 50_000);
});

test("un aviso por minuto exacto, aunque el servidor o la red se retrasen hasta 29 s", () => {
  // Avisos que parten del :30 con un retraso cualquiera: cada uno cae en un minuto distinto y sin saltos.
  let ahora = t(0, 30);
  const minutos: number[] = [];
  for (let i = 0; i < 100; i++) {
    const retraso = (i * 7919) % 29_000; // determinista, 0 a 29 s
    minutos.push(Math.floor((ahora + retraso) / 60_000));
    ahora = ahora + esperaAlProximoLatido(ahora);
  }
  for (let i = 1; i < minutos.length; i++) assert.equal(minutos[i] - minutos[i - 1], 1, `salto en ${i}`);
});

test("desfaseConServidor: la mitad del viaje", () => {
  assert.equal(desfaseConServidor(10_000, 4_000, 6_000), 5_000);
  assert.equal(desfaseConServidor(1_000, 5_000, 5_400), -4_200);
});

test("segundosSinUso: enteros, nunca negativos, con tope", () => {
  assert.equal(segundosSinUso(1_000, 1_000), 0);
  assert.equal(segundosSinUso(1_000, 61_999), 60);
  assert.equal(segundosSinUso(5_000, 1_000), 0);
  assert.equal(segundosSinUso(0, 10 ** 12), 32_767);
});

test("usoDentroDelMinuto: hasta 75 s cuenta; más, no; sin dato, no se sabe", () => {
  assert.equal(usoDentroDelMinuto(0), true);
  assert.equal(usoDentroDelMinuto(USO_ESTRICTO_SEG), true);
  assert.equal(usoDentroDelMinuto(USO_ESTRICTO_SEG + 1), false);
  assert.equal(usoDentroDelMinuto(299), false);
  assert.equal(usoDentroDelMinuto(null), null);
  assert.equal(usoDentroDelMinuto(undefined), null);
});

test("punteroSeMovio: solo si cambió de lugar", () => {
  assert.equal(punteroSeMovio(null, { x: 5, y: 5 }), true);
  assert.equal(punteroSeMovio({ x: 5, y: 5 }, { x: 5, y: 5 }), false);
  assert.equal(punteroSeMovio({ x: 5, y: 5 }, { x: 6, y: 5 }), true);
  assert.equal(punteroSeMovio({ x: 5, y: 5 }, { x: 5, y: 9 }), true);
});
