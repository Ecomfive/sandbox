import assert from "node:assert/strict";
import test from "node:test";
import { COLOR_EXTERNO, colorDeArea, plataformaDeArea, resumenExternos, textoDeArea } from "./areas-externas";

test("solo iComfly y Servientrega son de otra plataforma; lo demás es del sistema", () => {
  assert.equal(plataformaDeArea("iComfly"), "icomfly");
  assert.equal(plataformaDeArea("Servientrega"), "siscore");
  for (const nombre of ["Logística", "Proveeduría", "Gestión de tienda", "Pedidos de tienda", "", null, undefined]) assert.equal(plataformaDeArea(nombre), null);
});

test("cada plataforma tiene su color y su texto, distintos entre sí", () => {
  assert.notEqual(COLOR_EXTERNO.icomfly, COLOR_EXTERNO.siscore);
  assert.equal(colorDeArea("iComfly"), COLOR_EXTERNO.icomfly);
  assert.equal(colorDeArea("Logística"), null);
  assert.equal(textoDeArea("iComfly"), "Tiempo en iComfly");
  assert.equal(textoDeArea("Servientrega"), "Tiempo en Servientrega (SISCORE)");
  assert.equal(textoDeArea("Logística"), null);
});

test("el resumen suma lo repetido, deja fuera lo del sistema y lo que no tuvo minutos y mantiene el orden", () => {
  const r = resumenExternos([{ area: "Servientrega", minutos: 10 }, { area: "Logística", minutos: 50 }, { area: "iComfly", minutos: 20 }, { area: "iComfly", minutos: 5 }, { area: "Servientrega", minutos: 0 }]);
  assert.deepEqual(r.map((e) => [e.plataforma, e.minutos]), [["icomfly", 25], ["siscore", 10]]);
  assert.deepEqual(resumenExternos([{ area: "Logística", minutos: 30 }]), []);
});
