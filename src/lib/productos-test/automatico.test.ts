import assert from "node:assert/strict";
import test from "node:test";
import { sinResultados, type Resultados } from "@/lib/meta-ads/metricas";
import {
  alertaCorte,
  campanaDeUrl,
  claveCategoria,
  cupoRestante,
  decisionTest,
  metricasDe,
  prioridadDe,
  probabilidadWinner,
  tasasHistoricas,
  tramoPrecio,
  usoDelMes,
} from "./automatico";

const r = (p: Partial<Resultados>): Resultados => ({ ...sinResultados(), ...p });

test("link de Ads Manager con id de campaña: saca la cuenta y el id", () => {
  const url =
    "https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=2623327561200626&business_id=452931451049973&filter_set=SEARCH_BY_CAMPAIGN_GROUP_NAME-STRING_SET%1ECONTAINS_ALL%1E[%22GOMITAS%20LULLABITES%20%7C%20ALL%20PA%20%7C%20CBO%20TEST%20%7C%20V1%20AL%20V3%20%7C%20JHOKSER%22]&selected_campaign_ids=120251451384030422&selected_ad_ids=120251452129650422";
  assert.deepEqual(campanaDeUrl(url), { act: "act_2623327561200626", campanaId: "120251451384030422", nombre: "GOMITAS LULLABITES | ALL PA | CBO TEST | V1 AL V3 | JHOKSER" });
});

test("link solo con el filtro por nombre (el caso más común en los tests viejos)", () => {
  const url = "https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=2623327561200626&filter_set=SEARCH_BY_CAMPAIGN_GROUP_NAME-STRING_SET%1ECONTAINS_ALL%1E[%22UTENSILIOS%20DE%20COCINA%20TEMPURA%22]";
  assert.deepEqual(campanaDeUrl(url), { act: "act_2623327561200626", campanaId: null, nombre: "UTENSILIOS DE COCINA TEMPURA" });
});

test("link con el filtro de nombre escapado (STRING en vez de STRING_SET)", () => {
  const url =
    "https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=501867712339093&filter_set=SEARCH_BY_CAMPAIGN_GROUP_NAME-STRING%1ECONTAINS_ALL%1E%22[%5C%22SOPORTE%20CARGADOR%20UNIVERSAL%20%7C%20ALL%20PA%20%7C%20CBO%20TEST%5C%22]%22&selected_campaign_ids=120234715625280630";
  assert.deepEqual(campanaDeUrl(url), { act: "act_501867712339093", campanaId: "120234715625280630", nombre: "SOPORTE CARGADOR UNIVERSAL | ALL PA | CBO TEST" });
});

test("solo el id, o un texto que no es link", () => {
  assert.deepEqual(campanaDeUrl("120251451384030422"), { act: null, campanaId: "120251451384030422", nombre: null });
  assert.deepEqual(campanaDeUrl("ver campaña"), { act: null, campanaId: null, nombre: null });
  assert.deepEqual(campanaDeUrl(null), { act: null, campanaId: null, nombre: null });
});

test("las métricas salen como en la hoja «Control de Testing» (fila 7)", () => {
  const m = metricasDe(r({ gasto: 14.46, impresiones: 3443, clics: 170, video3s: 1334, vioLanding: 84, compras: 14 }));
  assert.equal(m.gasto, 14.46);
  assert.equal(m.compras, 14);
  assert.equal(m.cpa, 1.03);
  assert.equal(m.ctr, 4.94);
  assert.equal(m.hookRate, 38.75);
  assert.equal(m.cpm, 4.2);
  assert.equal(m.cvr, 16.67);
});

test("sin compras no hay CPA; los porcentajes nunca pasan de 999,99", () => {
  const m = metricasDe(r({ gasto: 9, impresiones: 1, clics: 50 }));
  assert.equal(m.cpa, null);
  assert.equal(m.ctr, 999.99);
});

test("alerta de corte: CTR bajo a los 6 USD, sin compras a los 8 y CPA alto a los 14", () => {
  assert.equal(alertaCorte({ gasto: 5.9, compras: 0, cpa: null, ctr: 1.2 }), null);
  assert.match(alertaCorte({ gasto: 6.2, compras: 1, cpa: 6.2, ctr: 1.6 })!, /CTR de 1,6 %/);
  assert.equal(alertaCorte({ gasto: 6.2, compras: 0, cpa: null, ctr: 2.5 }), null);
  assert.match(alertaCorte({ gasto: 8.1, compras: 0, cpa: null, ctr: 3 })!, /Sin compras con 8,10 USD/);
  assert.equal(alertaCorte({ gasto: 13, compras: 1, cpa: 13, ctr: 3 }), null);
  assert.match(alertaCorte({ gasto: 14.5, compras: 2, cpa: 7.25, ctr: 3 })!, /CPA de 7,25 USD/);
  assert.equal(alertaCorte({ gasto: 20, compras: 6, cpa: 3.33, ctr: 4 }), null);
});

