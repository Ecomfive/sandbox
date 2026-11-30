import assert from "node:assert/strict";
import test from "node:test";
import { esErrorPasajeroDeMeta } from "./api";
import { agrupar, copyLimpio, landingLimpia } from "./agrupar";
import { clicAVisita, conSignoCompacto, conversion, cpa, hookRate, holdRate, llegaAlLlamado, resultado, retencion, sinResultados, type Resultados } from "./metricas";
import { claveDeProducto, embellecer, etiquetasDeNombre, numeroDeVideo } from "./nombre";
import { accion, actividadDe, anuncioDe, campanaDe, estructuraDe, mensajeDeErrorMeta, normalizarActId, presupuestoDe, pujaDe, resultadoDiaDe } from "./normalizar";
import { faltanEtiquetas, pendientes, sugerir, vigenteHastaDe } from "./sugerencias";
import type { CampanaVista, VideoVista } from "./vistas";

const r = (o: Partial<Resultados>): Resultados => ({ ...sinResultados(), ...o });

test("el nombre de la campaña dice producto, ángulo, estructura, puja y etapa (forma general)", () => {
  assert.deepEqual(etiquetasDeNombre("PA | Corrector | DOLOR-espalda | CBO | SINTOPE | T"), { pais: "PA", mercado: "PA", videos: null, persona: null, producto: "Corrector", angulo: "Dolor espalda", estructura: "CBO", puja: "sin_tope", etapa: "testing" });
  assert.deepEqual(etiquetasDeNombre("PA | Nida | OFERTA-2x1 | ABO | Bid cap | E"), { pais: "PA", mercado: "PA", videos: null, persona: null, producto: "Nida", angulo: "Oferta 2x1", estructura: "ABO", puja: "bid_cap", etapa: "escala" });
  const libre = etiquetasDeNombre("Corrector | Antes y después | retargeting | cost-cap");
  assert.equal(libre.pais, null);
  assert.equal(libre.producto, "Corrector");
  assert.equal(libre.angulo, "Antes y después");
  assert.deepEqual([libre.etapa, libre.puja], ["retargeting", "cost_cap"]);
  assert.deepEqual(etiquetasDeNombre("Campaña nueva sin barras"), { pais: null, mercado: null, videos: null, persona: null, producto: null, angulo: null, estructura: null, puja: null, etapa: null });
});

test("el nombre como lo escriben ustedes: producto | audiencia y país | estructura y etapa | videos | persona", () => {
  assert.deepEqual(etiquetasDeNombre("ACEITE COLAGENO | ALL PA | CBO TEST | RT V1 AL V5 | ARIANNY"), { pais: "PA", mercado: "ALL PA", videos: "RT V1 AL V5", persona: "Arianny", producto: "ACEITE COLAGENO", angulo: null, estructura: "CBO", puja: null, etapa: "testing" });
  assert.deepEqual(etiquetasDeNombre("SHAMPOO ANTICASPA HOEGOA | ALL PA | CBO TEST | V6 AL V10 | ARIANNY"), { pais: "PA", mercado: "ALL PA", videos: "V6 AL V10", persona: "Arianny", producto: "SHAMPOO ANTICASPA HOEGOA", angulo: null, estructura: "CBO", puja: null, etapa: "testing" });
  // «RT» es retest (un segundo intento de test): la campaña sigue siendo testing, con o sin RT en los videos.
  assert.equal(etiquetasDeNombre("COMPLEJO B | ALL PA | CBO TEST | RT V1 AL V5 | ARIANNY").etapa, "testing");
  assert.equal(etiquetasDeNombre("COMPLEJO B | ALL PA | CBO RT | V1 | ARIANNY").etapa, "testing");
  assert.equal(etiquetasDeNombre("COMPLEJO B | ALL PA | CBO RETARGETING | V1 | ARIANNY").etapa, "retargeting");
  // Sin persona ni videos también se lee.
  const corto = etiquetasDeNombre("NIDA | ALL PA | CBO ESCALA");
  assert.deepEqual([corto.producto, corto.persona, corto.videos, corto.estructura, corto.etapa], ["NIDA", null, null, "CBO", "escala"]);
});

test("el texto y la llave de un producto", () => {
  assert.equal(embellecer("DOLOR_de-espalda"), "Dolor de espalda");
  assert.equal(claveDeProducto(" Orégano "), claveDeProducto("OREGANO"));
});

