import assert from "node:assert/strict";
import test from "node:test";
import {
  ajusteAdsLibrary,
  codigoFavoritoVideos,
  diasDesde,
  duracionDeEnlaceMeta,
  enlaceTiktok,
  esArchivoMeta,
  esArchivoTiktok,
  validarLecturaVideos,
  videoDePaginaTiktok,
} from "./banco-videos";

const HOY = "2026-12-14";
const efg = Buffer.from(JSON.stringify({ duration_s: 14, vencode_tag: "x" })).toString("base64");
const ARCHIVO = `https://video.fpac4-1.fna.fbcdn.net/o1/v/t2/f2/m412/AQM.mp4?_nc_cat=107&efg=${encodeURIComponent(efg)}&oh=00_A&oe=6B262B2F`;

// Una tarjeta como la que muestra la Biblioteca (texto de la página real, 14 dic 2026).
const tarjeta = (id: string, pagina: string, desde: string, extra = "") =>
  `Activo\nIdentificador de la biblioteca: ${id}\nEn circulación desde el ${desde}\nPlataformas\n${extra}Ver detalles del anuncio\n${pagina}\nPublicidad\n¿Tu novia sufre con los cólicos?\n0:00 / 0:15\nAPI.WHATSAPP.COM`;

test("el favorito es JavaScript válido y lleva el origen de la plataforma", () => {
  const c = codigoFavoritoVideos("https://mom-beta-proveduria.vercel.app");
  assert.doesNotThrow(() => new Function(c));
  assert.ok(c.includes('var O="https://mom-beta-proveduria.vercel.app"'));
  assert.ok(c.includes("/seleccion-productos/videos#d="));
  assert.throws(() => codigoFavoritoVideos("http://otro.com"));
});

test("lectura de Ads Library: videos, anunciantes y días del anuncio más viejo", () => {
  const r = validarLecturaVideos(
    {
      v: 1,
      o: "meta",
      u: "https://www.facebook.com/ads/library/?q=masajeador",
      r: "~68 resultados",
      t: [
        { x: tarjeta("1174398035180745", "Mejor precio panamá", "7 nov 2026"), p: null, v: ARCHIVO, d: null },
        { x: tarjeta("1023317530608929", "Relax Store", "7 ago 2026", "2 anuncios usan este contenido y texto\n"), p: null, v: ARCHIVO, d: 19.4 },
        // Repetido, sin video y uno de otro sitio: no se guardan, pero el sin video cuenta como anunciante.
        { x: tarjeta("1174398035180745", "Mejor precio panamá", "7 nov 2026"), p: null, v: ARCHIVO },
        { x: tarjeta("555555555555", "Otra Tienda", "1 dic 2026"), p: null, v: null },
        { x: tarjeta("666666666666", "Malo", "1 dic 2026"), p: null, v: "https://malo.com/v.mp4" },
        "basura",
      ],
    },
    HOY,
  );
  assert.ok(!("error" in r));
  assert.equal(r.origen, "ads_library");
  assert.deepEqual(
    r.videos.map((v) => [v.idExterno, v.anunciante, v.activoDesde, v.duracionSeg, v.anunciosMismoContenido]),
    [
      ["1174398035180745", "Mejor precio panamá", "2026-11-07", 14, 1],
      ["1023317530608929", "Relax Store", "2026-08-07", 19, 2],
    ],
  );
  assert.equal(r.videos[0].urlOrigen, "https://www.facebook.com/ads/library/?id=1174398035180745");
  assert.deepEqual(r.senales, { anunciantes: 4, diasMax: 129, resultados: 68 });
});

test("lectura de TikTok: enlaces limpios y sin repetir", () => {
  const r = validarLecturaVideos(
    {
      v: 1,
      o: "tiktok",
      u: "https://www.tiktok.com/search?q=x",
      t: [{ l: "https://www.tiktok.com/@tienda.pa/video/7717801318034787615" }, { l: "https://www.tiktok.com/@tienda.pa/video/7717801318034787615" }, { l: "https://evil.com/@a/video/123456789" }, { l: "javascript:alert(1)" }],
    },
    HOY,
  );
  assert.ok(!("error" in r));
  assert.equal(r.videos.length, 1);
  assert.deepEqual(r.videos[0], {
    origen: "tiktok",
    idExterno: "7717801318034787615",
    urlArchivo: null,
    urlOrigen: "https://www.tiktok.com/@tienda.pa/video/7717801318034787615",
    anunciante: "@tienda.pa",
    activoDesde: null,
    anunciosMismoContenido: null,
    duracionSeg: null,
    texto: null,
  });
  assert.equal(r.senales, null);
});

