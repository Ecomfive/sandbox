import assert from "node:assert/strict";
import { test } from "node:test";
import { calcularResumen, type CompetidorParaResumen, type ProductoParaResumen } from "./resumen-productos";

const comp = (paisId: string, proveedor: string, nombre: string, plataforma: CompetidorParaResumen["plataforma"] = "dropi"): CompetidorParaResumen => ({ plataforma, paisId, proveedor, nombre, huella: null });
const prod = (id: string, nombre: string, palabrasClave: string | null): ProductoParaResumen => ({ id, nombre, palabrasClave, huella: null });

test("cuenta iguales y parecidos por país, con sus proveedores", () => {
  const r = calcularResumen(
    [prod("a", "Flex-a Magnesio", "flex-a, flexa -tape")],
    [
      comp("pa", "Almafit", "Flex-a Magnesio", "drop"),
      comp("pa", "Nibresma", "Flexa Colageno Hidrolizado", "drop"),
      comp("cr", "Otro", "Flexa tape cinta"),
      comp("pa", "Cualquiera", "Shampoo"),
    ],
  );
  const pa = r.get("a")!.find((x) => x.paisId === "pa")!;
  assert.equal(pa.mismos, 1);
  assert.equal(pa.parecidos, 1);
  assert.deepEqual(pa.plataformas, ["drop"]);
  // Los que venden «el mismo» van primero.
  assert.deepEqual(pa.proveedores, ["Almafit", "Nibresma"]);
  // La palabra «tape» se excluye: nada en Costa Rica.
  assert.equal(r.get("a")!.some((x) => x.paisId === "cr"), false);
});

test("sin palabra clave o sin coincidencias, el producto no aparece", () => {
  const r = calcularResumen([prod("a", "Flex-a", null), prod("b", "Ceylon", "ceylon")], [comp("pa", "X", "Flex-a")]);
  assert.equal(r.size, 0);
});

test("limita los proveedores a 5 sin repetirlos", () => {
  const competidores = ["A", "B", "C", "D", "E", "F", "A"].map((n, i) => comp("pa", n, `Maca Peruana ${i}`));
  const r = calcularResumen([prod("a", "Maca", "maca")], competidores);
  const pa = r.get("a")![0];
  assert.equal(pa.parecidos, 7);
  assert.equal(pa.proveedores.length, 5);
  assert.equal(new Set(pa.proveedores).size, 5);
});