test("estructura y puja salen de la API, no del nombre", () => {
  assert.equal(estructuraDe({ daily_budget: "2000" }), "CBO");
  assert.equal(estructuraDe({ lifetime_budget: "50000" }), "CBO");
  assert.equal(estructuraDe({}), "ABO");
  assert.equal(pujaDe("LOWEST_COST_WITH_BID_CAP"), "bid_cap");
  assert.equal(pujaDe("COST_CAP"), "cost_cap");
  assert.equal(pujaDe("LOWEST_COST_WITHOUT_CAP"), "sin_tope");
  assert.equal(pujaDe("OTRA"), null);
  assert.equal(presupuestoDe("2000"), 20);
  assert.equal(presupuestoDe(undefined), null);
  assert.equal(normalizarActId("act_1234567"), "act_1234567");
  assert.equal(normalizarActId(" 1234567 "), "act_1234567");
  assert.equal(normalizarActId("abc"), null);
});

test("una campaña, un anuncio con su video y una fila de resultados se leen de lo que manda Meta", () => {
  const c = campanaDe({ id: "1", name: "PA | X | Y | CBO | T", objective: "OUTCOME_SALES", effective_status: "ACTIVE", daily_budget: "3000", bid_strategy: "COST_CAP", created_time: "2026-11-10T12:00:00-0500" });
  assert.deepEqual([c?.estructura, c?.puja, c?.presupuestoDiario, c?.estado], ["CBO", "cost_cap", 30, "ACTIVE"]);
  assert.equal(campanaDe({ id: "1" }), null);
  const a = anuncioDe({ id: "9", campaign_id: "1", adset_id: "5", name: "Anuncio", effective_status: "PAUSED", creative: { thumbnail_url: "https://x/y.jpg", object_story_spec: { video_data: { video_id: "77", message: "El texto del anuncio", title: "Titular", call_to_action: { value: { link: "https://tienda.com/corrector?utm_source=fb" } } } } } });
  assert.deepEqual([a?.videoId, a?.copy, a?.titulo, a?.landing, a?.miniatura], ["77", "El texto del anuncio", "Titular", "https://tienda.com/corrector?utm_source=fb", "https://x/y.jpg"]);
  const f = resultadoDiaDe({
    ad_id: "9",
    date_start: "2026-11-17",
    spend: "12.50",
    impressions: "3000",
    inline_link_clicks: "90",
    actions: [{ action_type: "video_view", value: "1200" }, { action_type: "landing_page_view", value: "70" }, { action_type: "omni_purchase", value: "4" }, { action_type: "purchase", value: "4" }, { action_type: "omni_add_to_cart", value: "11" }],
    action_values: [{ action_type: "omni_purchase", value: "116" }],
    video_thruplay_watched_actions: [{ action_type: "video_view", value: "400" }],
  });
  assert.deepEqual([f?.gasto, f?.impresiones, f?.clics, f?.video3s, f?.video15s, f?.vioLanding, f?.carrito, f?.compras, f?.valor], [12.5, 3000, 90, 1200, 400, 70, 11, 4, 116], "una compra no se cuenta dos veces");
  assert.equal(resultadoDiaDe({ ad_id: "9", date_start: "ayer" }), null);
  // El reporte trae el nombre de su anuncio, conjunto y campaña: con eso se guarda un anuncio que Meta no deja leer.
  const n = resultadoDiaDe({ ad_id: "9", ad_name: "V1 | Antes y después", adset_id: "5", adset_name: "Conjunto 1", campaign_id: "1", campaign_name: "FAJA | ALL PA", date_start: "2026-11-17", spend: "1" });
  assert.deepEqual([n?.anuncioNombre, n?.conjuntoMetaId, n?.conjuntoNombre, n?.campanaMetaId, n?.campanaNombre], ["V1 | Antes y después", "5", "Conjunto 1", "1", "FAJA | ALL PA"]);
  assert.deepEqual([resultadoDiaDe({ ad_id: "9", date_start: "2026-11-17" })?.anuncioNombre, resultadoDiaDe({ ad_id: "9", date_start: "2026-11-17" })?.campanaNombre], [null, null]);
  assert.equal(accion([{ action_type: "purchase", value: "2" }], ["omni_purchase", "purchase"]), 2);
  assert.equal(accion(undefined, ["purchase"]), 0);
});

test("el registro de actividad: quién y qué, sin repetirse", () => {
  const a = actividadDe({ event_time: "2026-11-17T14:14:00+0000", event_type: "create_campaign_group", actor_id: "55", actor_name: "Jesús", object_id: "1", object_name: "PA | X", object_type: "CAMPAIGN" });
  assert.deepEqual([a?.actorNombre, a?.tipo, a?.objetoMetaId], ["Jesús", "create_campaign_group", "1"]);
  assert.equal(actividadDe({ event_type: "x" }), null);
});

test("los errores de Meta se dicen en español", () => {
  assert.match(mensajeDeErrorMeta(400, { error: { code: 190 } }), /venció/);
  assert.match(mensajeDeErrorMeta(403, { error: { code: 200 } }), /permiso/);
  assert.match(mensajeDeErrorMeta(400, { error: { code: 17 } }), /esperar/);
  assert.match(mensajeDeErrorMeta(500, { error: { message: "algo raro" } }), /algo raro/);
});

