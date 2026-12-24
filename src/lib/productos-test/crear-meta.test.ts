import assert from "node:assert/strict";
import { test } from "node:test";
import { cuerpoDeCreacion, type TipoMeta } from "@/lib/meta-ads/crear";
import { DESTINO_TEST, datosCampana, datosConjunto, estadoVideo, leerModelo, nombraTienda, revisarCreada, textoSugerido } from "./crear-meta";
import { armarCampana, combinarPlan, type Avance, type Puertas } from "./lanzar-meta";

type Obj = Record<string, unknown>;
const MODELO_CONJUNTOS = [
  { name: "LIBRE", targeting: {} },
  { name: "COMPRAS", promoted_object: { pixel_id: "111111" }, targeting: { flexible_spec: [{ interests: [{ id: "600300", name: "Compras" }] }], publisher_platforms: ["facebook"], facebook_positions: ["feed"], geo_locations: { countries: ["CR"] } } },
];
const MODELO_ANUNCIOS = [{ creative: { effective_object_story_id: "222222_999", instagram_user_id: "333333" } }];

/** Un Meta de mentira: guarda lo creado y contesta las consultas. `fallaEn`: en esa creación (1, 2…) crea la pieza pero no contesta. */
function metaFalso(op: { fallaEn?: number; paginaNombre?: string } = {}) {
  const creado: { tipo: TipoMeta; id: string; datos: Obj; hora: number }[] = [];
  let reloj = Date.parse("2026-12-24T15:00:00Z");
  let guardado: Avance | null = null;
  const de = (t: TipoMeta) => creado.filter((c) => c.tipo === t);
  const fila = (c: (typeof creado)[number]): Obj => ({ ...cuerpoDeCreacion(c.tipo, c.datos), id: c.id, created_time: new Date(c.hora).toISOString() });
  const p: Puertas = {
    leer: async (ruta) => {
      const id = ruta.slice(1);
      if (id === DESTINO_TEST.act) return { datos: { name: "Oceans Oferfy V", currency: "USD", account_status: 1 } };
      if (id === "111111") return { datos: { name: "Pixel Oferfy Store" } };
      if (id === "222222") return { datos: { name: op.paginaNombre ?? "Oferfy Store" } };
      const c = creado.find((x) => x.id === id)!;
      return { datos: c.tipo === "advideos" ? { status: { video_status: "ready" }, picture: "https://x/y.jpg" } : fila(c) };
    },
    listar: async (ruta, campos) => {
      if (ruta === "/777777/adsets") return { filas: MODELO_CONJUNTOS, error: null };
      if (ruta === "/777777/ads") return { filas: MODELO_ANUNCIOS, error: null };
      if (ruta.endsWith("/adsets")) return { filas: de("adsets").map(fila), error: null };
      if (ruta.endsWith("/ads")) return { filas: de("ads").map(fila), error: null };
      return String(campos.filtering).includes(DESTINO_TEST.modelo) ? { filas: [{ id: "777777", name: "m", created_time: "2026-10-01" }], error: null } : { filas: de("campaigns").map(fila), error: null };
    },
    crear: async (tipo, datos) => {
      const id = String(500000 + creado.length);
      creado.push({ tipo, id, datos, hora: reloj });
      return creado.length === op.fallaEn ? { error: "Meta no contestó a tiempo." } : { id };
    },
    urlVideo: async () => "https://archivo",
    guardar: async (a) => void (guardado = structuredClone(a)),
    esperar: async () => {},
    ahora: () => (reloj += 1000),
  };
  return { p, creado, de, guardado: () => guardado!, reloj: () => reloj };
}
const plan = (): Avance => ({ nombre: "Lámpara| ALL PA ", texto: "Texto del anuncio de prueba", landingUrl: "https://t.shop/x", videos: Array.from({ length: 7 }, (_, i) => ({ id: `v${i}` })) });

test("campañas, conjuntos y anuncios salen SIEMPRE en pausa, aunque alguien pida otra cosa", () => {
  for (const t of ["campaigns", "adsets", "ads"] as const) assert.equal(cuerpoDeCreacion(t, { name: "x", status: "ACTIVE" }).status, "PAUSED");
  assert.equal("status" in cuerpoDeCreacion("advideos", { status: "ACTIVE" }), false);
});

test("30 USD van en centavos; el conjunto LIBRE no lleva intereses y el país es siempre Panamá", () => {
  assert.equal(datosCampana("x").daily_budget, 3000);
  const m = leerModelo(MODELO_CONJUNTOS, MODELO_ANUNCIOS).modelo!;
  assert.deepEqual([m.pixelId, m.pageId, m.instagramId], ["111111", "222222", "333333"]);
  const libre = datosConjunto({ nombre: "LIBRE", intereses: false }, "1", m).targeting as Obj;
  assert.equal(libre.flexible_spec, undefined);
  assert.deepEqual(libre.geo_locations, { countries: ["PA"] });
  assert.deepEqual(libre.publisher_platforms, ["facebook"]);
  assert.ok((datosConjunto({ nombre: "C", intereses: true }, "1", m).targeting as Obj).flexible_spec);
  assert.ok(leerModelo([], MODELO_ANUNCIOS).error);
});

