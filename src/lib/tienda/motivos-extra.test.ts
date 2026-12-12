import assert from "node:assert/strict";
import test from "node:test";
import { MOTIVOS_ANULACION, planAtc } from "./gestion-atc";
import { GRUPO_OTROS_MOTIVOS, MAX_ETIQUETA_MOTIVO, detectarMotivos, esMotivoDeShopify, motivosCon, normalizarMotivoNuevo, unirMotivosExtra } from "./motivos-extra";

test("normalizarMotivoNuevo: mayúsculas, sin tildes, con guiones y siempre con «MOT-»", () => {
  assert.deepEqual(normalizarMotivoNuevo("cliente ya compró"), { etiqueta: "MOT-CLIENTE-YA-COMPRO" });
  assert.deepEqual(normalizarMotivoNuevo("  Pedido   duplicado!! "), { etiqueta: "MOT-PEDIDO-DUPLICADO" });
  // Si ya trae el «MOT-» no se repite.
  assert.deepEqual(normalizarMotivoNuevo("MOT-CLIENTE-VIAJA"), { etiqueta: "MOT-CLIENTE-VIAJA" });
  assert.deepEqual(normalizarMotivoNuevo("mot cliente viaja"), { etiqueta: "MOT-CLIENTE-VIAJA" });
});

test("normalizarMotivoNuevo: rechaza lo vacío, lo muy corto y lo que no cabe", () => {
  assert.ok("error" in normalizarMotivoNuevo(""));
  assert.ok("error" in normalizarMotivoNuevo("ab"));
  assert.ok("error" in normalizarMotivoNuevo("!!!"));
  assert.ok("error" in normalizarMotivoNuevo(null));
  const largo = normalizarMotivoNuevo("el cliente dijo que ya lo compro en otra tienda mas barata");
  assert.ok("error" in largo);
  const justo = normalizarMotivoNuevo("a".repeat(MAX_ETIQUETA_MOTIVO - 4));
  assert.ok("etiqueta" in justo && justo.etiqueta.length === MAX_ETIQUETA_MOTIVO);
});

test("esMotivoDeShopify: solo etiquetas «MOT-…» razonables", () => {
  assert.equal(esMotivoDeShopify("MOT-CLIENTE-VIAJA"), true);
  assert.equal(esMotivoDeShopify(" mot-Cliente viaja "), true);
  assert.equal(esMotivoDeShopify("MOT-"), false);
  assert.equal(esMotivoDeShopify("MOTIVO-X"), false);
  assert.equal(esMotivoDeShopify("CONFIRMADO"), false);
  assert.equal(esMotivoDeShopify("MOT-A,B"), false);
  assert.equal(esMotivoDeShopify(`MOT-${"X".repeat(40)}`), false);
});

test("detectarMotivos: las etiquetas MOT-… de Shopify que no son del manual, una vez cada una", () => {
  const r = detectarMotivos([
    ["CONFIRMADO", "MOT-CLIENTE-DUPLICA", "CIUDAD"],
    ["MOT-CLIENTE-VIAJA", "ANULADO/VERIFICADO"],
    ["mot-cliente-viaja"],
    ["MOT-YA-COMPRO-AFUERA"],
    ["Pendiente"],
  ]);
  assert.deepEqual(r, ["MOT-CLIENTE-VIAJA", "MOT-YA-COMPRO-AFUERA"]);
});

test("unirMotivosExtra: manda el creado aquí y no repite ni los del manual", () => {
  const r = unirMotivosExtra(
    [
      { etiqueta: "MOT-CLIENTE-VIAJA", cuando: "El cliente está de viaje", origen: "sistema", por: "Ana" },
      { etiqueta: "MOT-CLIENTE-DUPLICA", cuando: "ya es del manual", origen: "sistema" },
    ],
    ["MOT-CLIENTE-VIAJA", "MOT-OTRO"],
  );
  assert.deepEqual(
    r.map((m) => [m.etiqueta, m.origen]),
    [
      ["MOT-CLIENTE-VIAJA", "sistema"],
      ["MOT-OTRO", "shopify"],
    ],
  );
  assert.equal(r[0].cuando, "El cliente está de viaje");
});

test("motivosCon: los del manual primero y los extra bajo «Otros motivos»", () => {
  const todos = motivosCon([{ etiqueta: "MOT-CLIENTE-VIAJA", cuando: "El cliente está de viaje", origen: "sistema" }, { etiqueta: "MOT-OTRO", cuando: "", origen: "shopify" }]);
  assert.equal(todos.length, MOTIVOS_ANULACION.length + 2);
  assert.deepEqual(todos.slice(0, MOTIVOS_ANULACION.length), MOTIVOS_ANULACION);
  const extra = todos.slice(MOTIVOS_ANULACION.length);
  assert.ok(extra.every((m) => m.pregunta === GRUPO_OTROS_MOTIVOS));
  assert.equal(extra[1].cuando, "Etiqueta puesta en Shopify");
});

test("planAtc: cancelar con un motivo extra lo deja en el pedido; sin la lista, no se acepta", () => {
  const extras = motivosCon([{ etiqueta: "MOT-CLIENTE-VIAJA", cuando: "El cliente está de viaje", origen: "sistema" }]);
  const con = planAtc("anular", ["CIUDAD", "CONFIRMADO", "chatbot"], { motivo: "MOT-CLIENTE-VIAJA", codigoPais: "PA", tienda: "Kenku", motivos: extras });
  assert.ok(!("error" in con));
  if (!("error" in con)) {
    assert.ok(con.agregar.includes("MOT-CLIENTE-VIAJA"));
    assert.ok(con.agregar.includes("ANULADO/VERIFICADO"));
    assert.ok(con.quitar.includes("CONFIRMADO"));
  }
  const sin = planAtc("anular", ["CIUDAD"], { motivo: "MOT-CLIENTE-VIAJA", codigoPais: "PA", tienda: "Kenku" });
  assert.ok("error" in sin);
  // Mayúsculas distintas: se acepta y se pone como está en la lista.
  const otra = planAtc("anular", ["CIUDAD"], { motivo: "mot-cliente-viaja", codigoPais: "PA", tienda: "Kenku", motivos: extras });
  assert.ok(!("error" in otra));
  if (!("error" in otra)) assert.ok(otra.agregar.includes("MOT-CLIENTE-VIAJA"));
});
