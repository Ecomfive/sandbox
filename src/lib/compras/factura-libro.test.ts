import assert from "node:assert/strict";
import { test } from "node:test";
import { clavesConFactura, rutaEsFacturaDeCompra, rutaFacturaEnLibro } from "./factura-libro";

const COMPRA = "11111111-2222-3333-4444-555555555555";

test("la ruta de una factura solo vale dentro de la carpeta de su compra", () => {
  assert.equal(rutaEsFacturaDeCompra(`facturas-compras/${COMPRA}/factura.pdf`, COMPRA), true);
  assert.equal(rutaEsFacturaDeCompra(`facturas-compras/${COMPRA}/../otra/factura.pdf`, COMPRA), false);
  assert.equal(rutaEsFacturaDeCompra(`facturas-compras/${COMPRA}/sub/factura.pdf`, COMPRA), false);
  assert.equal(rutaEsFacturaDeCompra(`facturas-compras/99999999-2222-3333-4444-555555555555/factura.pdf`, COMPRA), false);
  assert.equal(rutaEsFacturaDeCompra(`pagos-finanzas/${COMPRA}/factura.pdf`, COMPRA), false);
  assert.equal(rutaEsFacturaDeCompra(`facturas-compras/${COMPRA}/`, COMPRA), false);
  assert.equal(rutaEsFacturaDeCompra(null, COMPRA), false);
  assert.equal(rutaEsFacturaDeCompra(`facturas-compras/x/factura.pdf`, "x"), false);
});

test("cada marca con factura y con pago da la clave de su línea del libro; las demás no", () => {
  const claves = clavesConFactura([
    { marcaId: "m1", pagoId: "p1", facturaRuta: "facturas-compras/c/f.pdf" },
    { marcaId: "m2", pagoId: "p1", facturaRuta: null },
    { marcaId: "m3", pagoId: null, facturaRuta: "facturas-compras/c/g.pdf" },
  ]);
  assert.deepEqual(claves, [{ clave: "conc-pago:p1:m1", ruta: "facturas-compras/c/f.pdf" }]);
});

test("la copia en el libro es una por movimiento", () => {
  assert.equal(rutaFacturaEnLibro("mov1", "pdf"), "movimientos/mov1/factura-compra.pdf");
});
