import assert from "node:assert/strict";
import test from "node:test";
import { agruparPorTienda, colorTienda } from "./tiendas-app";

test("la ruta sale agrupada por tienda y cada tienda conserva su orden", () => {
  const p = (id: string, tienda: string | null) => ({ id, tienda });
  const r = agruparPorTienda([p("1", "KENKU"), p("2", "OFERFY"), p("3", null), p("4", "kenku "), p("5", "CALZADOS O."), p("6", "CLICKSI"), p("7", "NUVO"), p("8", "OFERFY")]);
  assert.deepEqual(r.map((g) => [g.tienda, g.pedidos.map((x) => x.id).join("")]), [["OFERFY", "28"], ["KENKU", "14"], ["NUVO", "7"], ["CLICKSI", "6"], ["CALZADOS O.", "5"], ["", "3"]]);
  assert.deepEqual(agruparPorTienda([]), []);
});

test("cada tienda con su color, solo en el espacio principal", () => {
  assert.match(colorTienda("Oferfy", true), /15803d/);
  assert.match(colorTienda("KENKU", true), /1d4ed8/);
  assert.match(colorTienda(" nuvo", true), /bg-black/);
  assert.match(colorTienda("ClickSi", true), /facc15/);
  assert.match(colorTienda("KENKU", false), /bg-primario-suave/);
  assert.match(colorTienda(null, true), /bg-primario-suave/);
});
