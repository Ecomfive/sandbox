import { test } from "node:test";
import assert from "node:assert/strict";
import { entregaPrepagadaEnEspera, mensajeEntregado, pagoDeEntrega, type FilaPago } from "./pago-entrega";

const fila = (f: Partial<FilaPago> = {}): FilaPago => ({ estado_grupo: "entregado", forma_pago: "EFECTIVO", monto_cobrado: 34.99, comprobantes: [], ...f });

test("efectivo: con el monto anotado por el repartidor", () => {
  assert.match(String(pagoDeEntrega(34.99, [fila()], [])), /efectivo \(\$34\.99\)/);
  assert.equal(pagoDeEntrega(34.99, [fila({ monto_cobrado: null })], []), null);
  assert.equal(pagoDeEntrega(34.99, [fila({ monto_cobrado: 20 })], []), null, "cobró menos: lo ve Finanzas");
});

test("Yappy, transferencia o tarjeta: con la foto del comprobante", () => {
  assert.match(String(pagoDeEntrega(34.99, [fila({ forma_pago: "YAPPY", monto_cobrado: null, comprobantes: ["https://x/f.jpg"] })], [])), /Yappy con comprobante/);
  assert.match(String(pagoDeEntrega(34.99, [fila({ forma_pago: "MIPOS.", comprobantes: ["https://x/f.jpg"] })], [])), /tarjeta/);
  assert.equal(pagoDeEntrega(34.99, [fila({ forma_pago: "TRANSFERENCIA", comprobantes: [] })], []), null);
});

test("sin prueba del pago no se marca", () => {
  for (const forma_pago of [null, "", "PENDIENTE", "PREVIO PAGO", "CAMBIO", "RETIRO"]) assert.equal(pagoDeEntrega(34.99, [fila({ forma_pago, comprobantes: ["https://x/f.jpg"] })], []), null, String(forma_pago));
  assert.equal(pagoDeEntrega(34.99, [fila({ estado_grupo: "en_ruta" })], []), null);
  assert.equal(pagoDeEntrega(34.99, [], []), null);
});

test("Servientrega: solo «Entrega App», y con guía Monday no cuenta", () => {
  assert.match(String(pagoDeEntrega(34.99, [], [{ guia: "7224", estado: "Entrega App", estado_grupo: "entregado" }])), /Entrega App.*7224/);
  assert.equal(pagoDeEntrega(34.99, [fila()], [{ guia: "7224", estado: "Entrega", estado_grupo: "entregado" }]), null);
  assert.equal(pagoDeEntrega(34.99, [fila()], [{ guia: "7224", estado: "En inventario", estado_grupo: "en_ruta" }]), null);
});

test("el mensaje de entregado: la plantilla que pregunta si llegó bien, con el nombre y los productos", () => {
  const plantillas = [
    { nombre: "guia", idioma: "es", cuerpo: "Tu guía es {{1}}", variables: [1] },
    { nombre: "entregado_a_destino", idioma: "es", cuerpo: "¡Hola {{1}}! Ya te entregaron el pedido de {{2}}. ¿Te llego bien el producto?", variables: [1, 2] },
  ];
  const m = mensajeEntregado(plantillas, "ana maría perez", [{ producto: "Aceite de Orégano | ¡Defensas!", es_servicio: false }, { producto: "Envío", es_servicio: true }])!;
  assert.equal(m.nombre, "entregado_a_destino");
  assert.deepEqual(m.valores, ["ana", "Aceite de Orégano"]);
  assert.deepEqual(mensajeEntregado(plantillas, null, [])!.valores, ["buen día", "tu compra"]);
  assert.equal(mensajeEntregado(plantillas.slice(0, 1), "Ana", []), null);
});

test("pagado por adelantado en ciudad: espera unas horas sin cambios en Monday", () => {
  const ahora = Date.parse("2026-12-01T18:00:00Z");
  const f = (actualizado_monday: string, forma_pago: string | null = null) => [{ estado_grupo: "entregado", forma_pago, actualizado_monday }];
  assert.equal(entregaPrepagadaEnEspera("PAID", f("2026-12-01T17:00:00Z"), false, ahora), true);
  assert.equal(entregaPrepagadaEnEspera("PAID", f("2026-12-01T13:00:00Z"), false, ahora), false, "ya pasaron las horas");
  assert.equal(entregaPrepagadaEnEspera("PENDING", f("2026-12-01T17:00:00Z", "PREVIO PAGO"), false, ahora), true);
  assert.equal(entregaPrepagadaEnEspera("PENDING", f("2026-12-01T17:00:00Z", "EFECTIVO"), false, ahora), false, "contra entrega no espera");
  assert.equal(entregaPrepagadaEnEspera("PAID", f("2026-12-01T17:00:00Z"), true, ahora), false, "Servientrega no espera");
  assert.equal(entregaPrepagadaEnEspera("PAID", [], false, ahora), false);
});
