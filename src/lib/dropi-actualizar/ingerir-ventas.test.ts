import assert from "node:assert/strict";
import test from "node:test";
import { armarVentas, type MovimientosDropi, type ResumenDropi } from "./ingerir-ventas";

test("ventas: un producto que Dropi devuelve dos veces se guarda y se cuenta una sola", () => {
  const M: MovimientosDropi = {
    clases: ["pedido"],
    usuarios: { "9": "Tienda X" },
    movimientos: { "5": [[1, 0, 2, "2026-11-29T15:00", 100, 9, 1, 8, -2]] },
  };
  const fila = [5, "Crema", "activo", false, "S", 8];
  const R: ResumenDropi = { generado: "2026-11-30T12:00", cabecera: ["id", "nombre", "lista", "privado", "tipo", "stock"], productos: [fila, fila] };
  const v = armarVentas(M, R, "pais-pa");
  assert.equal(v.productos.length, 1);
  assert.equal(v.diarias.length, 1);
  assert.equal(v.diarias[0].pedidas, 2);
  assert.equal(v.dropshippers[0].pedidas, 2);
});