test("las métricas", () => {
  const x = r({ gasto: 100, impresiones: 10000, clics: 300, video3s: 4000, video15s: 1000, vioLanding: 250, compras: 40 });
  assert.equal(cpa(x), 2.5);
  assert.equal(hookRate(x), 40);
  assert.equal(holdRate(x), 25);
  assert.equal(conversion(x), 16);
  assert.equal(cpa(r({ gasto: 50 })), null);
  assert.equal(resultado(x, 3), 20);
});

test("agrupar: con muestra suficiente primero por menor CPA; la poca data, al final", () => {
  const g = agrupar([
    { clave: "Dolor", r: r({ gasto: 200, compras: 80 }), tope: 3, campana: "a" },
    { clave: "Dolor", r: r({ gasto: 100, compras: 30 }), tope: 3, campana: "b" },
    { clave: "Humor", r: r({ gasto: 120, compras: 20 }), tope: 3, campana: "c" },
    { clave: "Nuevo", r: r({ gasto: 20, compras: 10 }), tope: 3, campana: "d" },
    { clave: null, r: r({ gasto: 999, compras: 1 }), tope: 3 },
  ]);
  assert.deepEqual(g.map((x) => x.nombre), ["Dolor", "Humor", "Nuevo"]);
  assert.equal(g[0].campanas, 2);
  assert.equal(g[0].resultado, 110 * 3 - 300);
  assert.equal(g[2].confiable, false);
});

test("landings y copys se juntan sin rastreo ni espacios", () => {
  assert.equal(landingLimpia("https://www.tienda.com/corrector/?utm_source=fb&fbclid=1"), "tienda.com/corrector");
  assert.equal(landingLimpia("no es un enlace"), null);
  assert.equal(copyLimpio("  Hola   mundo,  esto es un copy  "), "Hola mundo, esto es un copy");
  assert.equal(copyLimpio("corto"), null);
});

const campana = (o: Partial<CampanaVista>): CampanaVista => ({
  id: "c1", cuentaId: "a", cuentaNombre: "Oferfy", metaId: "1", nombre: "PA | X", estado: "ACTIVE", activa: true, etapa: "testing", etapaMotivo: null, frecuencia: null, estructura: "CBO", puja: "sin_tope", producto: "Corrector", angulo: "Dolor", angulos: [], videosTotal: 0, videosConAngulo: 0,
  presupuestoDiario: 20, creadaEn: "2026-11-01T00:00:00Z", persona: null, personaMeta: null, mercado: null, anguloOrigen: null, videos: null, r: sinResultados(), tope: 3, topeDefinido: true, manual: [], ...o,
});

test("sugerencias de campañas: gasta sin comprar, CPA alto, lista para escalar", () => {
  const s = sugerir({
    hoy: "2026-11-18",
    serie: new Map(),
    videos: [],
    campanas: [
      campana({ id: "a", r: r({ gasto: 41, compras: 0 }) }),
      campana({ id: "b", r: r({ gasto: 94, compras: 22 }) }),
      campana({ id: "c", r: r({ gasto: 100, compras: 40 }) }),
      campana({ id: "d", r: r({ gasto: 3, compras: 0 }) }),
      campana({ id: "e", activa: false, r: r({ gasto: 500, compras: 0 }) }),
    ],
  });
  assert.deepEqual(s.map((x) => x.clave), ["sin_compras:a", "cpa_alto:b", "escalar:c"]);
  assert.deepEqual(s.map((x) => x.prioridad), ["apagar", "actuar", "oportunidad"]);
  assert.equal(s[0].severidad, "alta");
  assert.equal(s[2].positiva, true);
});

test("sugerencias: el CPA de una campaña en escala está subiendo", () => {
  const dia = (fecha: string, gasto: number, compras: number) => ({ fecha, r: r({ gasto, compras }) });
  const s = sugerir({
    hoy: "2026-11-18",
    videos: [],
    campanas: [campana({ id: "z", etapa: "escala", r: r({ gasto: 300, compras: 120 }) })],
    serie: new Map([["z", [dia("2026-11-18", 40, 10), dia("2026-11-17", 40, 10), dia("2026-11-16", 40, 10), dia("2026-11-14", 40, 20), dia("2026-11-13", 40, 20), dia("2026-11-12", 40, 20)]]]),
  });
  assert.equal(s[0]?.tipo, "cpa_subiendo");
  assert.match(s[0].detalle, /\$2\.00.*\$4\.00/);
});

