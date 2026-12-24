import assert from "node:assert/strict";
import { test } from "node:test";
import { nombreDePais, origenDeLaFila, PAIS_DEL_PANEL, unirOrigen, type FilaConOrigen } from "./origen-seleccion";

const fila = (x: Partial<FilaConOrigen>): FilaConOrigen => ({ id: "1", fuente: "manual", notas: null, tuwinner_clave: null, competencia_clave: null, scraping_producto_id: null, sugerencia_id: null, ...x });

test("el nombre del país sale completo aunque no operemos en él", () => {
  assert.deepEqual(["PA", "MX", "GT", "CO", "EC", "CR"].map(nombreDePais), ["Panamá", "México", "Guatemala", "Colombia", "Ecuador", "Costa Rica"]);
  assert.equal(nombreDePais("XX"), "XX");
  assert.equal(nombreDePais(null), null);
});

test("todo lo elegido se trabaja en Panamá", () => assert.equal(PAIS_DEL_PANEL, "PA"));

test("de dónde vino cada fila, con las notas con las que llega de cada fuente", () => {
  assert.deepEqual(origenDeLaFila(fila({ fuente: "tu_winner", tuwinner_clave: "GT|33465", notas: "Tu Winner: 506 ventas en 7 días · stock 110 · proveedor MANUELA · ID Dropi 33465" })), { pais: "GT", proveedor: "MANUELA" });
  assert.deepEqual(origenDeLaFila(fila({ fuente: "competencia", competencia_clave: "dropi|x", notas: "Competencia en Dropi PA: proveedor Nibresma · stock 188" })), { pais: "PA", proveedor: "Nibresma" });
  assert.deepEqual(origenDeLaFila(fila({ fuente: "scraping_proveedores", notas: "Proveedor HYPER MODA IMPORTACIONES · ID Dropi 84615" })), { pais: null, proveedor: "HYPER MODA IMPORTACIONES" });
  assert.deepEqual(origenDeLaFila(fila({ fuente: "tu_winner", tuwinner_clave: "MX|1", notas: "Tu Winner: 5 ventas · proveedor — · ID Dropi 1" })), { pais: "MX", proveedor: null });
  assert.deepEqual(origenDeLaFila(fila({ notas: "una nota cualquiera" })), { pais: null, proveedor: null });
});

test("lo que dice la fuente manda sobre la fila", () => {
  assert.deepEqual(unirOrigen({ pais: "mx", proveedor: "HYPER" }, { pais: null, proveedor: "Viejo" }), { pais: "MX", proveedor: "HYPER" });
  assert.deepEqual(unirOrigen(undefined, { pais: "GT", proveedor: "MANUELA" }), { pais: "GT", proveedor: "MANUELA" });
  assert.deepEqual(unirOrigen({ pais: "GT", proveedor: null }, { pais: "GT", proveedor: "MANUELA" }), { pais: "GT", proveedor: "MANUELA" });
});
