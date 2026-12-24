import assert from "node:assert/strict";
import { test } from "node:test";
import { indexar, type Referencia } from "@/lib/scraping/cruces";
import { fotoAclara, leerRespuestaFotos, sePareceConFoto, sinIdentificar, textoDeFoto, yaTuvimosConFoto, type FotoLeida } from "./foto-leida";

const foto = (marca: string, nombre: string, extra: Partial<FotoLeida> = {}): FotoLeida => ({ url: "u", marca, nombre, que_es: "", privada: false, leida_en: "2026-12-24", ...extra });
const ref = (id: string, nombre: string): Referencia => ({ tipo: "compra", id, nombre, huella: null, detalle: "" });
const indice = indexar([ref("remolacha", "Rosabella Beetroot 60 Capsulas"), ref("etiope", "Ethiopian Black Seed Oil 60 Softgels")]);

test("un nombre en clave se reconoce por la etiqueta de la foto", () => {
  assert.equal(yaTuvimosConFoto("GORILLAX", null, indice), null);
  const c = yaTuvimosConFoto("GORILLAX", foto("Rosabella", "Beetroot"), indice);
  assert.equal(c?.id, "remolacha");
  assert.equal(c?.porFoto, true);
});

test("un cartel de producto privado o una marca sola no dicen qué producto es", () => {
  assert.equal(textoDeFoto(foto("Aviro", "Productos privados", { privada: true })), "");
  assert.equal(textoDeFoto(foto("Rosabella", "")), "");
  assert.equal(yaTuvimosConFoto("PRIV-SEA", foto("Rosabella", ""), indice), null);
  assert.equal(sePareceConFoto("PRIV-SEA", foto("Rosabella", ""), indice), null);
});

test("la foto se muestra solo si dice algo que el nombre no dice", () => {
  assert.equal(fotoAclara("ADNMX", foto("", "Batana Oil")), "Batana Oil");
  assert.equal(fotoAclara("Batana Oil Acondicionador", foto("", "Batana Oil")), null);
  assert.equal(fotoAclara("perfume", foto("", "", { que_es: "simulador de sonido para escape" })), "simulador de sonido para escape");
  assert.equal(fotoAclara("C.R", foto("Calishop", "", { que_es: "logo", privada: true })), null);
});

test("la respuesta se ordena por el número de la foto y lo que falta queda sin leer", () => {
  const r = leerRespuestaFotos('[{"foto":2,"marca":" Nida ","nombre":"Cream","que_es":"crema","privada":false},{"foto":9,"nombre":"x"}]', ["a", "b"], "t");
  assert.equal(r?.[0], null);
  assert.deepEqual(r?.[1], { url: "b", marca: "Nida", nombre: "Cream", que_es: "crema", privada: false, leida_en: "t" });
  assert.equal(leerRespuestaFotos("no es json", ["a"], "t"), null);
});

test("otra marca de lo mismo se revisa, no cuenta como comprada", () => {
  const i = indexar([ref("canela", "Ceylon Cinnamon"), ref("spectral", "Spectral Men's Advanced Hair Density Serum con Nanoxidil"), ref("mdr", "P- MDR Lymphatic Drainage 59 ml"), ref("vino", "Vino Rompecálculos")]);
  const glucora = foto("Glucora", "BERBERINE CEYLON CINNAMON CHROMIUM BITTER MELON TURMERIC");
  assert.equal(yaTuvimosConFoto("GLUCORA GOTAS", glucora, i), null);
  assert.equal(sePareceConFoto("GLUCORA GOTAS", glucora, i)?.id, "canela");
  const medicube = indexar([ref("medicube", "Medicube Collagen night wrapping mask")]);
  const amacoco = foto("amacoco", "COLLAGEN NIGHT WRAPPING MASK");
  assert.equal(yaTuvimosConFoto("Para Dormir Amococo", amacoco, medicube), null);
  assert.equal(sePareceConFoto("Para Dormir Amococo", amacoco, medicube)?.id, "medicube");
  assert.equal(yaTuvimosConFoto("Tyson Etiqueta negra", foto("", "Lymphatic Drainage"), i), null);
  assert.equal(yaTuvimosConFoto("CAJA MEN", foto("DS LABS", "SPECTRAL MEN'S ADVANCED HAIR DENSITY SERUM"), i)?.id, "spectral");
  assert.equal(yaTuvimosConFoto("13i RENALES", foto("", "VINO ROMPE CALCULOS"), i)?.id, "vino");
});

test("una foto sin producto solo esconde al que tampoco se entiende por el nombre", () => {
  const cartel = foto("", "", { privada: true });
  for (const n of ["C.R", "Red", "PRIV_URIC_ORIEL", "CALCETINES PRIV"]) assert.equal(sinIdentificar(n, cartel), true, n);
  for (const n of ["PROYECTOR DE GALAXIAS 12 P", "VITAMINA B12NUVASA X2 UND", "Zapatos Nordland"]) assert.equal(sinIdentificar(n, cartel), false, n);
  assert.equal(sinIdentificar("Red", foto("", "Malla")), false);
});
