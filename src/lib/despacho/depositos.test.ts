import assert from "node:assert/strict";
import { test } from "node:test";
import { carpetaDepositos, enRuta, nombreDeposito, ultimasFotos } from "./depositos";

test("cada carga guarda sus depósitos en su propia carpeta", () => {
  assert.equal(enRuta("DEIMIBEL ZONA 5"), "deimibel-zona-5");
  assert.equal(enRuta("Yoselyn Viaña"), "yoselyn-viana");
  assert.equal(carpetaDepositos("abc", "2027-01-04", "DEIMIBEL CIUDAD"), "cierres/abc/2027-01-04/deimibel-ciudad");
});

test("cuenta la foto más nueva de cada tienda, y si vale para las dos", () => {
  const r = ultimasFotos([nombreDeposito("Oferfy", false, 1767000000000, "jpg"), nombreDeposito("Oferfy", true, 1767000009000, "jpg"), nombreDeposito("Nuvo", false, 1767000001000, "png"), "otra-cosa.jpg", ".emptyFolderPlaceholder"]);
  assert.deepEqual(r.get("oferfy"), { nombre: "oferfy.junto.1767000009000.jpg", junto: true });
  assert.deepEqual(r.get("nuvo"), { nombre: "nuvo.solo.1767000001000.png", junto: false });
  assert.equal(r.size, 2);
});