test("sugerencias de videos y de landing", () => {
  const video = (o: Partial<VideoVista>): VideoVista => ({ id: "v", nombre: "V-014", miniatura: null, producto: "Corrector", angulo: "Dolor", campanas: 1, anuncios: 1, numero: null, analisis: null, anunciosDetalle: [], r: sinResultados(), tope: 3, ...o });
  const s = sugerir({
    hoy: "2026-11-18",
    serie: new Map(),
    campanas: [campana({ id: "l", r: r({ gasto: 30, compras: 12, impresiones: 10000, clics: 300, vioLanding: 400 }) })],
    videos: [
      video({ id: "g", r: r({ gasto: 200, compras: 80, impresiones: 20000, video3s: 9000 }) }),
      video({ id: "m", anunciosDetalle: [{ id: "am", nombre: "V1", activo: true, campanaId: "l", campanaNombre: "PA | X", etapa: "testing", r: sinResultados() }], r: r({ gasto: 150, compras: 5, impresiones: 20000, video3s: 3000 }) }),
      video({ id: "apagado", r: r({ gasto: 150, compras: 5, impresiones: 20000, video3s: 3000 }) }),
      video({ id: "usado", campanas: 3, r: r({ gasto: 200, compras: 80, impresiones: 20000, video3s: 9000 }) }),
    ],
  });
  assert.deepEqual(s.map((x) => x.tipo).sort(), ["landing_floja", "video_ganador", "video_hook_bajo"]);
  // Cada aviso dice de qué periodo son sus cifras: los videos, 30 días; la landing, 8.
  const detalle = (tipo: string) => s.find((x) => x.tipo === tipo)!.detalle;
  assert.match(detalle("landing_floja"), /^En 8 días: /);
  assert.match(detalle("video_ganador"), /gastados en 30 días/);
  assert.match(detalle("video_hook_bajo"), /gastados en 30 días/);
});

test("las campañas activas sin etiquetas se avisan juntas; lo decidido no vuelve a salir hasta que venza", () => {
  const sin = sugerir({ hoy: "2026-11-18", serie: new Map(), videos: [], campanas: [campana({ id: "q", etapa: null, angulo: null })] });
  assert.equal(sin[0].tipo, "etiquetas_faltan");
  assert.match(sin[0].titulo, /producto o etapa/);
  // Sin ángulo en el nombre no es una falta (sale de los videos); sin producto sí.
  const soloAngulo = sugerir({ hoy: "2026-11-18", serie: new Map(), videos: [], campanas: [campana({ id: "q", angulo: null })] });
  assert.equal(soloAngulo.length, 0);
  assert.deepEqual(faltanEtiquetas({ producto: null, etapa: "testing" }), ["producto"]);
  assert.deepEqual(faltanEtiquetas({ producto: "Corrector", etapa: null }), ["etapa"]);
  assert.deepEqual(faltanEtiquetas({ producto: "Corrector", etapa: "escala" }), []);
  assert.deepEqual(pendientes(sin, [{ clave: "etiquetas_faltan:cuenta", estado: "pospuesta", vigenteHasta: "2026-11-25" }], "2026-11-18"), []);
  assert.equal(pendientes(sin, [{ clave: "etiquetas_faltan:cuenta", estado: "pospuesta", vigenteHasta: "2026-11-17" }], "2026-11-18").length, 1);
});

test("«Dejar para después» vuelve a los 2 días, «No aplica» a los 15 y «Ya lo hice» a los 30", () => {
  const s = sugerir({ hoy: "2026-11-30", serie: new Map(), videos: [], campanas: [campana({ id: "q", etapa: null })] });
  const ocultaEl = (estado: "aceptada" | "rechazada" | "pospuesta", dia: string) => pendientes(s, [{ clave: s[0].clave, estado, vigenteHasta: vigenteHastaDe(estado, "2026-11-30") }], dia).length === 0;
  assert.ok(ocultaEl("pospuesta", "2026-12-01"));
  assert.ok(!ocultaEl("pospuesta", "2026-12-02"));
  assert.ok(ocultaEl("rechazada", "2026-12-14"));
  assert.ok(!ocultaEl("rechazada", "2026-12-15"));
  assert.ok(ocultaEl("aceptada", "2026-12-29"));
  assert.ok(!ocultaEl("aceptada", "2026-12-30"));
});

test("detalleLegible: el presupuesto y el estado en palabras, y nunca JSON suelto", async () => {
  const { detalleLegible } = await import("./normalizar");
  assert.equal(detalleLegible('{"new_value":{"type":"payment_amount","currency":"USD","new_value":5000,"additional_type":"status_string","additional_value":"Diario"},"type":"composite_data"}'), "Presupuesto $50.00 (diario)");
  assert.equal(detalleLegible('{"new_value":"PAUSED","old_value":"ACTIVE"}'), "Estado: Pausada, antes Activa");
  assert.equal(detalleLegible('{"new_value":{"type":"payment_amount","currency":"USD","new_val'), null);
  assert.equal(detalleLegible('{"cosa":1}'), null);
  assert.equal(detalleLegible(null), null);
});

