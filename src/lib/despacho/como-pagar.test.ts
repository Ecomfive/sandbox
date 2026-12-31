import assert from "node:assert/strict";
import test from "node:test";
import { CUENTAS_BASE, CUENTA_ESPACIO_NUEVO, GRUPOS_PAGO, avisoDe, cuentasDeInicio, grupoDeTienda, leerCuenta, opcionesDePago, textoParaCompartir, tiendasDeConsulta } from "./como-pagar";
import { leerConsultaComoPagar } from "./como-pagar-pagina";
import { esNotaParaEntrega, formasDelPedido, formasEnTexto } from "./panel-repartidor";

test("Cómo pagar: cada tienda con su cuenta", () => {
  assert.equal(grupoDeTienda("OFERFY"), "oferfy_kenku");
  assert.equal(grupoDeTienda("kenku"), "oferfy_kenku");
  assert.equal(grupoDeTienda("NUVO"), "nuvo");
  assert.equal(grupoDeTienda("CLICKSI"), "clicksi");
  assert.equal(grupoDeTienda(null), "oferfy_kenku");
  assert.equal(CUENTAS_BASE.nuvo.yappy, false);
  assert.equal(avisoDe(CUENTAS_BASE.nuvo), "¿El cliente no tiene BAC? Pídele que haga ACH Express.");
  assert.equal(avisoDe(CUENTAS_BASE.oferfy_kenku), "¿El cliente no tiene Banco General? Pídele que haga ACH Express.");
  assert.equal(avisoDe({ banco: null, aviso: null }), null);
  assert.equal(avisoDe({ banco: "BAC", aviso: "  Otro aviso " }), "Otro aviso");
});

test("Cómo pagar: desde un pedido sale solo su tienda; desde el menú, todas", () => {
  const cuentas = GRUPOS_PAGO.map((g) => CUENTAS_BASE[g]);
  assert.deepEqual(opcionesDePago(cuentas, null).map((o) => o.titulo), ["Oferfy", "Kenku", "Nuvo", "ClickSi"]);
  const de = (t: string, g: string) => opcionesDePago(cuentas, leerConsultaComoPagar({ t, g, volver: "/repartidor/pedido/1" }, "/repartidor").delPedido).map((o) => `${o.titulo}:${o.grupo}`);
  assert.deepEqual(de("NUVO", "nuvo"), ["Nuvo:nuvo"]);
  assert.deepEqual(de("KENKU", "oferfy_kenku"), ["Kenku:oferfy_kenku"]);
  assert.deepEqual(de("NUVO,KENKU", "nuvo"), ["Kenku:oferfy_kenku", "Nuvo:nuvo"]);
  assert.deepEqual(de("CALZADOS O.", "oferfy_kenku"), ["Oferfy y Kenku:oferfy_kenku"]);
  assert.deepEqual(tiendasDeConsulta("<script>"), []);
  assert.equal(leerConsultaComoPagar({}, "/repartidor").delPedido, null);
  assert.equal(leerConsultaComoPagar({ volver: "https://otro.com" }, "/repartidor").volver, null);
  // En otro espacio hay una sola cuenta: esa, venga de donde venga.
  assert.deepEqual(opcionesDePago([CUENTA_ESPACIO_NUEVO], { tiendas: ["NUVO"], grupo: "nuvo" }).map((o) => o.titulo), ["Tu tienda"]);
});

test("Cómo pagar: el texto para WhatsApp", () => {
  const t = textoParaCompartir(CUENTAS_BASE.oferfy_kenku);
  assert.match(t, /Yappy: @oceansecommerce/);
  assert.match(t, /Cuenta: 04-03-97-403755-4/);
  assert.match(t, /ACH Express/);
  const n = textoParaCompartir(CUENTAS_BASE.nuvo);
  assert.doesNotMatch(n, /• Yappy/);
  assert.match(n, /no cobra por Yappy/);
});

test("Cómo pagar: lo que edita Administración se limpia", () => {
  const c = leerCuenta("clicksi", { nombre: "  ClickSi  ", yappy: false, numero: " 123 ", banco: "", aviso: null });
  assert.equal(c.nombre, "ClickSi");
  assert.equal(c.yappy, false);
  assert.equal(c.numero, "123");
  assert.equal(c.banco, null);
  assert.deepEqual(leerCuenta("nuvo", null), CUENTAS_BASE.nuvo);
});

test("Cómo pagar en un espacio nuevo: nunca sale una cuenta del Espacio 1", () => {
  assert.deepEqual(cuentasDeInicio(true), CUENTAS_BASE);
  const nuevas = cuentasDeInicio(false);
  for (const g of GRUPOS_PAGO) {
    const c = nuevas[g];
    assert.deepEqual([c.yappyUsuario, c.qrRuta, c.banco, c.numero, c.titular], [null, null, null, null, null], g);
  }
  // Un formulario con el nombre vacío vuelve al nombre neutro, no al de una tienda del Espacio 1.
  assert.equal(leerCuenta("oferfy_kenku", { nombre: "" }, CUENTA_ESPACIO_NUEVO).nombre, "Tu tienda");
});

test("formas de pago: Nuvo sin Yappy, MiPOS solo con punto de venta y nunca en ClickSi", () => {
  assert.deepEqual(formasDelPedido("OFERFY", { yappy: true, usaMipos: false }), ["efectivo", "yappy", "transferencia"]);
  assert.deepEqual(formasDelPedido("OFERFY", { yappy: true, usaMipos: true }), ["efectivo", "yappy", "mipos", "transferencia"]);
  assert.deepEqual(formasDelPedido("NUVO", { yappy: false, usaMipos: true }), ["efectivo", "mipos", "transferencia"]);
  assert.deepEqual(formasDelPedido("CLICKSI", { yappy: true, usaMipos: true }), ["efectivo", "yappy", "transferencia"]);
  assert.equal(formasEnTexto(["efectivo", "yappy", "transferencia"]), "efectivo, Yappy o transferencia");
});

test("notas: el repartidor ve solo las de la entrega", () => {
  assert.equal(esNotaParaEntrega("Levantó la espera en Shopify: revisó que la zona está bien", "María"), false);
  assert.equal(esNotaParaEntrega("Confirmado con el cliente · zona CIUDAD", "Ana"), false);
  assert.equal(esNotaParaEntrega("Cualquier cosa", "Sistema (pedido nuevo)"), false);
  assert.equal(esNotaParaEntrega("Novedad: el cliente lo quiere después de las 4", "Ana"), true);
  assert.equal(esNotaParaEntrega("Horario de recepción: De 9am a 12pm", "Ana"), true);
  assert.equal(esNotaParaEntrega("  ", "Ana"), false);
});

test("cambios, retiros y complementos se reconocen por su forma de pago", async () => {
  const { tipoReparto, instruccionesReparto } = await import("./panel-repartidor");
  assert.equal(tipoReparto("CAMBIO"), "CAMBIO");
  assert.equal(tipoReparto("Retiro"), "RETIRO");
  assert.equal(tipoReparto("COMPLEMENTO"), "COMPLEMENTO");
  assert.equal(tipoReparto("EFECTIVO"), null);
  assert.equal(tipoReparto(null), null);
  assert.equal(instruccionesReparto("CAMBIO: Retirar: talla M · Entregar: talla L"), "Retirar: talla M · Entregar: talla L");
  assert.equal(instruccionesReparto(""), null);
});
