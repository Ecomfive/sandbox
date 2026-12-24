import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { REFERENCIAS_DE_CONTEO } from "./salidas-venta";
import { RESERVA_AL_CONFIRMAR_HABILITADA, STOCK_ACTUALIZADO_DESDE, WMS_ACTIVO_DESDE, conteoVigente, descuentaDesde, estadoWmsDeLista, resumenWmsDeVariantes, textoActualizado, textoWms, textoWmsDeBodega, textoWmsDeVariantes, wmsDeProducto, type BodegaWms, type WmsDeProducto } from "./wms-activo";

const despacho: BodegaWms = { bodegaId: "b1", nombre: "Despacho Plaza 100", ventas: true };
const ancon: BodegaWms = { bodegaId: "b2", nombre: "Oficina Ancón", ventas: false };

test("el WMS de un producto sale de su conteo en una bodega; sin conteo no hay etiqueta", () => {
  assert.equal(wmsDeProducto(undefined, [despacho]), null);
  assert.equal(wmsDeProducto([], [despacho]), null);
  // Un conteo en una bodega que no está entre las propias del país no cuenta.
  assert.equal(wmsDeProducto([{ bodegaId: "b9", dia: "2026-12-24", por: "Dinora Gomez" }], [despacho]), null);
});

test("cuando Dinora cuenta otra bodega, también queda el WMS en esa bodega", () => {
  const w = wmsDeProducto([{ bodegaId: "b2", dia: "2026-12-26", por: "Dinora Gomez" }], [despacho, ancon]);
  assert.deepEqual(w, { bodegaId: "b2", bodega: "Oficina Ancón", ventas: false, activo: false, dia: "2026-12-26", por: "Dinora Gomez", otras: [] });
});

test("con varias bodegas contadas manda la de las tiendas y las demás van aparte, con un solo conteo por bodega", () => {
  const w = wmsDeProducto([{ bodegaId: "b2", dia: "2026-12-24", por: "Dinora Gomez" }, { bodegaId: "b1", dia: "2026-12-25", por: "Gilexi" }, { bodegaId: "b1", dia: "2026-12-26", por: "Gilexi" }], [despacho, ancon]);
  assert.ok(w);
  assert.equal(w?.bodega, "Despacho Plaza 100");
  assert.equal(w?.dia, "2026-12-26");
  assert.deepEqual(w?.otras, [{ bodega: "Oficina Ancón", dia: "2026-12-24", por: "Dinora Gomez" }]);
});

test("los textos dicen qué bodega, cuándo y quién, y si descuenta de verdad, está en prueba o solo lleva el inventario", () => {
  assert.equal(textoActualizado("Despacho Plaza 100", "2026-12-24", "Gilexi"), "Stock actualizado en Despacho Plaza 100: contado el 24 dic 2026 por Gilexi.");
  assert.equal(textoActualizado("Despacho Plaza 100", "2026-12-24", null), "Stock actualizado en Despacho Plaza 100: contado el 24 dic 2026.");
  const activo: WmsDeProducto = { bodegaId: "b1", bodega: "Despacho Plaza 100", ventas: true, activo: true, dia: "2026-12-24", por: "Gilexi", otras: [] };
  assert.match(textoWms(activo), /^WMS activo en Despacho Plaza 100: se contó el 24 dic 2026 por Gilexi\. .*se descuenta solo/);
  assert.match(textoWmsDeBodega(ancon, { bodegaId: "b2", dia: "2026-12-26", por: "Dinora Gomez" }), /^WMS activo en Oficina Ancón: se contó el 26 dic 2026 por Dinora Gomez\. .*lleva el inventario/);
  assert.match(textoWms({ ...activo, otras: [{ bodega: "Oficina Ancón", dia: "2026-12-26", por: "Dinora Gomez" }] }), /También contado en Oficina Ancón \(26 dic 2026 · Dinora Gomez\)\.$/);
});