test("numeroDeVideo: el V# del nombre del anuncio", () => {
  assert.equal(numeroDeVideo("Anuncio V3 - oferta"), "V3");
  assert.equal(numeroDeVideo("v12"), "V12");
  assert.equal(numeroDeVideo("VIDEO nuevo"), null);
  assert.equal(numeroDeVideo("ACEITE V10 | copia"), "V10");
});

test("la retención del video y cuántos llegan al llamado a la acción", () => {
  const x = r({ video3s: 1000, video25: 600, video50: 400, video75: 250, video95: 100, clics: 50, vioLanding: 40 });
  assert.deepEqual(retencion(x), { p25: 60, p50: 40, p75: 25, p95: 10 });
  assert.equal(retencion(r({ video3s: 1000 })), null, "sin retención de Meta no hay dato");
  assert.equal(llegaAlLlamado(x, 15, 30), 40, "a la mitad del video, el 50 %");
  assert.equal(llegaAlLlamado(x, 7.5, 30), 60, "en el 25 %, el punto del 25");
  assert.equal(llegaAlLlamado(x, 0, 30), 100, "al inicio, todos");
  assert.equal(llegaAlLlamado(x, 29, 30), 10, "al final, el punto del 95 %");
  assert.equal(llegaAlLlamado(x, null, 30), null);
  assert.equal(llegaAlLlamado(x, 10, null), null);
  assert.equal(Math.round(llegaAlLlamado(x, 11.25, 30) ?? 0), 50, "entre el 25 y el 50 %, en línea recta");
  assert.equal(clicAVisita(x), 80);
  assert.equal(clicAVisita(r({ clics: 10, vioLanding: 30 })), 100, "no pasa de 100");
  assert.equal(clicAVisita(r({})), null);
});

test("un error pasajero de Meta se reintenta; uno de permisos no", () => {
  assert.equal(esErrorPasajeroDeMeta({ error: { code: 2, message: "An unexpected error has occurred. Please retry your request later." } }), true);
  assert.equal(esErrorPasajeroDeMeta({ error: { code: 1 } }), true);
  assert.equal(esErrorPasajeroDeMeta({ error: { code: 17 } }), true);
  assert.equal(esErrorPasajeroDeMeta({ error: { code: 100, is_transient: true } }), true);
  assert.equal(esErrorPasajeroDeMeta({ error: { code: 190 } }), false);
  assert.equal(esErrorPasajeroDeMeta({ error: { code: 200 } }), false);
  assert.equal(esErrorPasajeroDeMeta(null), false);
});

test("el resultado estimado se abrevia para que quepa en el anillo", () => {
  assert.equal(conSignoCompacto(-148949), "−$149 mil");
  assert.equal(conSignoCompacto(12_500), "+$12.5 mil");
  assert.equal(conSignoCompacto(-950), "−$950");
  assert.equal(conSignoCompacto(2_300_000), "+$2.3 M");
});

test("un CPA arriba del tope que ya se recuperó en los últimos 4 días no se avisa; si sigue arriba, sí, sin decir «pausarla»", () => {
  const dia = (fecha: string, gasto: number, compras: number) => ({ fecha, r: r({ gasto, compras }) });
  const c = campana({ id: "k", tope: 10, r: r({ gasto: 400, compras: 30 }) });
  const recuperada = sugerir({ hoy: "2026-11-23", videos: [], campanas: [c], serie: new Map([["k", [dia("2026-11-19", 100, 4), dia("2026-11-21", 50, 8), dia("2026-11-22", 50, 8), dia("2026-11-23", 50, 8)]]]) });
  assert.equal(recuperada.some((x) => x.tipo === "cpa_alto"), false);
  const sigueAlto = sugerir({ hoy: "2026-11-23", videos: [], campanas: [c], serie: new Map([["k", [dia("2026-11-21", 60, 3), dia("2026-11-22", 60, 3), dia("2026-11-23", 60, 3)]]]) });
  // Sigue en $20 (sobre $12) y no se recupera: ahora sí se dice que se apague (25 nov 2026).
  const apagar = sigueAlto.find((x) => x.tipo === "apagar_campana");
  assert.ok(apagar);
  assert.match(apagar.accion, /^Apaga la campaña/);
  assert.match(apagar.detalle, /en los últimos 4/);
});

