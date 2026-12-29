import { test } from "node:test";
import assert from "node:assert/strict";
import { leerRecogido, motivoNoRecogidoDespacho, textoAviso } from "./avisos-repartidor";

test("¿te lo entregó?: sí, o no con el motivo", () => {
  assert.deepEqual(leerRecogido("si", null, null), { recogido: "si", motivo: null });
  assert.match((leerRecogido(null, null, null) as { error: string }).error, /producto anterior/);
  assert.match((leerRecogido("no", "", null) as { error: string }).error, /por qué/);
  assert.deepEqual(leerRecogido("no", "No lo quiso entregar", null), { recogido: "no", motivo: "No lo quiso entregar" });
  assert.match((leerRecogido("no", "Otro", "x") as { error: string }).error, /Escribe/);
  assert.deepEqual(leerRecogido("no", "Otro", "Lo dejó en la oficina"), { recogido: "no", motivo: "Lo dejó en la oficina" });
  assert.equal(motivoNoRecogidoDespacho("No estaba o no lo tenía listo"), "no_estaba");
  assert.equal(motivoNoRecogidoDespacho("No lo quiso entregar"), "no_quiso");
});

test("los avisos dicen qué hacer", () => {
  assert.equal(textoAviso("anulado", null).grande, "NO ENTREGAR");
  assert.equal(textoAviso("pagado", null).grande, "NO COBRAR");
  assert.match(textoAviso("reprogramado", "04/01/2027").texto, /04\/01\/2027/);
  assert.match(textoAviso("direccion", "Bella Vista · Calle 50").texto, /Calle 50/);
});
