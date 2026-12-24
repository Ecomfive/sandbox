import assert from "node:assert/strict";
import { test } from "node:test";
import { resumirGanchos, valorDeGancho, type VideoConGancho } from "./ganchos-banco";
import type { RecomendacionDeGanchos } from "./senales-ventas";

const rec = (venden: string[], evitar: string[] = [], deSuTipo = true): RecomendacionDeGanchos => ({
  tipo: "suplemento",
  etiqueta: "Suplementos",
  deSuTipo,
  venden: venden.map((nombre, i) => ({ nombre, nota: `${1000 - i * 100} compras` })),
  evitar,
});
const v = (ganchoTipo: string | null, elegido = false, apto = true): VideoConGancho => ({ ganchoTipo, elegido, apto });

test("un gancho vende si está entre los 3 que más venden, y no vende si nunca funcionó en su tipo", () => {
  const r = rec(["problema o dolor", "curiosidad o intriga", "pregunta", "demostración"], ["testimonio"]);
  assert.equal(valorDeGancho("problema o dolor", r), "vende");
  assert.equal(valorDeGancho("pregunta", r), "vende");
  assert.equal(valorDeGancho("demostración", r), "neutro"); // el cuarto ya no cuenta como «los que venden»
  assert.equal(valorDeGancho("testimonio", r), "no_vende");
  assert.equal(valorDeGancho(null, r), "neutro");
  assert.equal(valorDeGancho("pregunta", null), "neutro");
});

test("el resumen cuenta los elegidos por gancho y los que faltan por clasificar", () => {
  const r = resumirGanchos([v("pregunta", true), v("pregunta", true), v("dato o cifra", true), v(null, true), v("pregunta", false)], null);
  assert.deepEqual(r.elegidos, [{ gancho: "pregunta", videos: 2 }, { gancho: "dato o cifra", videos: 1 }]);
  assert.equal(r.sinClasificar, 1);
  assert.deepEqual(r.consejos, []);
});

test("avisa si ningún elegido usa un gancho de los que venden", () => {
  const r = resumirGanchos([v("dato o cifra", true), v("dato o cifra", true), v("oferta o precio", true)], rec(["problema o dolor", "curiosidad o intriga", "pregunta"]));
  assert.match(r.consejos[0], /Ninguno de los elegidos usa un gancho de los que más venden en suplementos/);
  // Con menos de 3 clasificados no hay base para decirlo.
  assert.deepEqual(resumirGanchos([v("dato o cifra", true)], rec(["problema o dolor"])).consejos, []);
});

test("avisa de los videos aptos sin elegir con el gancho que vende, y de los elegidos con un gancho que no funcionó", () => {
  const r = resumirGanchos(
    [v("pregunta", true), v("testimonio", true), v("problema o dolor", false, true), v("problema o dolor", false, true), v("problema o dolor", false, false)],
    rec(["problema o dolor", "pregunta"], ["testimonio"]),
  );
  assert.ok(r.consejos.some((c) => /2 videos aptos con el gancho «problema o dolor», que vende en suplementos, sin elegir/.test(c)));
  assert.ok(r.consejos.some((c) => /1 elegido usa un gancho que no ha funcionado en suplementos/.test(c)));
});

test("avisa si más de la mitad de los elegidos tiene el mismo gancho, con al menos 5", () => {
  const r = resumirGanchos([v("pregunta", true), v("pregunta", true), v("pregunta", true), v("pregunta", true), v("dato o cifra", true)], null);
  assert.match(r.consejos[0], /Más de la mitad de los elegidos usan el mismo gancho, «pregunta»/);
  assert.deepEqual(resumirGanchos([v("pregunta", true), v("pregunta", true), v("pregunta", true), v("dato o cifra", true)], null).consejos, []);
});

test("nunca da más de 3 consejos", () => {
  const r = resumirGanchos(
    [v("a", true), v("a", true), v("a", true), v("a", true), v("a", true), v("x", false, true), v("y", false, true)],
    rec(["x", "y", "z"], ["a"]),
  );
  assert.ok(r.consejos.length <= 3);
});
