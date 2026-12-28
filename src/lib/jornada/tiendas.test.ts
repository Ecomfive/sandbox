import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DESDE_SIEMPRE, diaEnTienda, enVentana, hayCambioDeTiendas, planDeTiendas, primerDiaDeLaTiendaNueva, tiendasDelDia, tiendasDeUnidades, tocaElPeriodo } from "./tiendas";

const tiendas = [
  { id: "t-kenku", nombre: "Kenku" },
  { id: "t-oferfy", nombre: "Oferfy" },
  { id: "t-nuvo", nombre: "Nuvo" },
];

describe("tiendasDeUnidades", () => {
  it("devuelve todas las tiendas que coinciden, en el orden de las tiendas", () => {
    assert.deepEqual(tiendasDeUnidades([{ nombre: "OFERFY PAN" }, { nombre: "KENKU" }], tiendas), ["t-kenku", "t-oferfy"]);
  });
  it("una persona sin unidades conocidas no tiene tienda", () => {
    assert.deepEqual(tiendasDeUnidades([{ nombre: "ALGO RARO" }], tiendas), []);
  });
});

describe("temporadas", () => {
  const v = { tiendaId: "t-oferfy", desde: "2026-12-01", hasta: "2026-12-20" };
  it("incluye el primer y el último día", () => {
    assert.equal(enVentana(v, "2026-12-01"), true);
    assert.equal(enVentana(v, "2026-12-20"), true);
    assert.equal(enVentana(v, "2026-11-30"), false);
    assert.equal(enVentana(v, "2026-12-21"), false);
  });
  it("sin fin, sigue", () => {
    assert.equal(enVentana({ tiendaId: "x", desde: DESDE_SIEMPRE, hasta: null }, "2030-01-01"), true);
  });
  it("Olga: Oferfy hasta el 20 y Kenku desde el 21", () => {
    const olga = [v, { tiendaId: "t-kenku", desde: "2026-12-21", hasta: null }];
    assert.deepEqual(tiendasDelDia(olga, "2026-12-20"), ["t-oferfy"]);
    assert.deepEqual(tiendasDelDia(olga, "2026-12-21"), ["t-kenku"]);
    assert.equal(diaEnTienda(olga, "t-oferfy", "2026-12-21"), false);
  });
  it("con dos tiendas a la vez, el día cuenta en las dos", () => {
    const dos = [
      { tiendaId: "t-kenku", desde: DESDE_SIEMPRE, hasta: null },
      { tiendaId: "t-nuvo", desde: DESDE_SIEMPRE, hasta: null },
    ];
    assert.deepEqual(tiendasDelDia(dos, "2026-12-28").sort(), ["t-kenku", "t-nuvo"]);
  });
  it("tocaElPeriodo: una temporada vieja no entra en un periodo posterior", () => {
    assert.equal(tocaElPeriodo([v], "t-oferfy", "2026-12-21", "2027-01-03"), false);
    assert.equal(tocaElPeriodo([v], "t-oferfy", "2026-12-14", "2026-12-27"), true);
  });
});

describe("primer día de la tienda nueva", () => {
  it("si ya trabajó ese día, empieza al siguiente", () => {
    assert.equal(primerDiaDeLaTiendaNueva("2026-12-27", true), "2026-12-28");
    assert.equal(primerDiaDeLaTiendaNueva("2026-12-31", true), "2027-01-01");
  });
  it("si todavía no había trabajado, empieza ese mismo día", () => {
    assert.equal(primerDiaDeLaTiendaNueva("2026-12-27", false), "2026-12-27");
  });
});

describe("planDeTiendas", () => {
  const abierta = (tiendaId: string, desde = DESDE_SIEMPRE) => ({ tiendaId, desde, hasta: null });
  it("cambiar de Oferfy a Kenku cierra una y abre la otra", () => {
    const plan = planDeTiendas([abierta("t-oferfy")], ["t-kenku"], "2026-12-28");
    assert.deepEqual(plan, { cerrar: [{ tiendaId: "t-oferfy", hasta: "2026-12-27" }], quitar: [], abrir: [{ tiendaId: "t-kenku", desde: "2026-12-28" }] });
  });
  it("agregar una tienda no cierra la que ya tenía", () => {
    const plan = planDeTiendas([abierta("t-kenku")], ["t-kenku", "t-nuvo"], "2026-12-28");
    assert.deepEqual(plan, { cerrar: [], quitar: [], abrir: [{ tiendaId: "t-nuvo", desde: "2026-12-28" }] });
  });
  it("sin cambio no hace nada", () => {
    assert.deepEqual(planDeTiendas([abierta("t-kenku")], ["t-kenku"], "2026-12-28"), { cerrar: [], quitar: [], abrir: [] });
  });
  it("una temporada que empezó el mismo día del cambio se borra en vez de quedar al revés", () => {
    const plan = planDeTiendas([abierta("t-kenku", "2026-12-28")], ["t-nuvo"], "2026-12-28");
    assert.deepEqual(plan.quitar, ["t-kenku"]);
    assert.deepEqual(plan.cerrar, []);
  });
  it("hayCambioDeTiendas", () => {
    assert.equal(hayCambioDeTiendas(["a"], ["a"]), false);
    assert.equal(hayCambioDeTiendas(["a"], ["b"]), true);
    assert.equal(hayCambioDeTiendas(["a"], ["a", "b"]), true);
    assert.equal(hayCambioDeTiendas(["a", "b"], ["a"]), true);
  });
});
