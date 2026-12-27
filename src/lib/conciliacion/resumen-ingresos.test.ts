import assert from "node:assert/strict";
import { test } from "node:test";
import { resumirIngresos } from "./resumen-ingresos";

test("cada tienda suma sus pedidos por método y se compara con la Reportería", () => {
  const r = resumirIngresos(
    ["Nuvo", "Kenku"],
    [
      { tienda: "Nuvo", metodo: "yappy", cobrado: 29.99 },
      { tienda: "Nuvo", metodo: "cierre", cobrado: 40 },
      { tienda: "Kenku", metodo: "yappy", cobrado: 10 },
    ],
    [
      { estado: "conciliado", monto: 79.99, tienda: null, tipoIngreso: null },
      { estado: "conciliado", monto: 5, tienda: null, tipoIngreso: null },
      { estado: "otro_ingreso", monto: 100, tienda: "Nuvo", tipoIngreso: "Venta externa" },
    ],
    [
      { tienda: "Nuvo", total: 40, entregado: true },
      { tienda: "Nuvo", total: 29.99, entregado: false },
      { tienda: "Kenku", total: 10, entregado: true },
    ],
  );
  const nuvo = r.tiendas[0];
  assert.equal(nuvo.ventas, 69.99);
  assert.equal(nuvo.banco, 169.99);
  assert.equal(nuvo.reporteria, 140);
  assert.equal(nuvo.diferencia, 29.99, "el pago por adelantado que no se ha entregado");
  assert.equal(nuvo.sinEntregar, 29.99);
  assert.equal(r.tiendas[1].diferencia, 0);
  assert.equal(r.sinRepartir, 5, "lo que entró y todavía no es de ningún pedido");
});