test("lecturas no válidas", () => {
  assert.ok("error" in validarLecturaVideos(null, HOY));
  assert.ok("error" in validarLecturaVideos({ v: 1, o: "otro", u: "x", t: [] }, HOY));
  assert.ok("error" in validarLecturaVideos({ v: 1, o: "tiktok", u: "x", t: [] }, HOY));
});

test("solo se baja de Meta y de TikTok", () => {
  assert.ok(esArchivoMeta(ARCHIVO));
  assert.ok(!esArchivoMeta("https://fbcdn.net.evil.com/a.mp4"));
  assert.ok(!esArchivoMeta("http://video.xx.fbcdn.net/a.mp4"));
  assert.ok(esArchivoTiktok("https://v16-webapp-prime.tiktok.com/video/tos/x"));
  assert.ok(esArchivoTiktok("https://v77.tiktokcdn.com/a"));
  assert.ok(!esArchivoTiktok("https://tiktok.com.evil.com/a"));
  assert.ok(!esArchivoTiktok("http://v16.tiktok.com/a"));
  assert.equal(enlaceTiktok("https://www.tiktok.com/@a/video/12345678?x=1"), null);
});

test("duración del enlace de Meta y días desde una fecha", () => {
  assert.equal(duracionDeEnlaceMeta(ARCHIVO), 14);
  assert.equal(duracionDeEnlaceMeta("https://video.fbcdn.net/a.mp4"), null);
  assert.equal(diasDesde("2026-11-14", HOY), 30);
  assert.equal(diasDesde(null, HOY), null);
});

test("la página de un video de TikTok da el archivo, el autor y las vistas", () => {
  const datos = { __DEFAULT_SCOPE__: { "webapp.video-detail": { itemInfo: { itemStruct: { createTime: 1796940658, author: { uniqueId: "tiktok" }, stats: { playCount: 1234 }, video: { duration: 51, playAddr: "https://v16-webapp-prime.tiktok.com/p", downloadAddr: "https://v16-webapp-prime.tiktok.com/d" } } } } } };
  const html = `<html><script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify(datos)}</script></html>`;
  assert.deepEqual(videoDePaginaTiktok(html), {
    archivos: ["https://v16-webapp-prime.tiktok.com/p", "https://v16-webapp-prime.tiktok.com/d"],
    autor: "@tiktok",
    duracionSeg: 51,
    vistas: 1234,
    publicado: "2026-12-10",
  });
  assert.equal(videoDePaginaTiktok("<html></html>"), null);
});

test("ajuste de Ads Library a la probabilidad", () => {
  assert.deepEqual(ajusteAdsLibrary({ anunciantes: null, diasMax: null }), { factor: 1, motivos: [] });
  const fuerte = ajusteAdsLibrary({ anunciantes: 9, diasMax: 46 });
  assert.ok(Math.abs(fuerte.factor - 1.3225) < 1e-9);
  assert.equal(fuerte.motivos.length, 2);
  assert.equal(ajusteAdsLibrary({ anunciantes: 1, diasMax: 3 }).factor, 0.85);
  assert.equal(ajusteAdsLibrary({ anunciantes: 3, diasMax: 10 }).factor, 1);
});

test("el servidor vuelve a revisar cada video y las señales", async () => {
  const { validarVideoLeido, validarSenales } = await import("./banco-videos");
  const meta = { origen: "ads_library", idExterno: "1174398035180745", urlArchivo: ARCHIVO, urlOrigen: "https://otro.com", anunciante: "X", activoDesde: "2026-11-07", anunciosMismoContenido: 2, duracionSeg: 14 };
  assert.equal(validarVideoLeido(meta)?.urlOrigen, "https://www.facebook.com/ads/library/?id=1174398035180745");
  assert.equal(validarVideoLeido({ ...meta, urlArchivo: "https://malo.com/a.mp4" }), null);
  assert.equal(validarVideoLeido({ ...meta, idExterno: "1; drop" }), null);
  assert.equal(validarVideoLeido({ ...meta, activoDesde: "ayer" })?.activoDesde, null);
  const tk = { origen: "tiktok", idExterno: "7717801318034787615", urlOrigen: "https://www.tiktok.com/@a.b/video/7717801318034787615" };
  assert.equal(validarVideoLeido(tk)?.anunciante, "@a.b");
  assert.equal(validarVideoLeido({ ...tk, idExterno: "123456789" }), null);
  assert.deepEqual(validarSenales({ anunciantes: 4, diasMax: 129, resultados: 68 }), { anunciantes: 4, diasMax: 129, resultados: 68 });
  assert.equal(validarSenales({ anunciantes: -1 }), null);
});