test("decisión: con 20 USD decide el CPA; pausada decide solo si pierde; activa y a medias, nadie decide", () => {
  assert.equal(decisionTest({ gasto: 21, cpa: 3.5 }, true), "winner");
  assert.equal(decisionTest({ gasto: 21, cpa: 4 }, true), "fallido");
  assert.equal(decisionTest({ gasto: 22, cpa: null }, false), "fallido");
  assert.equal(decisionTest({ gasto: 12, cpa: 3 }, true), null);
  assert.equal(decisionTest({ gasto: 8, cpa: null }, false), "fallido");
  assert.equal(decisionTest({ gasto: 12, cpa: 3 }, false), null);
  assert.equal(decisionTest({ gasto: 3, cpa: null }, false), null);
});

test("prioridad: ALTA con CPA menor a 2, Normal de 2 a 4, nada desde 4", () => {
  assert.equal(prioridadDe(1.99), "alta");
  assert.equal(prioridadDe(2), "normal");
  assert.equal(prioridadDe(3.99), "normal");
  assert.equal(prioridadDe(4), null);
  assert.equal(prioridadDe(null), null);
});

test("cupo del mes: cuenta lo lanzado del mes y avisa si ya no alcanza para otro test", () => {
  const tests = [
    { fechaTest: "2026-12-01", estado: "winner", gasto: 21 },
    { fechaTest: "2026-12-02", estado: "fallido", gasto: 8.5 },
    { fechaTest: "2026-12-03", estado: "testeando", gasto: 4 },
    { fechaTest: "2026-12-03", estado: "pendiente", gasto: null },
    { fechaTest: "2026-11-30", estado: "winner", gasto: 22 },
  ];
  const uso = usoDelMes(tests, "2026-12");
  assert.deepEqual(uso, { tests: 3, gasto: 33.5 });
  assert.deepEqual(cupoRestante(uso, { tests: 10, gasto: 100 }), { tests: 7, gasto: 66.5, agotado: false });
  assert.deepEqual(cupoRestante(uso, { tests: 3, gasto: null }), { tests: 0, gasto: null, agotado: true });
  assert.equal(cupoRestante(uso, { tests: null, gasto: 50 }).agotado, true);
});

test("categorías y precios se comparan sin emojis ni acentos", () => {
  assert.equal(claveCategoria("Cocina 🍳"), "cocina");
  assert.equal(claveCategoria("Salud/Bienestar 💉💊"), "salud/bienestar");
  assert.equal(claveCategoria("Jardinería"), claveCategoria("Jardineria 🌱"));
  assert.equal(tramoPrecio(34.99), "32 a 36,99");
  assert.equal(tramoPrecio(39.99), "37 a 44,99");
  assert.equal(tramoPrecio(null), null);
});

test("probabilidad de winner: sube en la categoría que más gana y baja en la que menos", () => {
  const tests = [
    ...Array.from({ length: 40 }, (_, i) => ({ estado: i < 18 ? "winner" : "fallido", categoria: "Cocina 🍳", oferta: 39.99 })),
    ...Array.from({ length: 40 }, (_, i) => ({ estado: i < 6 ? "enviado_a_compras" : "fallido", categoria: "Cosméticos 💄", oferta: 34.99 })),
    { estado: "descartado", categoria: "Cocina 🍳", oferta: 39.99 },
  ];
  const tasas = tasasHistoricas(tests);
  assert.equal(tasas.total, 80);
  const cocina = probabilidadWinner({ categoria: "Cocina", precioVenta: 39.99 }, tasas)!;
  const cosmeticos = probabilidadWinner({ categoria: "Cosmeticos", precioVenta: 34.99 }, tasas)!;
  assert.ok(cocina.porcentaje > 40, `cocina ${cocina.porcentaje}`);
  assert.ok(cosmeticos.porcentaje < 20, `cosméticos ${cosmeticos.porcentaje}`);
  assert.match(cocina.motivos.join(" · "), /Cocina 🍳: 18 de 40 ganaron \(45 %\)/);
  const nueva = probabilidadWinner({ categoria: "Mascotas", precioVenta: null }, tasas)!;
  assert.equal(nueva.porcentaje, 30);
  assert.match(nueva.motivos.join(" · "), /sin tests de esa categoría/);
});

test("sin historia suficiente no se estima", () => {
  const tasas = tasasHistoricas([{ estado: "winner", categoria: "Cocina", oferta: 30 }]);
  assert.equal(probabilidadWinner({ categoria: "Cocina", precioVenta: 30 }, tasas), null);
});

test("solo se leen los tests de los últimos 3 días: uno viejo en «Testeando» quedó olvidado", async () => {
  const { esTestOlvidado, fechaMinimaLectura } = await import("./automatico");
  assert.equal(fechaMinimaLectura("2026-12-14"), "2026-12-11");
  assert.equal(fechaMinimaLectura("2026-03-02"), "2026-02-27");
  assert.equal(esTestOlvidado("2026-10-12", "2026-12-14"), true);
  assert.equal(esTestOlvidado("2026-12-11", "2026-12-14"), false);
  assert.equal(esTestOlvidado(null, "2026-12-14"), false);
});