test("un anuncio activo que pasa de $12 sin ventas se apaga y se propone sustituirlo con el ángulo del que sí vende", () => {
  const anuncio = (id: string, numero: string, gasto: number, compras: number, angulo: string | null, activo = true) => ({ id, campanaId: "c1", nombre: `ARIANNY ${numero}`, numero, activo, angulo, r: r({ gasto, compras }), ultimos2: sinResultados(), ultimoDia: sinResultados() });
  const s = sugerir({
    hoy: "2026-11-23", serie: new Map(), videos: [],
    campanas: [campana({ id: "c1", tope: 10, r: r({ gasto: 120, compras: 20 }) })],
    anuncios: [anuncio("a3", "V3", 14.2, 0, "Caída del cabello"), anuncio("a5", "V5", 80, 18, "Salud de la próstata"), anuncio("a6", "V6", 11, 0, null), anuncio("a7", "V7", 30, 0, null, false)],
  });
  const apagar = s.filter((x) => x.tipo === "anuncio_apagar");
  assert.deepEqual(apagar.map((x) => x.clave), ["anuncio_apagar:a3"]);
  // La campaña va dentro de su tope: se apaga el que no vende, pero no se sube otro (reiniciaría el aprendizaje).
  assert.equal(apagar[0].severidad, "media");
  assert.match(apagar[0].accion, /^Apagar V3\. No subas otro todavía: la campaña va dentro de su tope/);
  assert.match(apagar[0].detalle, /pasó de \$12/);
  // Con la campaña por encima del tope, sí se propone con qué sustituirlo.
  const alta = sugerir({
    hoy: "2026-11-23", serie: new Map(), videos: [],
    campanas: [campana({ id: "c1", tope: 10, r: r({ gasto: 40, compras: 3 }) })],
    anuncios: [anuncio("a3", "V3", 14.2, 0, "Caída del cabello"), anuncio("a5", "V5", 18, 3, "Salud de la próstata")],
  }).find((x) => x.tipo === "anuncio_apagar")!;
  assert.equal(alta.severidad, "alta");
  assert.match(alta.accion, /Apagar V3 y sustituirlo con anuncios del ángulo «Salud de la próstata» como V5 \(CPA \$6\.00\)/);
});

import { claveDeHallazgo, limiteDeApagado, sugerenciasDeHallazgos } from "./sugerencias";
import { seccionDeHallazgo, type Hallazgo } from "./historico";

const hallazgo = (id: string, o: Partial<Hallazgo> = {}): Hallazgo => ({ id, categoria: "entrega", tono: "alerta", titulo: `T ${id}`, detalle: "Detalle.", certeza: "firme", gasto: 500, ...o });

test("la llave de un hallazgo es estable, corta y válida para guardar una decisión", () => {
  const k = claveDeHallazgo("entrega:Corrector «especial»:mala");
  assert.equal(k, claveDeHallazgo("entrega:Corrector «especial»:mala"));
  assert.notEqual(k, claveDeHallazgo("entrega:Otro:mala"));
  assert.match(k, /^[a-z_]+:[A-Za-z0-9_.:-]{1,80}$/);
});

test("los hallazgos pasan a sugerencias: atención primero por gasto, entrega o tendencia con gasto alto es urgente y lo bueno es buena noticia", () => {
  const lista = [
    hallazgo("a", { gasto: 900 }),
    hallazgo("b", { categoria: "no_funciona", gasto: 700 }),
    hallazgo("c", { categoria: "tendencia", gasto: 100 }),
    hallazgo("d", { tono: "bueno", categoria: "funciona", gasto: 400, motivo: "x" }),
    ...Array.from({ length: 12 }, (_, i) => hallazgo(`z${i}`, { gasto: 10 + i })),
  ];
  const s = sugerenciasDeHallazgos(lista);
  // 8 de atención + 1 buena.
  assert.equal(s.length, 9);
  assert.equal(s[0].titulo, "T a");
  assert.equal(s[0].severidad, "alta");
  assert.equal(s.find((x) => x.titulo === "T b")!.severidad, "media", "lo que no funcionó es importante, no urgente");
  assert.equal(s.find((x) => x.titulo === "T c")!.severidad, "media", "poco gasto");
  const buena = s.find((x) => x.titulo === "T d")!;
  assert.equal(buena.positiva, true);
  assert.equal(buena.severidad, "info");
  assert.match(buena.detalle, /Por qué: x/);
  assert.ok(s.every((x) => x.tipo === "hallazgo" && x.clave.startsWith("hallazgo:")));
});

test("al Resumen llegan primero los hallazgos firmes: un probable con más gasto va después y la poca data nunca llega", () => {
  const lista = [
    hallazgo("probable-grande", { certeza: "probable", gasto: 5000 }),
    hallazgo("firme-chico", { certeza: "firme", gasto: 50 }),
    hallazgo("firme-grande", { certeza: "firme", gasto: 800 }),
    hallazgo("poca", { certeza: "poca", gasto: 9000 }),
    hallazgo("buena-poca", { tono: "bueno", categoria: "funciona", certeza: "poca", gasto: 900 }),
  ];
  const s = sugerenciasDeHallazgos(lista).map((x) => x.titulo);
  assert.deepEqual(s, ["T firme-grande", "T firme-chico", "T probable-grande"]);
});

