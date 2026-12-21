import assert from "node:assert/strict";
import { test } from "node:test";
import { etiquetaCierre, leerCierre, leerPrevio, leerTardios, mesTerminado, nombreMes, revisionesDeCierre } from "./cierre-mes";

test("cierre-mes: la marca se llama como en la hoja", () => {
  assert.equal(etiquetaCierre("2026-09-01"), "CIERRE SEP-2026");
  assert.equal(etiquetaCierre("2027-01-01"), "CIERRE ENE-2027");
  assert.equal(nombreMes("2026-09-01"), "septiembre de 2026");
});

test("cierre-mes: el mes en curso no se puede cerrar", () => {
  assert.equal(mesTerminado("2026-11-01", "2026-12-19"), true);
  assert.equal(mesTerminado("2026-12-01", "2026-12-19"), false);
  assert.equal(mesTerminado("2026-12-01", "2026-12-31"), false);
});

test("cierre-mes: lee lo que devuelve la base y no se rompe con datos raros", () => {
  const p = leerPrevio({ entregadas: 6000, devueltas: "2281", siniestros_del_mes: 3, en_camino: 204, viejas_sin_terminar: 50 });
  assert.equal(p.entregadas, 6000);
  assert.equal(p.devueltas, 2281);
  assert.equal(p.siniestrosSinDecidir, 0);
  assert.equal(leerPrevio(null).entregadas, 0);
  const c = leerCierre({ mes: "2026-09-01", cerrado_en: "2026-12-19T20:00:00Z", ordenes_marcadas: 5, entregadas: 3, devueltas: 2, siniestros: 0, coste_productos: "123.45", resumen: { ganancia_entregados: 10 } });
  assert.equal(c.costeProductos, 123.45);
  assert.equal(leerCierre({ mes: "2026-09-01", coste_productos: null }).costeProductos, null);
  const t = leerTardios({ total: 2, filas: [{ dropi_id: 9, fecha: "2026-10-02", tipo: "ENTRADA", monto: 4, descripcion: null, ref: "7", guia: "G", estado: "ENTREGADO" }] });
  assert.equal(t.total, 2);
  assert.equal(t.filas[0].referencia, "7");
});

test("cierre-mes: las revisiones dicen lo que entra, lo que queda y lo que conviene arreglar", () => {
  const previo = leerPrevio({ entregadas: 10, devueltas: 4, siniestros_del_mes: 1, siniestros_sin_decidir: 2, en_camino: 5, viejas_sin_terminar: 7 });
  const r = revisionesDeCierre({ previo, alertas: { sin_pago: 3, sin_guia: 9 }, costos: { unidadesSinCosto: 12, ordenesSinDetalle: 0 }, mesesAnterioresAbiertos: ["2026-08-01"], mes: "2026-09-01" });
  const ids = r.map((x) => x.id);
  assert.deepEqual(ids, ["entran", "en_camino", "siniestros", "alerta_sin_pago", "alerta_sin_guia", "costos", "viejas", "anteriores"]);
  assert.equal(r.find((x) => x.id === "alerta_sin_pago")?.nivel, "aviso");
  assert.ok(r.find((x) => x.id === "anteriores")?.texto.includes("CIERRE AGO-2026"));
});

test("cierre-mes: sin nada raro solo dice lo que entra", () => {
  const r = revisionesDeCierre({ previo: leerPrevio({ entregadas: 1 }), alertas: {}, costos: null, mesesAnterioresAbiertos: [], mes: "2026-09-01" });
  assert.deepEqual(r.map((x) => x.id), ["entran"]);
});
