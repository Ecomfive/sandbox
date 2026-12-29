import { test } from "node:test";
import assert from "node:assert/strict";
import { leerCambioEstado, leerRecibirProducto, respondeNoLoTrajo } from "./fichas-despacho";

const hoy = "2026-12-29";

test("ficha B: cada estado pide lo suyo y siempre el porqué", () => {
  assert.match((leerCambioEstado({ estado: "ENTREGADO", forma: "EFECTIVO", cobrado: "34.99", porQue: "" }, "KENKU", hoy) as { error: string }).error, /por qué/);
  const e = leerCambioEstado({ estado: "ENTREGADO", forma: "EFECTIVO", cobrado: "34.99", porQue: "El delivery no pudo usar la app" }, "KENKU", hoy);
  assert.deepEqual(e, { estado: "ENTREGADO", forma: "EFECTIVO", cobrado: 34.99, motivo: null, fecha: null, porQue: "El delivery no pudo usar la app" });
  assert.match((leerCambioEstado({ estado: "ENTREGADO", forma: "YAPPY", cobrado: "10", porQue: "Lo confirmó el cliente" }, "NUVO", hoy) as { error: string }).error, /Yappy/);
  assert.match((leerCambioEstado({ estado: "ENTREGADO", forma: "MiPOS", cobrado: "10", porQue: "Lo confirmó el cliente" }, "CLICKSI", hoy) as { error: string }).error, /MiPOS/);
  assert.match((leerCambioEstado({ estado: "FALLIDO", porQue: "Lo confirmó el cliente" }, "KENKU", hoy) as { error: string }).error, /motivo/);
  assert.match((leerCambioEstado({ estado: "POSPUESTO", motivo: "Reprogramó", fecha: hoy, porQue: "Lo confirmó el cliente" }, "KENKU", hoy) as { error: string }).error, /para cuándo/);
  const p = leerCambioEstado({ estado: "POSPUESTO", motivo: "Reprogramó", fecha: "2026-12-31", porQue: "Otro", otro: "Llamó a la tienda" }, "KENKU", hoy);
  assert.ok(!("error" in p) && p.fecha === "2026-12-31" && p.porQue === "Llamó a la tienda");
  // Un cambio entregado no cambia su forma de pago.
  const c = leerCambioEstado({ estado: "ENTREGADO", cobrado: "", porQue: "Lo confirmó el cliente" }, "KENKU", hoy, true);
  assert.ok(!("error" in c) && c.forma === null && c.cobrado === 0);
});

test("fichas D y E: cómo llegó el producto y quién responde", () => {
  assert.deepEqual(leerRecibirProducto({ estado: "bueno" }), { estado: "bueno", motivo: null, nota: "" });
  assert.match((leerRecibirProducto({ estado: "danado" }) as { error: string }).error, /qué tiene/);
  assert.equal((leerRecibirProducto({ estado: "danado", motivo: "Roto o golpeado" }) as { motivo: string }).motivo, "Roto o golpeado");
  assert.match((leerRecibirProducto({ estado: "no_vino", motivo: "x" }) as { error: string }).error, /por qué no lo trajo/);
  assert.equal(respondeNoLoTrajo("perdido"), "delivery");
  assert.equal(respondeNoLoTrajo("no_estaba"), "cliente");
  assert.equal(respondeNoLoTrajo("se_le_quedo"), "espera");
});
