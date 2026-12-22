import assert from "node:assert/strict";
import { test } from "node:test";
import { enlaceCompetencia } from "./enlace-competencia";

test("Drop lleva al producto", () => {
  const e = enlaceCompetencia({ plataforma: "drop", pais: "HN", proveedor: "SUPLEM HN", productoId: "6b299c94f4d49a8902e54ae2" })!;
  assert.equal(e.url, "https://app.soydrop.com/dropshipping/product/6b299c94f4d49a8902e54ae2");
  assert.equal(e.alProducto, true);
  // Sin un ID válido, al catálogo.
  assert.deepEqual(enlaceCompetencia({ plataforma: "drop", pais: "HN", proveedor: "x", productoId: "no" }), { url: "https://app.soydrop.com/dropshipping", alProducto: false });
});

test("Dropi lleva a la página del proveedor de ese país", () => {
  assert.equal(enlaceCompetencia({ plataforma: "dropi", pais: "PA", proveedor: " Megabodega ", proveedorId: 132 })!.url, "https://app.dropi.pa/dashboard/provider/132/MEGABODEGA");
  assert.equal(enlaceCompetencia({ plataforma: "dropi", pais: "VE", proveedor: "Global Commerce", proveedorId: 9 })!.url, "https://app.dropi.com.ve/dashboard/provider/9/GLOBAL%20COMMERCE");
  assert.equal(enlaceCompetencia({ plataforma: "dropi", pais: "PA", proveedor: "x", proveedorId: null }), null);
  assert.equal(enlaceCompetencia({ plataforma: "dropi", pais: "HN", proveedor: "x", proveedorId: 1 }), null);
});

test("Effi y Dunamixfy", () => {
  assert.equal(enlaceCompetencia({ plataforma: "effi", pais: "CR", proveedor: "x", proveedorId: 55868 })!.url, "https://effi.com.co/app/articulo_dropshipping?proveedor=55868");
  assert.equal(enlaceCompetencia({ plataforma: "dunamixfy", pais: "CR", proveedor: "x" })!.url, "https://dunamixfy.cr/marketplace");
  assert.equal(enlaceCompetencia({ plataforma: "droplatam", pais: "MX", proveedor: "x" }), null);
});
