import assert from "node:assert/strict";
import { test } from "node:test";
import { gestionVigente, huellaGestion, leerNotaLogistica, motivoDeCancelacion } from "./logistica-gestion";

test("el motivo de cancelación sale de la etiqueta MOT-…, menos la de supervisión", () => {
  assert.equal(motivoDeCancelacion(["INTERIOR/SERVIENTREGA", "MOT-CLIENTE-NO-CONTESTA"]), "MOT-CLIENTE-NO-CONTESTA");
  assert.equal(motivoDeCancelacion("CIUDAD, mot-tienda-sin-stock"), "mot-tienda-sin-stock");
  assert.equal(motivoDeCancelacion(["MOT-TIENDA-NO-GESTIONA"]), null);
  assert.equal(motivoDeCancelacion(["CIUDAD"]), null);
  assert.equal(motivoDeCancelacion(null), null);
});

test("la huella no cambia por mayúsculas ni espacios y sí por la etapa o el estado de la guía", () => {
  assert.equal(huellaGestion("devuelto", "  RECHAZADO  "), huellaGestion("devuelto", "rechazado"));
  assert.notEqual(huellaGestion("devuelto", "rechazado"), huellaGestion("en_ruta", "rechazado"));
  assert.notEqual(huellaGestion("en_ruta", "pospuesto"), huellaGestion("en_ruta", "recolectado"));
  assert.equal(huellaGestion("en_ruta", null), "en_ruta|sin registro");
});

test("una marca vale mientras el pedido siga como estaba", () => {
  const h = huellaGestion("devuelto", "rechazado");
  const registro = { en: "2026-12-12T15:00:00Z", por: "Beatriz", nota: "Hablé con el cliente", huella: h };
  const g = gestionVigente(registro, h, ["CIUDAD"]);
  assert.deepEqual(g, { en: registro.en, por: "Beatriz", nota: "Hablé con el cliente", automatica: false });
  // Monday lo reprogramó: vuelve a la lista.
  assert.equal(gestionVigente(registro, huellaGestion("en_ruta", "pospuesto"), ["CIUDAD"]), null);
});

test("una marca sin huella (vieja) siempre vale", () => {
  assert.equal(gestionVigente({ en: "2026-12-12T15:00:00Z", por: null, nota: null, huella: null }, "en_ruta|x", [])?.automatica, false);
});

test("sin marca, la etiqueta de motivo lo da por gestionado; sin ninguna, sigue pendiente", () => {
  const g = gestionVigente(null, "en_ruta|x", ["INTERIOR/SERVIENTREGA", "MOT-CLIENTE-NO-CONTESTA"]);
  assert.equal(g?.automatica, true);
  assert.match(g?.nota ?? "", /MOT-CLIENTE-NO-CONTESTA/);
  assert.equal(gestionVigente(null, "en_ruta|x", ["INTERIOR/SERVIENTREGA"]), null);
});

test("la nota es opcional, se limpia y no pasa de 300 letras", () => {
  assert.deepEqual(leerNotaLogistica(undefined), { nota: null });
  assert.deepEqual(leerNotaLogistica("  Llamé   al \n cliente "), { nota: "Llamé al cliente" });
  assert.deepEqual(leerNotaLogistica("   "), { nota: null });
  assert.ok("error" in leerNotaLogistica("a".repeat(301)));
  assert.ok("error" in leerNotaLogistica(42));
});
