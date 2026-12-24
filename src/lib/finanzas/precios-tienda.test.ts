import test from "node:test";
import assert from "node:assert/strict";
import { aplicarCambio, fechaDeVigenciaValida, planearCambio, precioVigente, type PrecioVigencia } from "./precios-tienda";

const H: PrecioVigencia[] = [
  { precio: 5, desde: "2026-11-01", por: "Francis" },
  { precio: 4.5, desde: "2026-12-10", por: "Francis" },
];

test("cada pedido toma el precio vigente a su fecha", () => {
  assert.equal(precioVigente(H, "2026-11-01"), 5);
  assert.equal(precioVigente(H, "2026-12-09"), 5);
  assert.equal(precioVigente(H, "2026-12-10"), 4.5);
  assert.equal(precioVigente(H, "2026-12-31"), 4.5);
  assert.equal(precioVigente(H, "2026-10-31"), null, "antes del primer precio no se adivina");
});

test("una rebaja agrega una vigencia y conserva la anterior", () => {
  const c = planearCambio(H, "2026-12-20", 4);
  assert.deepEqual(c, { tipo: "guardar", desde: "2026-12-20", precio: 4 });
  const h = aplicarCambio(H, c, "Francis");
  assert.equal(h.length, 3);
  assert.equal(precioVigente(h, "2026-12-15"), 4.5);
  assert.equal(precioVigente(h, "2026-12-20"), 4);
});

test("en la misma fecha se corrige; sin cambios no se agrega nada", () => {
  assert.deepEqual(planearCambio(H, "2026-12-10", 4.75), { tipo: "guardar", desde: "2026-12-10", precio: 4.75 });
  assert.deepEqual(planearCambio(H, "2026-12-10", 4.5), { tipo: "nada" });
  assert.deepEqual(planearCambio(H, "2026-12-24", 4.5), { tipo: "nada" }, "ya valía eso ese día");
});

test("vaciar: en una fecha con precio quita solo esa vigencia; en otra, deja sin precio desde ahí", () => {
  const borrar = planearCambio(H, "2026-12-10", null);
  assert.deepEqual(borrar, { tipo: "borrar", desde: "2026-12-10" });
  assert.equal(precioVigente(aplicarCambio(H, borrar, null), "2026-12-24"), 5);
  const sin = planearCambio(H, "2026-12-24", null);
  assert.deepEqual(sin, { tipo: "guardar", desde: "2026-12-24", precio: null });
  const h = aplicarCambio(H, sin, "Francis");
  assert.equal(precioVigente(h, "2026-12-23"), 4.5);
  assert.equal(precioVigente(h, "2026-12-24"), null);
  assert.deepEqual(planearCambio([], "2026-12-24", null), { tipo: "nada" });
});

test("el primer precio puede valer desde antes, para los pedidos ya hechos", () => {
  const h: PrecioVigencia[] = [{ precio: 5, desde: "2026-12-24", por: null }];
  assert.equal(planearCambio(h, "2026-11-21", 5).tipo, "guardar");
});

test("fechas de vigencia aceptables", () => {
  assert.equal(fechaDeVigenciaValida("2026-11-21", "2026-12-24"), true);
  assert.equal(fechaDeVigenciaValida("2027-02-01", "2026-12-24"), true);
  assert.equal(fechaDeVigenciaValida("2027-06-01", "2026-12-24"), false);
  assert.equal(fechaDeVigenciaValida("2026-02-30", "2026-12-24"), false);
  assert.equal(fechaDeVigenciaValida("24/12/2026", "2026-12-24"), false);
  assert.equal(fechaDeVigenciaValida("2024-12-31", "2026-12-24"), false);
});
