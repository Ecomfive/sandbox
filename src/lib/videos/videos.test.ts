import assert from "node:assert/strict";
import { test } from "node:test";
import { cabeEnElMes, dolares, ES_BASE, ESTILOS_BASE, frasesDe, gastoDelMes, inicioDeMes, leerEntrada, limpio, minuto, resumenVideos, siguienteEstado, topeDeCorreccion, type EstadoVideo } from "./videos";

test("lo gastado del mes cuenta también lo que podrían gastar los que siguen en marcha", () => {
  const g = gastoDelMes([
    { estado: "terminado", tope_usd: 4, costo_usd: 2.5 },
    { estado: "fallo", tope_usd: 4, costo_usd: 4 },
    { estado: "activo", tope_usd: 4, costo_usd: 1.25 },
    { estado: "activo", tope_usd: 2, costo_usd: 3 },
  ]);
  assert.deepEqual(g, { gastado: 10.75, comprometido: 2.75 });
  assert.equal(cabeEnElMes(g, 4, 17.5), true);
  assert.equal(cabeEnElMes(g, 4, 17.49), false);
  assert.equal(cabeEnElMes({ gastado: 0, comprometido: 0 }, 4, 0), false);
});

test("una corrección cuesta como mucho la mitad, y nunca menos de un dólar", () => {
  assert.equal(topeDeCorreccion(4), 2);
  assert.equal(topeDeCorreccion(1), 1);
  assert.equal(topeDeCorreccion(5.5), 2.75);
});

test("el mes empieza a medianoche de Panamá", () => {
  assert.equal(inicioDeMes(new Date("2027-01-01T04:59:00Z")), "2026-12-01T05:00:00.000Z");
  assert.equal(inicioDeMes(new Date("2027-01-01T05:00:00Z")), "2027-01-01T05:00:00.000Z");
});

test("qué se puede hacer con un video según su estado", () => {
  assert.equal(siguienteEstado("listo", "aprobar", true), "aprobado");
  assert.equal(siguienteEstado("listo", "aprobar", false), null);
  assert.equal(siguienteEstado("haciendose", "descartar", false), null);
  assert.equal(siguienteEstado("aprobado", "corregir", true), "en_cola");
  assert.equal(siguienteEstado("error", "reintentar", false), "en_cola");
  assert.equal(siguienteEstado("listo", "reintentar", true), null);
  // Sacar de la cola: una corrección vuelve a su video; lo que no se hizo vuelve a ser idea.
  assert.equal(siguienteEstado("en_cola", "sacar_de_cola", true), "listo");
  assert.equal(siguienteEstado("en_cola", "sacar_de_cola", false), "idea");
  assert.equal(siguienteEstado("descartado", "recuperar", false), "error");
  // Mientras se hace no se toca: lo está pagando la nube.
  for (const o of ["hacer", "aprobar", "corregir", "reintentar", "sacar_de_cola", "recuperar", "quitar_aprobacion"] as const) assert.equal(siguienteEstado("haciendose", o, true), null);
});

test("lo que se escribe en el producto: link, link sin https o nombre", () => {
  assert.deepEqual(leerEntrada("  https://tienda.com/products/x "), { link: "https://tienda.com/products/x" });
  assert.deepEqual(leerEntrada("tienda.com/products/x"), { link: "https://tienda.com/products/x" });
  assert.deepEqual(leerEntrada("Crema 2.0"), { nombre: "Crema 2.0" });
  assert.deepEqual(leerEntrada("javascript:alert(1)"), { nombre: "javascript:alert(1)" });
  assert.equal(leerEntrada("   "), null);
});

test("las frases del video: lo que no tiene forma se descarta", () => {
  assert.deepEqual(frasesDe([[0, 2.5, " Hola\u0000 "], [3, 2, "al revés"], ["x", 1, "no"], [4, 5, ""], null, [5, 6, 7], [6, 7, "Fin"]]), [
    [0, 2.5, "Hola"],
    [6, 7, "Fin"],
  ]);
  assert.deepEqual(frasesDe("no"), []);
});

test("textos cortos: dinero, minutos, limpieza y resumen", () => {
  assert.equal(dolares(4), "$4");
  assert.equal(dolares(3.456), "$3.46");
  assert.equal(minuto(65.9), "1:05");
  assert.equal(limpio("a\u202eb\n c", 10), "a b c");
  const e: EstadoVideo[] = ["listo", "listo", "haciendose", "en_cola", "idea", "descartado"];
  assert.equal(resumenVideos(e), "2 listos, 1 haciéndose, 1 en cola");
  assert.equal(resumenVideos(["idea"]), "1 idea por aprobar");
  assert.equal(resumenVideos([]), "Sin videos");
});

test("las animaciones de base tienen carpeta en el motor", () => {
  assert.ok(ESTILOS_BASE.every((e) => ES_BASE(e.clave)));
  assert.equal(ES_BASE("../otra"), false);
});