test("solo vale la página y el píxel de la tienda", () => {
  assert.equal(nombraTienda("Pixel Oferfy Store"), true);
  assert.equal(nombraTienda("Oferfy Store 2"), false);
});

test("el video: procesando, listo o con error", () => {
  assert.equal(estadoVideo({ status: { video_status: "processing" }, picture: "https://a" }), null);
  assert.deepEqual(estadoVideo({ status: { video_status: "ready" }, thumbnails: { data: [{ uri: "https://a" }, { uri: "https://b", is_preferred: true }] } }), { listo: "https://b" });
  assert.ok("error" in estadoVideo({ status: { video_status: "error" } })!);
});

test("la revisión final avisa si algo no quedó en pausa o falta", () => {
  const n = (k: number, status = "PAUSED") => Array.from({ length: k }, () => ({ status }));
  assert.equal(revisarCreada({ status: "PAUSED" }, n(6), n(42), 7), null);
  assert.match(revisarCreada({ status: "PAUSED" }, n(6), [...n(41), { status: "ACTIVE" }], 7)!, /no quedó en pausa/);
  assert.match(revisarCreada({ status: "PAUSED" }, n(6), n(40), 7)!, /40 de 42/);
});

test("de punta a punta: 7 videos, 7 creativos, 1 campaña, 6 conjuntos y 42 anuncios", async () => {
  const m = metaFalso();
  const a = plan();
  assert.deepEqual(await armarCampana(a, m.p, m.reloj() + 1e9), { fin: "listo" });
  assert.deepEqual((["advideos", "adcreatives", "campaigns", "adsets", "ads"] as const).map((t) => m.de(t).length), [7, 7, 1, 6, 42]);
  assert.ok(m.guardado().terminadoEn);
});

test("si Meta crea la campaña, un conjunto o un anuncio y no contesta, continuar no duplica", async () => {
  for (const fallaEn of [15, 16, 17, 40]) {
    const m = metaFalso({ fallaEn });
    assert.equal((await armarCampana(plan(), m.p, m.reloj() + 1e9)).fin, "error");
    const r = await armarCampana(combinarPlan(m.guardado(), plan()), m.p, m.reloj() + 1e9);
    assert.deepEqual(r, { fin: "listo" }, `falla en ${fallaEn}`);
    assert.deepEqual([m.de("campaigns").length, m.de("adsets").length, m.de("ads").length], [1, 6, 42]);
  }
});

test("si se acaba el tiempo, sigue después sin duplicar", async () => {
  const m = metaFalso();
  let r = await armarCampana(plan(), m.p, m.reloj() + 65_000);
  assert.equal(r.fin, "falta");
  for (let i = 0; i < 20 && r.fin === "falta"; i++) r = await armarCampana(combinarPlan(m.guardado(), plan()), m.p, m.reloj() + 90_000);
  assert.equal(r.fin, "listo");
  assert.equal(m.creado.length, 63);
});

test("con otra página no se crea nada", async () => {
  const m = metaFalso({ paginaNombre: "Otra tienda" });
  assert.equal((await armarCampana(plan(), m.p, m.reloj() + 1e9)).fin, "error");
  assert.equal(m.creado.length, 0);
});

test("a una campaña ya encendida no se le agrega nada", async () => {
  const m = metaFalso({ fallaEn: 17 });
  await armarCampana(plan(), m.p, m.reloj() + 1e9);
  const antes = m.creado.length;
  const leer = m.p.leer;
  m.p.leer = async (ruta, c) => (ruta === `/${m.guardado().campanaId}` ? { datos: { status: "ACTIVE" } } : leer(ruta, c));
  const r = await armarCampana(m.guardado(), m.p, m.reloj() + 1e9);
  assert.match(r.fin === "error" ? r.error : "", /ya no está en pausa/);
  assert.equal(m.creado.length, antes);
});

test("cambiar el texto aprovecha los videos subidos pero rehace los creativos; con la campaña pedida manda lo guardado", () => {
  const previo: Avance = { ...plan(), videos: [{ id: "v0", metaId: "1", creativoId: "2" }] };
  assert.deepEqual(combinarPlan(previo, { ...plan(), texto: "otro texto" }).videos[0], { id: "v0", metaId: "1", creativoId: undefined });
  assert.equal(combinarPlan({ ...previo, campanaIntento: "2026-12-24" }, { ...plan(), texto: "otro" }).texto, previo.texto);
});

test("el texto sugerido sale de la landing", () => {
  assert.equal(textoSugerido("Lámpara", { titular: "", beneficios: [{ titulo: "Dura más" }, { titulo: "" }] }), "✨ Lámpara\n\n✔️ Dura más");
});