test("cada hallazgo se reparte en la pantalla donde se explica mejor, según su llave", () => {
  const seccion = (id: string) => seccionDeHallazgo({ id });
  assert.equal(seccion("entrega:abc:mala"), "productos");
  assert.equal(seccion("tendencia:Producto:Corrector:mes"), "productos");
  assert.equal(seccion("tendencia:Campaña:OF | X:semana"), "campanas");
  assert.equal(seccion("tendencia:Ángulo:Energía:mes"), "videos");
  assert.equal(seccion("tendencia:Todo:Todo:mes"), "general");
  assert.equal(seccion("banda:ctr:menos de 1 %:no"), "campanas");
  assert.equal(seccion("angulo:Energía:si"), "videos");
  assert.equal(seccion("angulo@suplemento:Energía:si"), "videos");
  assert.equal(seccion("gancho:Pregunta:no"), "videos");
  assert.equal(seccion("cta:Compra ya:si"), "videos");
  assert.equal(seccion("estructura:CBO:no"), "campanas");
  assert.equal(seccion("puja:Sin tope:si"), "campanas");
  assert.equal(seccion("otra-cosa"), "general");
});

test("una vigilancia con prioridad alta va primero entre las sugerencias aunque tenga menos gasto, y la baja después de los firmes", () => {
  const lista = [
    hallazgo("firme", { certeza: "firme", gasto: 900 }),
    hallazgo("vig-baja", { certeza: "probable", gasto: 5000, prioridad: "baja" }),
    hallazgo("vig-alta", { certeza: "poca", gasto: 20, prioridad: "alta" }),
    hallazgo("vig-media", { certeza: "probable", gasto: 100, prioridad: "media" }),
  ];
  assert.deepEqual(sugerenciasDeHallazgos(lista).map((x) => x.titulo), ["T vig-alta", "T firme", "T vig-media", "T vig-baja"]);
});

test("una campaña con el CPA sobre $12 que no se recupera se propone apagar y dice qué anuncios pasaron; si ya bajó, no", () => {
  const dia = (fecha: string, gasto: number, compras: number) => ({ fecha, r: r({ gasto, compras }) });
  const anuncio = (id: string, numero: string, gasto: number, compras: number, angulo: string | null = null) => ({ id, campanaId: "c9", nombre: `ARIANNY ${numero}`, numero, activo: true, angulo, r: r({ gasto, compras }), ultimos2: sinResultados(), ultimoDia: sinResultados() });
  const c = campana({ id: "c9", tope: 10, topeDefinido: false, r: r({ gasto: 300, compras: 20 }) });
  const anuncios = [anuncio("a1", "V1", 14, 0), anuncio("a2", "V2", 80, 10, "Postura"), anuncio("a3", "V3", 54, 3), anuncio("a4", "V4", 18, 1), anuncio("a5", "V5", 3, 0)];
  const mala = sugerir({ hoy: "2026-11-25", videos: [], campanas: [c], anuncios, serie: new Map([["c9", [dia("2026-11-23", 60, 4), dia("2026-11-24", 60, 4)]]]) });
  const apagar = mala.find((x) => x.tipo === "apagar_campana")!;
  assert.equal(apagar.severidad, "alta");
  assert.match(apagar.titulo, /apagar la campaña \(CPA \$15\.00\)/);
  assert.match(apagar.accion, /^Apaga la campaña: su CPA de 8 días \(\$15\.00\) pasa de \$12\.00/);
  assert.match(apagar.accion, /Lo que sí vende dentro del tope es V2 \(CPA \$8\.00, ángulo «Postura»\)/);
  assert.deepEqual(apagar.anuncios!.map((a) => `${a.nombre} ${a.grupo} ${a.cifra}`), ["V3 apagar CPA $18.00 con 3 compras", "V4 vigilar CPA $18.00 con 1 compra", "V1 apagar $14.00 sin ventas"]);
  // Si en los últimos 4 días ya bajó de $12, no se apaga: se dice por qué y cuáles anuncios sí.
  const recupera = sugerir({ hoy: "2026-11-25", videos: [], campanas: [c], anuncios, serie: new Map([["c9", [dia("2026-11-23", 55, 5), dia("2026-11-24", 55, 5)]]]) });
  assert.equal(recupera.some((x) => x.tipo === "apagar_campana"), false);
  const alto = recupera.find((x) => x.tipo === "cpa_alto")!;
  assert.match(alto.accion, /^No la apagues todavía: en los últimos 4 días su CPA ya bajó a \$11\.00, dentro de \$12\.00, y V2 todavía vende a \$8\.00 en 8 días\. Apaga los anuncios marcados abajo y agrega 2 o 3 videos con el ángulo «Postura»\./);
  assert.deepEqual(recupera.filter((x) => x.tipo === "anuncio_apagar"), [], "los anuncios ya van listados en la tarjeta");
  assert.deepEqual(mala.filter((x) => x.tipo.startsWith("anuncio_")), [], "una campaña que se apaga no repite sus anuncios");
  assert.match(alto.accion, /se apaga si su CPA pasa de \$12\.00/);
});

