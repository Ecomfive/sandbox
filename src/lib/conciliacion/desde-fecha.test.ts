import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hojasDesde } from "./desde-fecha";
import type { HojaLeida } from "./leer-excel";

const hoja = (): HojaLeida =>
  ({
    hoja: "Tarjeta",
    formato: "generico",
    lineas: [
      { fecha: "2026-11-30", descripcion: "Anuncios", monto: -10 },
      { fecha: "2026-12-01", descripcion: "Suscripción", monto: -8.4 },
    ],
    cobros: [{ fecha: "2026-11-15" }, { fecha: "2026-12-02" }],
    ordenes: [{ fecha: null }, { fecha: "2026-11-01" }],
    descartadas: [],
  }) as unknown as HojaLeida;

describe("hojasDesde", () => {
  it("deja solo lo de la fecha en adelante", () => {
    const [h] = hojasDesde([hoja()], "2026-12-01");
    assert.deepEqual(h.lineas.map((l) => l.fecha), ["2026-12-01"]);
    assert.equal(h.cobros.length, 1);
    assert.equal(h.ordenes.length, 1);
  });
  it("sin fecha o con una fecha inválida deja todo", () => {
    assert.equal(hojasDesde([hoja()], "")[0].lineas.length, 2);
    assert.equal(hojasDesde([hoja()], "12/01/2026")[0].lineas.length, 2);
  });
});
