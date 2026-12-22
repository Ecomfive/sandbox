import assert from "node:assert/strict";
import { test } from "node:test";
import { avisoDeCorreccion, esAvisoDeCorreccion, revisarCorreccion } from "./recepcion-correccion";

const base = { pedida: 100, recibida: 1000, danadas: 0, motivo: "Se escribió 1000 en vez de 100" };

/** El texto del error de una revisión, o null si salió bien. */
const error = (r: ReturnType<typeof revisarCorreccion>): string | null => ("error" in r ? r.error : null);

test("una cantidad que cuadra con lo pedido se acepta sin pedir motivo de diferencia", () => {
  assert.deepEqual(revisarCorreccion({ ...base, nueva: "100" }), { cantidad: 100, diferencia: 0, delta: -900, motivo: "Se escribió 1000 en vez de 100", motivoDif: null, nota: null });
});

test("si no cuadra con lo pedido, pide por qué, y solo uno de los motivos que valen", () => {
  assert.match(error(revisarCorreccion({ ...base, nueva: 90 })) ?? "", /Elige por qué no cuadra/);
  assert.match(error(revisarCorreccion({ ...base, nueva: 90, motivoDif: "de_mas" })) ?? "", /Elige por qué no cuadra/);
  const r = revisarCorreccion({ ...base, nueva: 90, motivoDif: "faltante" });
  assert.deepEqual(r, { cantidad: 90, diferencia: -10, delta: -910, motivo: "Se escribió 1000 en vez de 100", motivoDif: "faltante", nota: null });
});

test("un producto cambiado necesita su nota", () => {
  assert.match(error(revisarCorreccion({ ...base, nueva: 90, motivoDif: "cambiado" })) ?? "", /qué llegó en su lugar/);
  const r = revisarCorreccion({ ...base, nueva: 90, motivoDif: "cambiado", nota: " Otro   color " });
  assert.ok(!("error" in r) && r.motivoDif === "cambiado" && r.nota === "Otro color");
});

test("rechaza la misma cantidad, las inválidas y las que dejan menos que las dañadas registradas", () => {
  assert.equal(error(revisarCorreccion({ ...base, nueva: 1000 })), "Esa ya es la cantidad recibida.");
  for (const mala of ["", "abc", -1, 1.5, 2_000_000, null]) assert.equal(error(revisarCorreccion({ ...base, nueva: mala })), "La cantidad no es válida.");
  assert.match(error(revisarCorreccion({ ...base, danadas: 30, nueva: 20, motivoDif: "faltante" })) ?? "", /30 dañadas/);
});

test("exige el motivo de la corrección", () => {
  assert.equal(error(revisarCorreccion({ ...base, motivo: "  ", nueva: 100 })), "Escribe por qué se corrige lo recibido.");
  assert.equal(error(revisarCorreccion({ ...base, motivo: "ab", nueva: 100 })), "Escribe por qué se corrige lo recibido.");
});

test("sube la cantidad cuando faltaba", () => {
  const r = revisarCorreccion({ pedida: 100, recibida: 80, danadas: 0, motivo: "Se contó mal", nueva: 100 });
  assert.ok(!("error" in r) && r.diferencia === 0 && r.delta === 20);
});

const d = { quien: "Dinora Gomez", compra: "ECOM01-0576", producto: "COLAG/NEOCELL · Colágeno Neocell 20 oz", antes: 1000, despues: 100, bodega: "Despacho Plaza 100", motivo: "Se escribió 1000 en vez de 100", sinInventario: false };

test("el título del aviso se reconoce y dice compra y producto", () => {
  const a = avisoDeCorreccion(d);
  assert.equal(esAvisoDeCorreccion(a.titulo), true);
  assert.equal(a.titulo, "Recepción corregida · ECOM01-0576 · COLAG/NEOCELL");
  assert.equal(esAvisoDeCorreccion("Llega a puerto: 3 compras"), false);
});

test("el texto del aviso dice quién, de cuánto a cuánto, qué pasa en el inventario y por qué", () => {
  const t = avisoDeCorreccion(d).texto;
  assert.ok(t.includes("Dinora Gomez cambió lo recibido"));
  assert.ok(t.includes(`de ${(1000).toLocaleString("es-PA")} a 100 u.`));
  assert.ok(t.includes("El inventario de Despacho Plaza 100 baja 900 u."));
  assert.ok(t.includes("Motivo: Se escribió 1000 en vez de 100"));
});

test("una línea ya contada dice que no se tocó el inventario, y sube cuando la cantidad sube", () => {
  assert.ok(avisoDeCorreccion({ ...d, sinInventario: true }).texto.includes("No se tocó el inventario"));
  assert.ok(avisoDeCorreccion({ ...d, antes: 80, despues: 100 }).texto.includes("sube 20 u."));
});
