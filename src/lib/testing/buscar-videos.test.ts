import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { VideoLeido } from "./banco-videos";
import { armarCola, leerRevisionBusqueda, leerTerminos, limpiarBusqueda, pedidoBusquedaVideo, pedidoTerminos, resumirBusqueda, terminosDelNombre, textoDescartes, validarTerminos, VERSION_EXTENSION_VIDEOS, type BusquedaVideos } from "./buscar-videos";

const HOY = "2026-12-24";
const v = (id: string, x: Partial<VideoLeido> = {}): VideoLeido => ({ origen: "ads_library", idExterno: id, urlArchivo: "https://v.fbcdn.net/a", urlOrigen: "https://www.facebook.com/", anunciante: `Página ${id}`, activoDesde: null, anunciosMismoContenido: null, duracionSeg: 30, texto: null, ...x });

test("las palabras del nombre no llevan presentación ni cantidades", () => {
  assert.deepEqual(terminosDelNombre("ACIDO URICO * 60 CAPSULAS").meta, ["acido urico"]);
  assert.deepEqual(terminosDelNombre("Enjuague Bucal Hismile ID Stain 237ml").meta, ["enjuague bucal", "enjuague bucal hismile"]);
});

test("lo que propone la IA se limpia y lo que falta sale del nombre", () => {
  const t = leerTerminos('```json\n{"producto":"Enjuague Hismile iD Stain","meta":["hismile enjuague","Hismile Enjuague","enjuague blanqueador","x"],"hashtags":["#Hismile","id stain"]}\n```', "Enjuague Hismile");
  assert.deepEqual(t?.meta, ["Hismile Enjuague", "enjuague blanqueador"]);
  assert.deepEqual(t?.hashtags, ["hismile", "idstain"]);
  assert.deepEqual(t?.tiktok, ["enjuague hismile"]);
  assert.equal(leerTerminos("no es json", "X"), null);
  assert.equal(limpiarBusqueda("  <b>vital</b> drops\n "), "b vital b drops");
  assert.deepEqual(validarTerminos(undefined, "Vital Drops").meta, ["vital drops"]);
});

test("primero Ads Library, lo que más nombra el producto, sin repetidos, vistos ni largos", () => {
  const cola = armarCola(
    [
      v("tt1", { origen: "tiktok", texto: "enjuague hismile para tu boca", duracionSeg: null }),
      v("1", { texto: "crema para los pies" }),
      v("2", { texto: "El enjuague Hismile que revela la suciedad de tu boca" }),
      v("3", { texto: "El enjuague Hismile que revela la suciedad de tu boca", anunciante: "Página 2" }),
      v("4", { texto: "enjuague hismile", duracionSeg: 400 }),
      v("5", { texto: "enjuague hismile" }),
      v("2", { texto: "El enjuague Hismile que revela la suciedad de tu boca" }),
    ],
    "Enjuague Hismile, 237 ml",
    new Set(["ads_library:5"]),
    HOY,
  );
  assert.deepEqual(cola.map((x) => x.idExterno), ["2", "1", "tt1"]);
});

test("la revisión dice si es el mismo producto y el idioma; sin eso no vale", () => {
  const r = leerRevisionBusqueda('{"producto":{"mismo":"Sí","motivo":"frasco igual"},"idioma":"es","hallazgos":[],"gancho":{"tipo":"no existe"}}');
  assert.equal(r?.mismo, "si");
  assert.equal(r?.revision, "apto");
  assert.equal(leerRevisionBusqueda('{"hallazgos":[]}'), null);
  assert.equal(leerRevisionBusqueda('{"producto":{"mismo":"tal vez"},"idioma":"es","hallazgos":[]}'), null);
  assert.match(pedidoBusquedaVideo("Vital Drops", true), /de la foto que acompaña/);
});

test("«La marca no importa» se guarda y acepta el mismo artículo con otro logo; sin marcar, se exige la misma marca", () => {
  const con = validarTerminos({ producto: "Enjuague", meta: ["enjuague blanqueador"], marcaLibre: true }, "Enjuague Hismile");
  assert.equal(con.marcaLibre, true);
  assert.equal("marcaLibre" in validarTerminos({ meta: ["enjuague blanqueador"], marcaLibre: "si" }, "Enjuague"), false);
  const libre = pedidoBusquedaVideo("Enjuague", true, true);
  assert.match(libre, /aunque tenga otra marca, otro logo o ninguno/);
  assert.match(libre, /otra fórmula .* es «no»/);
  assert.doesNotMatch(libre, /la misma marca y la misma fórmula/);
  assert.match(pedidoBusquedaVideo("Enjuague", true), /Otra marca, otra fórmula .* es «no»/);
  assert.match(pedidoTerminos("Enjuague", true), /sin ninguna marca/);
});

test("el resumen cuenta lo que pasó con cada video", () => {
  const b: BusquedaVideos = {
    v: 1, rev: "a", estado: "procesando", pedidaEn: "", pedidaPor: { id: "1", nombre: null }, terminos: { producto: "X", meta: ["a b"], tiktok: ["c"], hashtags: ["d"] },
    leidos: { ads_library: 3, tiktok: 1 }, avisos: [], cola: [v("9")], hechos: [{ clave: "1", resultado: "apto", motivo: null }, { clave: "2", resultado: "otro_producto", motivo: null }, { clave: "3", resultado: "sin_archivo", motivo: null }],
    vistosAntes: [], turnoHasta: null, pausa: null, fin: null,
  };
  const r = resumirBusqueda(b);
  assert.equal(r.porRevisar, 1);
  assert.deepEqual(r.busquedas, ["a b", "c", "#d"]);
  assert.equal(textoDescartes(r.cuenta), "1 de otro producto · 1 que no se pudo bajar");
});

test("la extensión que se reparte ya trae la búsqueda de videos", () => {
  const raiz = fileURLToPath(new URL("../../../extension/ecomfive-dropi/", import.meta.url));
  const m = JSON.parse(readFileSync(`${raiz}manifest.json`, "utf8")) as { version: string; host_permissions: string[] };
  const n = (x: string) => x.split(".").reduce((a, p) => a * 1000 + Number(p), 0);
  assert.ok(n(m.version) >= n(VERSION_EXTENSION_VIDEOS));
  assert.ok(m.host_permissions.includes("https://www.facebook.com/*") && m.host_permissions.includes("https://www.tiktok.com/*"));
  assert.match(readFileSync(`${raiz}fondo.js`, "utf8"), /case "buscar-videos":/);
});
