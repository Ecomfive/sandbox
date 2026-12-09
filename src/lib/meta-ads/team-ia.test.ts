import assert from "node:assert/strict";
import test from "node:test";
import { campanasDeTeamIA, creadorDeTeamIA, esTeamIA, pesoEnCampana, porCreador, resumirTeamIA } from "./team-ia";
import { sinResultados, type Resultados } from "./metricas";
import type { VideoVista } from "./vistas";

const r = (o: Partial<Resultados>): Resultados => ({ ...sinResultados(), ...o });
const anuncio = (id: string, campanaId: string, o: { teamIA?: boolean; creador?: string | null; gasto?: number; compras?: number; campana?: Resultados } = {}) => ({
  id, nombre: id, activo: true, campanaId, campanaNombre: `CAMP ${campanaId}`, etapa: null, r: r({ gasto: o.gasto ?? 0, compras: o.compras ?? 0 }), teamIA: o.teamIA, creador: o.creador ?? null, campanaR: o.campana,
});
const video = (id: string, detalle: ReturnType<typeof anuncio>[], o: Partial<VideoVista> = {}): VideoVista => ({
  id, nombre: id, miniatura: null, producto: "Magnesio", angulo: null, campanas: 1, anuncios: detalle.length, numero: null, analisis: null, anunciosDetalle: detalle,
  r: r({ gasto: detalle.reduce((s, a) => s + a.r.gasto, 0), compras: detalle.reduce((s, a) => s + a.r.compras, 0) }), tope: 10, teamIA: detalle.some((a) => a.teamIA), ...o,
});

test("Team IA: se reconoce en el nombre de la campaña o del anuncio, escrito de varias formas", () => {
  assert.equal(esTeamIA("MAGNESIO 8EN1 | CBO TEST | TEAM IA | NV1 AL NV4 | ARIANNY"), true);
  assert.equal(esTeamIA("Anuncio", "algo team-ia v2"), true);
  assert.equal(esTeamIA("TEAMIA V1"), true);
  assert.equal(esTeamIA("team_ia"), true);
  assert.equal(esTeamIA("TEAM IAN"), false, "otra palabra no es Team IA");
  assert.equal(esTeamIA("STEAM IA"), false);
  assert.equal(esTeamIA("NMN CATAKOR | CBO TEST | ARIANNY", null, undefined), false);
});

test("el creador sale del nombre solo si dice una persona (nunca se adivina)", () => {
  assert.equal(creadorDeTeamIA("V1 TEAM IA LUIS"), "Luis");
  assert.equal(creadorDeTeamIA("v2 | team ia | Jesús"), "Jesús");
  assert.equal(creadorDeTeamIA("v2 JESUS team ia"), "Jesús");
  assert.equal(creadorDeTeamIA("TEAM IA"), null);
  assert.equal(creadorDeTeamIA("TEAM IA LUIS y JESUS"), null, "dos personas: no se sabe de quién es");
  assert.equal(creadorDeTeamIA("TEAM IA LUISA"), null, "otra palabra");
});

test("el peso de un anuncio dice cuánto de la campaña es y cómo quedaría sin él", () => {
  const p = pesoEnCampana(r({ gasto: 30, compras: 2 }), r({ gasto: 100, compras: 10 }));
  assert.equal(p.gastoPct, 30);
  assert.equal(p.comprasPct, 20);
  assert.equal(p.cpaCampana, 10);
  assert.equal(p.cpaSinEl, 70 / 8);
  const solo = pesoEnCampana(r({ gasto: 100, compras: 10 }), r({ gasto: 100, compras: 10 }));
  assert.equal(solo.gastoPct, 100);
  assert.equal(solo.cpaSinEl, null, "sin él no queda nada");
  const sinCompras = pesoEnCampana(r({ gasto: 10 }), r({ gasto: 40 }));
  assert.equal(sinCompras.comprasPct, null);
  assert.equal(pesoEnCampana(r({ gasto: 0 }), r({})).gastoPct, null);
});

test("Team IA frente al resto: suma lo suyo y lo demás por separado", () => {
  const camp = r({ gasto: 200, compras: 10 });
  const videos = [
    video("t1", [anuncio("a1", "c1", { teamIA: true, gasto: 60, compras: 4, campana: camp })]),
    video("t2", [anuncio("a2", "c1", { teamIA: true, gasto: 40, compras: 1, campana: camp })]),
    video("o1", [anuncio("a3", "c2", { gasto: 100, compras: 5 })]),
  ];
  const x = resumirTeamIA(videos);
  assert.equal(x.videos, 2);
  assert.equal(x.r.gasto, 100);
  assert.equal(x.r.compras, 5);
  assert.equal(x.videosResto, 1);
  assert.equal(x.rResto.gasto, 100);
  assert.equal(x.parteDelGastoPct, 50);
  assert.equal(resumirTeamIA([]).parteDelGastoPct, null);
});

test("las campañas de Team IA juntan sus videos y dicen cuánto pesan en la campaña", () => {
  const c1 = r({ gasto: 200, compras: 10 });
  const videos = [
    video("t1", [anuncio("a1", "c1", { teamIA: true, gasto: 60, compras: 4, campana: c1 })]),
    video("t2", [anuncio("a2", "c1", { teamIA: true, gasto: 40, compras: 1, campana: c1 })]),
    video("t3", [anuncio("a3", "c2", { teamIA: true, gasto: 10, compras: 0, campana: r({ gasto: 10 }) })]),
    video("o1", [anuncio("a4", "c3", { gasto: 100, compras: 5, campana: r({ gasto: 100, compras: 5 }) })]),
  ];
  const lista = campanasDeTeamIA(videos);
  assert.deepEqual(lista.map((c) => [c.id, c.videos]), [["c1", 2], ["c2", 1]]);
  assert.equal(lista[0].r.gasto, 100);
  assert.equal(lista[0].peso?.gastoPct, 50);
  assert.equal(lista[0].peso?.comprasPct, 50);
  assert.equal(lista[1].peso?.gastoPct, 100);
});

test("por creador: solo aparece cuando algún nombre lo dice, y los demás quedan «Sin asignar»", () => {
  const sin = [video("t1", [anuncio("a1", "c1", { teamIA: true, gasto: 10 })])];
  assert.deepEqual(porCreador(sin), []);
  const con = [
    video("t1", [anuncio("a1", "c1", { teamIA: true, gasto: 10, compras: 1 })], { creadorIA: "Luis" }),
    video("t2", [anuncio("a2", "c1", { teamIA: true, gasto: 20, compras: 1 })], { creadorIA: "Jesús" }),
    video("t3", [anuncio("a3", "c1", { teamIA: true, gasto: 5 })]),
    video("o1", [anuncio("a4", "c2", { gasto: 99 })]),
  ];
  const g = porCreador(con);
  assert.deepEqual(g.map((x) => x.creador), ["Luis", "Jesús", "Sin asignar"]);
  assert.equal(g[0].r.gasto, 10);
  assert.equal(g[2].videos.length, 1);
});
