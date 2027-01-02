import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { aBolivares, cambioSospechoso, formatoBolivares, leerBcv, llevarAFinanzas, motivoDeLecturaBcv, numeroBcv, tasaManualValida, tasaVigente } from "./bcv";

const PAGINA = `<div id="euro" class="col-sm-12"><div class="field-content"><div class="row recuadrotsmc"><span> EUR</span><div class="centrado textp"><strong class="strong-tb"> 1.115,45792463</strong></div></div></div></div>
<div id="dolar" class="col-sm-12 col-xs-12 "> <div class="field-content" > <div class="row recuadrotsmc"> <span style="display: inline;"> USD</span> <div class="col-sm-6 centrado textp" > <strong class="strong-tb">949,22260000</strong> </div> </div> </div> </div>
<div class="pull-right dinpro center"> Fecha Valor: <span property="dc:date" datatype="xsd:dateTime" content="2026-12-28T00:00:00-04:00" class="date-display-single">Lunes, 28 Diciembre 2026</span> <hr> </div>`;

test("lee el dólar, el euro y la fecha valor de la página del BCV", () => {
  assert.deepEqual(leerBcv(PAGINA), { usd: 949.2226, euro: 1115.45792463, fechaValor: "2026-12-28" });
});

test("si la página cambió, no inventa nada", () => {
  assert.equal(leerBcv("<html>otra cosa</html>"), null);
  assert.equal(leerBcv(PAGINA.replace('id="dolar"', 'id="otro"')), null);
  assert.equal(leerBcv(PAGINA.replace(/Fecha\s+Valor/, "Fecha")), null);
});

test("los números llegan con coma decimal y punto de miles", () => {
  assert.equal(numeroBcv("949,22260000"), 949.2226);
  assert.equal(numeroBcv("1.115,5"), 1115.5);
  assert.equal(numeroBcv("abc"), null);
  assert.equal(numeroBcv("0"), null);
});

test("rige la fecha valor más reciente que no pase de hoy; la siguiente queda como próxima", () => {
  const tasas = [
    { usd: 940, euro: null, fechaValor: "2026-12-24" },
    { usd: 949.2226, euro: null, fechaValor: "2026-12-28" },
    { usd: 951, euro: null, fechaValor: "2026-12-29" },
  ];
  const lunes = tasaVigente(tasas, "2026-12-28");
  assert.equal(lunes.vigente?.usd, 949.2226);
  assert.equal(lunes.proxima?.usd, 951);
  assert.equal(tasaVigente(tasas, "2026-12-26").vigente?.usd, 940, "el sábado rige la del jueves");
  assert.equal(tasaVigente(tasas, "2026-12-20").vigente, null);
  assert.equal(tasaVigente([], "2026-12-28").proxima, null);
});

test("un salto de más del 30 % de un día a otro es sospechoso", () => {
  assert.equal(cambioSospechoso(949, 951), false);
  assert.equal(cambioSospechoso(949, 1500), true);
  assert.equal(cambioSospechoso(null, 5), false);
});

test("pasa los dólares a bolívares y los escribe como la tienda", () => {
  assert.equal(aBolivares(35, 949.2226), 33222.79);
  assert.equal(formatoBolivares(33589), "33.589,00 bs");
  assert.equal(formatoBolivares(1234567.5), "1.234.567,50 bs");
});

test("una tasa escrita a mano solo sirve si es un número razonable de bolívares por dólar", () => {
  for (const n of [950.05, 10, 100_000]) assert.equal(tasaManualValida(n), true);
  for (const n of [0, -950, 9.99, 100_001, Number.NaN, Number.POSITIVE_INFINITY]) assert.equal(tasaManualValida(n), false);
});

test("el motivo de una lectura fallida lleva la causa corta de la conexión", () => {
  assert.equal(motivoDeLecturaBcv({ error: "No se pudo descargar la imagen." }), "No se pudo abrir la página del BCV (No se pudo descargar la imagen.).");
  assert.equal(motivoDeLecturaBcv({ error: "No se pudo descargar la imagen.", causa: "ETIMEDOUT" }), "No se pudo abrir la página del BCV (No se pudo descargar la imagen. · ETIMEDOUT).");
});

test("las tasas guardadas llegan a Finanzas como VED, una por fecha valor", async () => {
  const subidas: { tabla: string; filas: unknown; opciones: unknown }[] = [];
  const base = (error: { message: string } | null) =>
    ({
      from: (tabla: string) => ({
        select: () => ({ like: () => ({ order: () => ({ limit: async () => ({ data: [{ clave: "bcv_tasa|2026-12-29", valor: { usd: 950.0484 } }, { clave: "bcv_tasa|2026-12-28", valor: { usd: 0 } }] }) }) }) }),
        upsert: async (filas: unknown, opciones: unknown) => (subidas.push({ tabla, filas, opciones }), { error }),
      }),
    }) as unknown as SupabaseClient;
  assert.equal(await llevarAFinanzas(base(null)), null);
  assert.deepEqual(subidas, [{ tabla: "tipos_cambio", filas: [{ fecha: "2026-12-29", moneda: "VED", por_usd: 950.0484, fuente: "bcv.org.ve" }], opciones: { onConflict: "fecha,moneda" } }]);
  assert.match((await llevarAFinanzas(base({ message: "x" }))) ?? "", /Finanzas: x/);
});

test("la historia de la 1270 no repite fechas ni trae saltos raros", () => {
  const sql = readFileSync("supabase/migrations/1270_ventas_ve_en_dolares.sql", "utf8");
  const tasas = [...sql.matchAll(/\('(\d{4}-\d{2}-\d{2})', ([\d.]+)\)/g)].map((m) => ({ fecha: m[1], usd: Number(m[2]) }));
  assert.equal(tasas.length, 85);
  tasas.slice(1).forEach((t, i) => {
    assert.ok(t.fecha > tasas[i].fecha, t.fecha);
    assert.ok(Math.abs(t.usd / tasas[i].usd - 1) < 0.03, t.fecha);
  });
});
