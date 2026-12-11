import assert from "node:assert/strict";
import { test } from "node:test";
import { diasEnServientrega, guiasSinEntregar, ordenarPorTiempo, type FilaServientrega, type GuiaDePedido } from "./en-servientrega";

const guia = (x: Partial<GuiaDePedido>): GuiaDePedido => ({
  orden_id: "a",
  guia: "1",
  estado: "EN TRANSITO",
  estado_grupo: "en_ruta",
  fecha_estado: "2026-12-02",
  fecha_emision: "2026-12-01",
  ultimo_motivo: null,
  visitas_sin_entregar: 0,
  leida_en: null,
  ...x,
});

test("manda la guía más nueva de cada pedido", () => {
  const entregadaDespues = guiasSinEntregar([guia({}), guia({ guia: "2", fecha_emision: "2026-12-03", estado_grupo: "entregado" })]);
  assert.equal(entregadaDespues.size, 0);
  const reenviada = guiasSinEntregar([guia({ estado_grupo: "devuelto" }), guia({ guia: "2", fecha_emision: "2026-12-05" })]);
  assert.equal(reenviada.get("a")?.guia, "2");
});

test("con novedad sigue pendiente; anulada, devuelta o entregada no", () => {
  assert.equal(guiasSinEntregar([guia({ estado_grupo: "novedad" })]).size, 1);
  for (const x of [{ estado: "GUIA ANULADA" }, { estado_grupo: "devuelto" }, { estado_grupo: "entregado" }]) assert.equal(guiasSinEntregar([guia(x)]).size, 0);
});

test("los días y el orden: primero el que lleva más tiempo, sin fecha al final", () => {
  assert.equal(diasEnServientrega("2026-12-01", "2026-12-11"), 10);
  assert.equal(diasEnServientrega(null, "2026-12-11"), null);
  const fila = (numero: string, dias: number | null) => ({ numero, dias }) as FilaServientrega;
  assert.deepEqual(
    ordenarPorTiempo([fila("#3", 2), fila("#9", null), fila("#10", 8), fila("#2", 8)]).map((f) => f.numero),
    ["#2", "#10", "#3", "#9"],
  );
});