test("productos con variantes: cuántas están contadas y cómo se filtra la lista", () => {
  const w: WmsDeProducto = { bodegaId: "b1", bodega: "Despacho Plaza 100", ventas: true, activo: true, dia: "2026-12-24", por: null, otras: [] };
  const hijos = [{ wms: w }, { wms: null }, { wms: w }];
  assert.deepEqual(resumenWmsDeVariantes(hijos), { contadas: 2, activas: 2, total: 3 });
  // Contadas pero con el WMS todavía apagado: cuentan como actualizadas, no como activas.
  assert.deepEqual(resumenWmsDeVariantes([{ wms: { ...w, activo: false } }, { wms: null }]), { contadas: 1, activas: 0, total: 2 });
  assert.match(textoWmsDeVariantes({ activas: 2, total: 3 }, "Despacho Plaza 100"), /2 de 3 variantes/);
  assert.match(textoWmsDeVariantes({ activas: 3, total: 3 }, "Despacho Plaza 100"), /las 3 variantes ya se contaron/);
  assert.equal(estadoWmsDeLista({ wms: w, variantes: [] }), "contado");
  assert.equal(estadoWmsDeLista({ wms: null, variantes: [] }), "sin_contar");
  assert.equal(estadoWmsDeLista({ wms: null, variantes: hijos }), "parcial");
  assert.equal(estadoWmsDeLista({ wms: null, variantes: [{ wms: null }, { wms: null }] }), "sin_contar");
  assert.equal(estadoWmsDeLista({ wms: null, variantes: [{ wms: w }, { wms: w }] }), "contado");
});

test("la función de la base cuenta como conteo lo mismo que el código del conciliador", () => {
  const sql = readFileSync("supabase/migrations/1217_wms_contado_por_producto.sql", "utf8");
  for (const ref of REFERENCIAS_DE_CONTEO) assert.ok(sql.includes(`'${ref}'`), `falta «${ref}» en wms_ultimo_conteo`);
  assert.ok(sql.includes("m.origen = 'conteo'"));
  // La marca de «contado» queda aunque el conteo coincida con el sistema: va dentro del bucle de productos, antes de cerrar la cabecera del conteo.
  assert.ok(/on conflict \(sku_maestro_id, bodega_id\) do update set contado_en = now\(\), contado_por = p_usuario;\s+end loop;\s+update wms_conteos set productos/.test(sql));
});

test("un conteo anterior al 24 dic 2026 deja el stock desactualizado y no da etiqueta", () => {
  assert.equal(STOCK_ACTUALIZADO_DESDE, "2026-12-24");
  assert.equal(conteoVigente("2026-12-07"), false);
  assert.equal(conteoVigente("2026-11-20"), false);
  assert.equal(conteoVigente("2026-12-23"), false);
  assert.equal(conteoVigente("2026-12-24"), true);
  assert.equal(conteoVigente("2027-01-05"), true);
  assert.equal(wmsDeProducto([{ bodegaId: "b1", dia: "2026-12-07", por: "Gilexi" }], [despacho]), null);
  const w = wmsDeProducto([{ bodegaId: "b1", dia: "2026-12-07", por: "Gilexi" }, { bodegaId: "b2", dia: "2026-12-24", por: "Dinora Gomez" }], [despacho, ancon]);
  assert.equal(w?.bodega, "Oficina Ancón");
  assert.deepEqual(w?.otras, []);
});

test("el WMS (descuento automático) está apagado hasta confirmar la reportería: ningún conteo lo enciende", () => {
  // Cuando se confirme, se pone la fecha en WMS_ACTIVO_DESDE y esta prueba se cambia a ella.
  assert.equal(WMS_ACTIVO_DESDE, null);
  assert.equal(descuentaDesde("2026-12-24"), false);
  assert.equal(descuentaDesde("2027-06-01"), false);
  const w = wmsDeProducto([{ bodegaId: "b1", dia: "2026-12-26", por: "Gilexi" }], [despacho]);
  assert.equal(w?.activo, false);
});

test("«Reservar al confirmar» está apagado: el botón no se ve y el servidor rechaza encenderlo", () => {
  // Cuando se confirme la reportería se enciende junto con WMS_ACTIVO_DESDE y esta prueba se cambia.
  assert.equal(RESERVA_AL_CONFIRMAR_HABILITADA, false);
  const accion = readFileSync("src/app/(app)/inventario/salidas-venta/actions.ts", "utf8");
  assert.ok(/modo === "activo" && !RESERVA_AL_CONFIRMAR_HABILITADA\) return \{ error/.test(accion), "cambiarModoSalidas debe rechazar «activo» con el interruptor apagado");
  const panel = readFileSync("src/app/(app)/inventario/salidas-venta/panel-salidas.tsx", "utf8");
  assert.ok(/RESERVA_AL_CONFIRMAR_HABILITADA &&/.test(panel), "el botón de activar debe depender del interruptor");
});
