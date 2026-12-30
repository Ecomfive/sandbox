import assert from "node:assert/strict";
import test from "node:test";
import { consultaDia } from "../../components/repartidor/consulta-dia";
import { cuentaDeFicha, fichaElegida, fichasDe, tituloFicha } from "./fichas-cuenta";

const DEIMIBEL = ["DEIMIBEL CIUDAD", "DEIMIBEL", "DEIMIBEL ZONA 5"];
const cuenta = { id: "1", usuarioId: "u", courier: "DEIMIBEL CIUDAD", couriers: DEIMIBEL, nombre: "Deimibel" };

test("cada carga se llama por lo que la distingue", () => {
  assert.equal(tituloFicha("DEIMIBEL CIUDAD", DEIMIBEL), "Ciudad");
  assert.equal(tituloFicha("Deimibel  Zona 5", DEIMIBEL), "Zona 5");
  assert.equal(tituloFicha("DEIMIBEL", DEIMIBEL), "General");
});

test("una ficha por carga con pedidos, con su propio cierre; la fila CIERRE no es un pedido", () => {
  const filas = [{ courier: "DEIMIBEL ZONA 5", numero: "1" }, { courier: "Deimibel   Ciudad", numero: "2" }, { courier: "DEIMIBEL CIUDAD", numero: "3" }, { courier: "DEIMIBEL CIUDAD", numero: "CIERRE" }, { courier: "JULY CALLE", numero: "4" }];
  assert.deepEqual(
    fichasDe(DEIMIBEL, filas, [{ courier: "DEIMIBEL ZONA 5", estado: "enviado" }]).map((f) => [f.titulo, f.pedidos, f.cierre]),
    [["Ciudad", 2, null], ["Zona 5", 1, "enviado"]],
  );
  assert.deepEqual(fichasDe(["JULY CALLE"], filas), []);
});

test("se mira la ficha pedida solo si es suya; si no, la primera", () => {
  const fichas = fichasDe(DEIMIBEL, [{ courier: "DEIMIBEL ZONA 5" }, { courier: "DEIMIBEL CIUDAD" }]);
  assert.equal(fichaElegida(fichas, "DEIMIBEL ZONA 5")?.titulo, "Zona 5");
  assert.equal(fichaElegida(fichas, "JULY CALLE")?.titulo, "Ciudad");
  assert.equal(fichaElegida([], "DEIMIBEL ZONA 5"), null);
});

test("la cuenta puesta en una ficha solo ve esa carga y nunca la de otro", () => {
  const z = cuentaDeFicha(cuenta, "deimibel zona 5");
  assert.deepEqual([z.courier, z.couriers], ["DEIMIBEL ZONA 5", ["DEIMIBEL ZONA 5"]]);
  assert.equal(cuentaDeFicha(cuenta, "JULY CALLE"), cuenta);
});

test("los enlaces llevan el día y la ficha", () => {
  assert.equal(consultaDia("2026-12-30", "2026-12-30"), "");
  assert.equal(consultaDia("2026-12-29", "2026-12-30", "DEIMIBEL ZONA 5"), "?dia=2026-12-29&ficha=DEIMIBEL%20ZONA%205");
});
