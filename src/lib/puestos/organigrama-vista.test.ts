import { test } from "node:test";
import assert from "node:assert/strict";
import { armarArbol } from "./organigrama";
import { bloquesDeRaiz, coincide, colorArea, columnasPorArea, puestosEnRama } from "./organigrama-vista";

const p = (id: string, area: string, reportaA: string | null = null) => ({ id, nombre: id, area, reportaA, plazas: 1, activo: true });

test("los puestos bajo la raíz van en una columna por área, en el orden de las áreas", () => {
  const [raiz] = armarArbol([p("dir", "Dirección"), p("mkt", "Marketing", "dir"), p("cm", "Dirección", "dir"), p("cfo", "Administración y Finanzas", "dir"), p("af", "Administración y Finanzas", "cfo")]);
  const columnas = columnasPorArea(raiz.hijos);
  assert.deepEqual(columnas.map((c) => c.area), ["Dirección", "Marketing", "Administración y Finanzas"]);
  assert.equal(puestosEnRama(columnas[2].nodos[0]), 2);
  assert.equal(puestosEnRama(raiz), 5);
});

test("un área que no está en la lista va al final", () => {
  const [raiz] = armarArbol([p("dir", "Dirección"), p("x", "Otra", "dir"), p("v", "Ventas", "dir")]);
  assert.deepEqual(columnasPorArea(raiz.hijos).map((c) => c.area), ["Ventas", "Otra"]);
});

test("busca por puesto, área o persona, sin tildes", () => {
  const puesto = { nombre: "Gestión de IDs", area: "Operaciones", ocupantes: [{ nombre: "Nicol Muñoz", email: "n@x.com" }] };
  assert.ok(coincide(puesto, "gestion"));
  assert.ok(coincide(puesto, "MUNOZ"));
  assert.ok(coincide(puesto, "operaciones"));
  assert.ok(!coincide(puesto, "compras"));
  assert.ok(!coincide(puesto, "  "));
});

test("cada área tiene su color y una desconocida cae en gris", () => {
  assert.match(colorArea("Ventas"), /azul/);
  assert.match(colorArea("Tecnología"), /primario/);
  assert.equal(colorArea("Nueva"), "bg-muted text-foreground");
});

test("lo que cuelga de la raíz se separa en equipo central y países, cada país con sus puestos locales", () => {
  const q = (id: string, area: string, reportaA: string | null, pais: string | null) => ({ ...p(id, area, reportaA), pais });
  const [raiz] = armarArbol([
    q("dir", "Dirección", null, null),
    q("cfo", "Administración y Finanzas", "dir", null),
    q("cm-cr", "Dirección", "dir", "CR"),
    q("cm-pa", "Dirección", "dir", "PA"),
    q("despacho", "Logística", "cm-pa", "PA"),
  ]);
  const { central, paises } = bloquesDeRaiz(raiz.hijos);
  assert.deepEqual(central.map((n) => n.puesto.id), ["cfo"]);
  assert.deepEqual(paises.map((x) => [x.codigo, x.nombre, x.nodos.map((n) => n.puesto.id)]), [["PA", "Panamá", ["cm-pa"]], ["CR", "Costa Rica", ["cm-cr"]]]);
  assert.equal(puestosEnRama(paises[0].nodos[0]), 2);
});
