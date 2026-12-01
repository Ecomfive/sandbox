import { test } from "node:test";
import assert from "node:assert/strict";
import { armarAvisoNovedades, claveNovedad, leerNotaGestion, lineaNovedad, motivoNovedad, textoNovedad, VISTA_NOVEDAD_SERVIENTREGA } from "./novedades-servientrega";
import { VISTAS_ATC } from "./gestion-atc";

const g = { guia: "7224161722", estado: "TELEFONO INCORRECTO O APAGADO", ultimo_motivo: "TELEFONO INCORRECTO O APAGADO", fecha_estado: "2026-12-01", visitas_sin_entregar: 1 };

test("la clave cambia con otro día u otro estado, no con los espacios", () => {
  assert.equal(claveNovedad(g), "2026-12-01|TELEFONO INCORRECTO O APAGADO");
  assert.equal(claveNovedad({ ...g, estado: " TELEFONO  INCORRECTO O APAGADO " }), claveNovedad(g));
  assert.notEqual(claveNovedad({ ...g, fecha_estado: "2026-12-02" }), claveNovedad(g));
  assert.notEqual(claveNovedad({ ...g, estado: "NO HAY QUIEN RECIBA EN DOMICILIO" }), claveNovedad(g));
});

test("el texto usa el motivo completo y las visitas", () => {
  assert.equal(motivoNovedad({ estado: "NO ASIGNADO A RUTA TRAYECTO ESPECIAL DE", ultimo_motivo: "NO ASIGNADO A RUTA TRAYECTO ESPECIAL DE ENTREGA" }), "NO ASIGNADO A RUTA TRAYECTO ESPECIAL DE ENTREGA");
  assert.equal(motivoNovedad({ estado: null, ultimo_motivo: null }), "Novedad sin detalle");
  assert.equal(textoNovedad(g), "TELEFONO INCORRECTO O APAGADO · 1 visita sin entregar");
  assert.equal(textoNovedad({ ...g, visitas_sin_entregar: 3 }), "TELEFONO INCORRECTO O APAGADO · 3 visitas sin entregar");
  assert.equal(textoNovedad({ ...g, visitas_sin_entregar: 0 }), "TELEFONO INCORRECTO O APAGADO");
  assert.match(lineaNovedad(g), /^Novedad de Servientrega \(guía 7224161722\): TELEFONO/);
});

test("gestionar pide qué se hizo", () => {
  assert.ok("error" in leerNotaGestion(""));
  assert.ok("error" in leerNotaGestion("ok"));
  assert.deepEqual(leerNotaGestion("  hablé con el   cliente "), { nota: "hablé con el cliente" });
});

test("un aviso por tienda: con un pedido abre su ficha, con varios la vista", () => {
  const tienda = { id: "t1", nombre: "Kenku" };
  const uno = armarAvisoNovedades(tienda, [{ ordenId: "o1", numero: "#1234", motivo: "TELEFONO INCORRECTO O APAGADO" }]);
  assert.equal(uno.titulo, "Novedad de Servientrega: pedido #1234 · Kenku");
  assert.equal(uno.href, "/tienda-pedidos?tienda=t1&pedido=o1");
  const varios = armarAvisoNovedades(tienda, [
    { ordenId: "o1", numero: "#1", motivo: "A" },
    { ordenId: "o2", numero: "#2", motivo: "B" },
  ]);
  assert.equal(varios.titulo, "Novedad de Servientrega: 2 pedidos · Kenku");
  assert.equal(varios.href, `/tienda-pedidos?tienda=t1&vista=${VISTA_NOVEDAD_SERVIENTREGA}`);
  assert.match(varios.texto, /^#1: A · #2: B\./);
  const muchos = armarAvisoNovedades(tienda, Array.from({ length: 40 }, (_, i) => ({ ordenId: `o${i}`, numero: `#${1000 + i}`, motivo: "NO ASIGNADO A RUTA POR PROGRAMACION CON DESTINATA" })));
  assert.ok(muchos.texto.length <= 500);
  assert.match(muchos.texto, /y \d+ más/);
});

test("la vista lista los pedidos abiertos con la novedad sin gestionar", () => {
  const v = VISTAS_ATC.find((x) => x.id === VISTA_NOVEDAD_SERVIENTREGA)!;
  assert.ok(v);
  assert.equal(v.incluye({ estado: "en_camino", creado: "", novedadServientrega: "TELEFONO INCORRECTO O APAGADO" }, 0), true);
  assert.equal(v.incluye({ estado: "en_camino", creado: "", novedadServientrega: null }, 0), false);
  assert.equal(v.incluye({ estado: "entregado", creado: "", novedadServientrega: "X" }, 0), false);
});
