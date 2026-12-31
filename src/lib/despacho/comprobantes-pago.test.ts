import assert from "node:assert/strict";
import test from "node:test";
import { comprobantesPago, rutaComprobantePago } from "./comprobantes-pago";

const ID = "01a2147b-64e9-7b2b-9861-d53d11439d80";

test("los comprobantes del pago semanal: solo los del almacén de pagos", () => {
  const ruta = rutaComprobantePago(ID, "2026-12-31", ID, "jpg");
  assert.deepEqual(comprobantesPago([{ ruta, nombre: "yappy.jpg", por: "Despacho", en: "2027-01-07T15:00:00Z" }]), [{ ruta, nombre: "yappy.jpg", por: "Despacho", en: "2027-01-07T15:00:00Z" }]);
  assert.equal(comprobantesPago([{ ruta, nombre: "" }])[0].nombre, "Comprobante");
  // Una ruta de otro lado (la foto de un pedido, un recibo, una carpeta de más arriba) no se abre desde aquí.
  assert.deepEqual(comprobantesPago([{ ruta: "13632491880/foto.jpg" }, { ruta: `pagos-semana/${ID}/2026-12-31/../../x.jpg` }, null, "x", { nombre: "sin ruta" }]), []);
  assert.deepEqual(comprobantesPago(undefined), []);
});