test("el límite para apagar una campaña es $12, o el tope del producto si se definió más alto", () => {
  assert.equal(limiteDeApagado({ tope: 10, topeDefinido: false }), 12);
  assert.equal(limiteDeApagado({ tope: 8, topeDefinido: true }), 12);
  assert.equal(limiteDeApagado({ tope: 20, topeDefinido: true }), 20);
  const dia = (fecha: string, gasto: number, compras: number) => ({ fecha, r: r({ gasto, compras }) });
  const serie = new Map([["t", [dia("2026-11-24", 100, 6)]]]);
  const con = (topeDefinido: boolean, tope: number) => sugerir({ hoy: "2026-11-25", videos: [], serie, campanas: [campana({ id: "t", tope, topeDefinido, r: r({ gasto: 300, compras: 20 }) })] }).map((x) => x.tipo);
  assert.ok(con(false, 10).includes("apagar_campana"), "$15 con el tope por defecto: se apaga");
  assert.ok(!con(true, 20).includes("apagar_campana"), "$15 con un tope propio de $20: no");
});

test("cerca del tope: agregar videos del que sostiene; sin vida: apagar aunque no pase de $12", () => {
  const dia = (fecha: string, gasto: number, compras: number) => ({ fecha, r: r({ gasto, compras }) });
  const anuncio = (campanaId: string, numero: string, gasto: number, compras: number, angulo: string | null) => ({ id: `${campanaId}-${numero}`, campanaId, nombre: numero, numero, activo: true, angulo, r: r({ gasto, compras }), rReciente: r({ gasto, compras }), ultimos2: sinResultados(), ultimoDia: sinResultados() });
  const cerca = campana({ id: "n", tope: 10, r: r({ gasto: 190, compras: 20 }) });
  const muerta = campana({ id: "m", tope: 10, r: r({ gasto: 168, compras: 16 }) });
  const s = sugerir({
    hoy: "2026-11-25", videos: [], campanas: [cerca, muerta],
    anuncios: [anuncio("n", "V2", 70, 10, "Energía"), anuncio("m", "V7", 98, 10, "Postura")],
    serie: new Map([["n", [dia("2026-11-24", 60, 6)]], ["m", [dia("2026-11-24", 60, 5)]]]),
  });
  assert.deepEqual(s.map((x) => x.clave), ["apagar_campana:m", "sumar_videos:n"]);
  assert.match(s[0].accion, /^Apaga la campaña y sustitúyela: ya no tiene vida\. Su CPA de 8 días \(\$10\.50\) pasa del tope y su anuncio que más vende \(V7\) ya va en \$9\.80/);
  assert.match(s[1].accion, /^Ya no está bajando sola: agrega 2 o 3 videos con el ángulo «Energía» \(V2 vende a \$7\.00 con 10 compras\) antes de que la campaña pase de \$10\.00\./);
  // La misma campaña, pero bajando en los últimos días: no se toca.
  const bajando = sugerir({ hoy: "2026-11-25", videos: [], campanas: [cerca], anuncios: [anuncio("n", "V2", 70, 10, "Energía")], serie: new Map([["n", [dia("2026-11-24", 60, 8)]]]) });
  assert.deepEqual(bajando.map((x) => `${x.tipo} ${x.prioridad}`), ["en_recuperacion observar"]);
  assert.match(bajando[0].accion, /^No la toques todavía: en los últimos 4 días va en \$7\.50/);
  assert.deepEqual(s[1].cifras!.map((c) => `${c.etiqueta} ${c.valor} ${c.tono ?? ""}`.trim()), ["CPA 8 días $9.50 medio", "Últimos 3 días $10.00 medio", "CPA tope $10.00"]);
});

test("un CPA que sube de golpe pero con 8 días lejos del tope queda en observación, de último", () => {
  const dia = (fecha: string, gasto: number, compras: number) => ({ fecha, r: r({ gasto, compras }) });
  const c = campana({ id: "o", etapa: "venta", tope: 10, r: r({ gasto: 120, compras: 15 }) });
  const s = sugerir({ hoy: "2026-11-25", videos: [], campanas: [c], serie: new Map([["o", [dia("2026-11-13", 100, 20), dia("2026-11-19", 60, 12), dia("2026-11-23", 45, 3), dia("2026-11-24", 15, 1)]]]) });
  assert.deepEqual(s.map((x) => `${x.tipo} ${x.prioridad}`), ["cpa_subiendo observar"]);
  assert.match(s[0].detalle, /Pasó de \$5\.00 .* a \$15\.00 en los últimos 3 días\. En 16 días: de \$5\.00 en los 8 anteriores a \$8\.00 en los últimos 8\./);
  assert.match(s[0].accion, /^No la toques: el CPA de 8 días \(\$8\.00\) va dentro del tope de \$10\.00, y agregar videos ahora reiniciaría su aprendizaje/);
});
