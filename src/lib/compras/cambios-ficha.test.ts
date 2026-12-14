import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { leerAlAbrir, mismoValor, paresDeFormulario, soloLoTocado } from "./cambios-ficha";

describe("mismoValor", () => {
  it("vacío, null y lista vacía son lo mismo; números como texto también", () => {
    assert.equal(mismoValor("", null), true);
    assert.equal(mismoValor([], null), true);
    assert.equal(mismoValor("125", 125), true);
    assert.equal(mismoValor(["b", "a"], ["a", "b"]), true);
    assert.equal(mismoValor(false, true), false);
  });
});

describe("soloLoTocado", () => {
  it("lo que no se tocó no se escribe: la factura subida mientras la ficha estaba abierta se queda en Sí", () => {
    const alAbrir = { factura: false, primer_pago: null, fecha_pago_1: null };
    const nuevo = { factura: false, primer_pago: 125, fecha_pago_1: "2026-12-21" };
    const enBase = { factura: true, primer_pago: null, fecha_pago_1: null };
    const r = soloLoTocado(nuevo, alAbrir, enBase);
    assert.deepEqual(r.cambios, { primer_pago: 125, fecha_pago_1: "2026-12-21" });
    assert.deepEqual(r.choques, []);
  });

  it("si los dos cambiaron el mismo dato, queda lo de la persona y se avisa", () => {
    const r = soloLoTocado({ monto_total: 300 }, { monto_total: 250 }, { monto_total: 280 });
    assert.deepEqual(r.cambios, { monto_total: 300 });
    assert.deepEqual(r.choques, ["monto_total"]);
  });

  it("si el otro puso lo mismo, no es choque", () => {
    const r = soloLoTocado({ monto_total: 300 }, { monto_total: 250 }, { monto_total: 300 });
    assert.deepEqual(r.choques, []);
  });

  it("lo que no estaba al abrir se guarda como antes", () => {
    const r = soloLoTocado({ pago1_quien: "panama" }, {}, { pago1_quien: null });
    assert.deepEqual(r.cambios, { pago1_quien: "panama" });
  });
});

describe("leerAlAbrir y paresDeFormulario", () => {
  it("ida y vuelta, sin el propio _inicial", () => {
    const f = new FormData();
    f.append("monto_total", "250");
    f.append("via_envio", "mar");
    f.append("_inicial", "x");
    const vuelta = leerAlAbrir(paresDeFormulario(f));
    assert.equal(vuelta?.get("monto_total"), "250");
    assert.equal(vuelta?.has("_inicial"), false);
  });

  it("mal formado, nada", () => {
    assert.equal(leerAlAbrir("{"), null);
    assert.equal(leerAlAbrir(42), null);
  });
});
