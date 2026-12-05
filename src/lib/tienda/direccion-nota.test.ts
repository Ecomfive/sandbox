import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_DIRECCION_EN_NOTA, direccionParaNota, esLineaDeCambioDireccion, lineaCambioDireccion, notaConCambioDeDireccion } from "./direccion-nota";

// Las direcciones que las asesoras de Kenku escribieron a mano en la nota (pedidos #1840, #1478, #1491, #2121 y #1987).
const EJEMPLOS = [
  "Ph Times Square Center Diagonal al Town Center Av costa del Sol Costa del este Panamá",
  "Bar la reina Vía querebalo",
  "Chitre Herrera brisas del sur Casa berjas blanca 44",
  "Policlinica de Betania",
  "Delta de Higueronal Distrito de Chepo corregimiento de Tortí",
];

test("lo que las asesoras escribieron a mano cabe tal cual, sin tocarlo", () => {
  for (const e of EJEMPLOS) {
    const r = direccionParaNota(e, "");
    assert.equal(r.texto, e);
    assert.equal(r.resumida, false);
    assert.equal(r.larga, false);
    assert.ok(r.texto.length <= MAX_DIRECCION_EN_NOTA);
  }
});

test("el corregimiento va primero separado por espacio normal (sin comas)", () => {
  assert.equal(direccionParaNota("Casa 54, calle 3", "Juan Díaz").texto, "Juan Díaz Casa 54 calle 3");
});

test("quita lo repetido sin perder nada más", () => {
  const r = direccionParaNota("Costa del este, Al final de la calle de Athanasiou, Costa del Este", "Costa del Este");
  assert.equal(r.texto, "Costa del Este Al final de la calle de Athanasiou");
  assert.equal(r.resumida, true);
  // «Casa 1» no es parte de «Casa 12»: no se descarta.
  assert.equal(direccionParaNota("Casa 12, Casa 1", "").texto, "Casa 12 Casa 1");
});

test("una dirección larga se resume sin cortarla, sin signos y sin abreviar palabras", () => {
  const larga = "Provincia de Panamá, Distrito de San Miguelito, Corregimiento de Belisario Porras, Urbanización Los Andes número 2, Edificio Torre Azul, Apartamento 5B, Avenida Principal, Panamá";
  const r = direccionParaNota(larga, "");
  assert.ok(r.texto.length < larga.length);
  for (const clave of ["San Miguelito", "Belisario Porras", "Urbanización Los Andes", "Edificio Torre Azul", "Apartamento 5B", "Avenida Principal"]) {
    assert.ok(r.texto.includes(clave), `falta ${clave}: ${r.texto}`);
  }
  assert.ok(!/\bProvincia\b|\bDistrito\b|\bCorregimiento\b/.test(r.texto));
  assert.ok(!/[.,/-]/.test(r.texto), `no debe llevar signos: ${r.texto}`);
  assert.equal(r.resumida, true);
});

test("si aun así no cabe, queda completa (nunca recortada) y se avisa que es larga", () => {
  const enorme = "Residencial Las Palmas del Norte etapa dos, casa verde con portón negro al lado de la tienda de doña Marta, frente a la cancha de baloncesto, segunda entrada después del puente";
  const r = direccionParaNota(enorme, "");
  assert.equal(r.larga, true);
  assert.ok(r.texto.includes("segunda entrada después del puente"));
  assert.ok(r.texto.includes("doña Marta"));
});

test("sin puntos, comas, guiones, barras, emojis ni #", () => {
  assert.equal(direccionParaNota("  ,Calle 50,, casa 12 . ", " ").texto, "Calle 50 casa 12");
  assert.equal(
    direccionParaNota("📍 Ciudad Judicial / Pme / Via El Coco... Casa J-71 #44", "Vista Alegre").texto,
    "Vista Alegre Ciudad Judicial Pme Via El Coco Casa J 71 44",
  );
});

test("la línea va limpia sin prefijo «Cambio direccion, » ni comas", () => {
  assert.equal(lineaCambioDireccion("Bda San Roque"), "Bda San Roque");
  assert.equal(lineaCambioDireccion(direccionParaNota("Bda San Roque", "Aguadulce")), "Aguadulce Bda San Roque");
});

test("reconoce una línea de cambio de dirección, la nuestra o la que escribió una asesora", () => {
  for (const l of ["Cambio direccion, X", "cambio de direccio puede recibir en La dirección. Policlinica", "modifico direccion ah sitio de trabajo, Bar", "Modifico direccion, Chitre"]) assert.ok(esLineaDeCambioDireccion(l), l);
  for (const l of ["cliente recibe en su trabajo el viernes", "Dirección exacta: casa 4", "Pedido #1 - Venta por bot"]) assert.ok(!esLineaDeCambioDireccion(l), l);
});

test("la nota conserva lo que tenía y reemplaza solo el cambio anterior", () => {
  const l1 = "Cambio direccion, Chitre, Brisas del Sur";
  const l2 = "Cambio direccion, Penonomé, Centro";
  assert.equal(notaConCambioDeDireccion("", l1), l1);
  assert.equal(notaConCambioDeDireccion(null, l1), l1);
  const con = notaConCambioDeDireccion("cliente recibe el viernes de 12 a 4", l1);
  assert.equal(con, `cliente recibe el viernes de 12 a 4\n${l1}`);
  assert.equal(notaConCambioDeDireccion(con, l2), `cliente recibe el viernes de 12 a 4\n${l2}`);
  // Dos cambios seguidos no se apilan.
  assert.equal(notaConCambioDeDireccion(l1, l2), l2);
});
