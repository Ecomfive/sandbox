import assert from "node:assert/strict";
import { test } from "node:test";
import { avisoGuiaAnterior, situacionDeGuia, type GuiaDeOtroPedido } from "./guia-anterior";

const g = (x: Partial<GuiaDeOtroPedido> = {}): GuiaDeOtroPedido => ({
  guia: "7224185401",
  ordenId: "o1",
  pedido: "#45225",
  estado: "DEVOLUCION ENTREGADA",
  estadoGrupo: "devuelto",
  fechaEstado: "2026-12-14",
  fechaEmision: "2026-12-07",
  ...x,
});
const pedido = (x: Partial<Parameters<typeof avisoGuiaAnterior>[0]> = {}) => ({ fase: "despachada", guiaPropia: null, tieneGuiaEnSiscore: false, guiasDeOtros: [g()], ...x });

test("el caso #45931: pedido sin guía y una guía devuelta de otro pedido del cliente", () => {
  const a = avisoGuiaAnterior(pedido());
  assert.equal(a?.guias.length, 1);
  assert.equal(a?.guias[0].guia, "7224185401");
  assert.equal(a?.guias[0].pedido, "#45225");
  assert.equal(a?.guias[0].situacion, "devuelta el 2026-12-14");
  assert.equal(a?.mas, 0);
});

test("con guía propia (en el pedido o en SISCORE) no hay confusión: no avisa", () => {
  assert.equal(avisoGuiaAnterior(pedido({ guiaPropia: "7224200000" })), null);
  assert.equal(avisoGuiaAnterior(pedido({ tieneGuiaEnSiscore: true })), null);
  assert.ok(avisoGuiaAnterior(pedido({ guiaPropia: "  " })));
});

test("un pedido ya cerrado no avisa; uno por confirmar o despachado sí", () => {
  for (const fase of ["entregada", "devuelta", "cancelada"]) assert.equal(avisoGuiaAnterior(pedido({ fase })), null);
  for (const fase of ["por_confirmar", "confirmada", "despachada", null]) assert.ok(avisoGuiaAnterior(pedido({ fase })));
});

test("sin guías de otros pedidos no hay nada que avisar", () => {
  assert.equal(avisoGuiaAnterior(pedido({ guiasDeOtros: [] })), null);
});

test("de la más nueva a la más vieja, sin repetir, con tope y «más»", () => {
  const muchas = ["1", "2", "3", "4", "5", "6"].map((n, i) => g({ guia: `G${n}`, fechaEmision: `2026-1${i % 3}-0${i + 1}` }));
  const a = avisoGuiaAnterior(pedido({ guiasDeOtros: [...muchas, g({ guia: "G1" })] }));
  assert.equal(a?.guias.length, 4);
  assert.equal(a?.mas, 2);
  const fechas = muchas.map((x) => x.fechaEmision!).sort().reverse();
  assert.equal(a?.guias[0].guia, muchas.find((x) => x.fechaEmision === fechas[0])?.guia);
});

test("situacionDeGuia: devuelta y entregada llevan fecha; en ruta no", () => {
  assert.equal(situacionDeGuia({ estado: "Entrega App", estadoGrupo: "entregado", fechaEstado: "2026-10-03" }), "entregada el 2026-10-03");
  assert.equal(situacionDeGuia({ estado: "EN TRANSITO", estadoGrupo: "en_ruta", fechaEstado: "2026-12-02" }), "en ruta");
  assert.equal(situacionDeGuia({ estado: "GUIA ANULADA", estadoGrupo: null, fechaEstado: null }), "guia anulada");
  assert.equal(situacionDeGuia({ estado: null, estadoGrupo: null, fechaEstado: null }), "sin estado");
});
