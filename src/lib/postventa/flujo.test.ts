import assert from "node:assert/strict";
import test from "node:test";
import { codigoSolicitud, cuentaSolicitud, estadoMondayDe, etapaDeEstado, etapaDeFila, faltaEnPlantilla, listaParaHecho, seccionDe, seRetiraPorTipo, textoCuenta, tipoDeSolicitud, type NuevaPlantilla } from "./flujo";

test("cambios: 4 solicitudes; faltante y envío son complemento, garantía es cambio", () => {
  assert.equal(tipoDeSolicitud(["reembolso", "retiro"]), "reembolso");
  assert.equal(tipoDeSolicitud(["garantia"]), "cambio");
  assert.equal(tipoDeSolicitud(["faltante"]), "complemento");
  assert.equal(tipoDeSolicitud(["envio"]), "complemento");
  assert.equal(tipoDeSolicitud(["retiro"]), "retiro");
  assert.equal(tipoDeSolicitud([]), null);
});

test("cambios: las etapas se escriben en Monday con la etiqueta de siempre y se leen de vuelta", () => {
  assert.equal(estadoMondayDe("por_validar"), "En Proceso");
  assert.equal(estadoMondayDe("por_preparar"), "En Proceso");
  assert.equal(estadoMondayDe("falta_informacion"), "Estancado");
  assert.equal(estadoMondayDe("por_reembolsar"), "Esperando Comprobante de Reembolso");
  assert.equal(etapaDeEstado("En Proceso", "por_preparar"), "por_preparar");
  assert.equal(etapaDeEstado("En Proceso"), "por_validar");
  assert.equal(etapaDeEstado("Esperando Revisión"), "por_validar");
  assert.equal(etapaDeEstado("No se retira aprovado por Administracion"), "por_reembolsar");
  assert.equal(etapaDeEstado("Hecho", "pagado"), "hecho");
  assert.equal(etapaDeFila(null, "Pagado Enviar al Cliente"), "pagado");
  assert.equal(etapaDeFila("asignado", "En Proceso"), "asignado");
  assert.equal(seccionDe("pagado"), "reembolsos");
  assert.equal(seccionDe("por_preparar"), "solicitudes");
  assert.equal(seccionDe("hecho"), "realizados");
});

test("cambios: la cuenta de un solo cuadro", () => {
  const r = cuentaSolicitud({ tipo: "reembolso", productos: 29.99, penalizacion: 6.5, envio: 3.65, envioCobrado: false, deducciones: [{ monto: 3, motivo: "Faltó la caja" }] });
  assert.equal(r.total, 20.49);
  const c = cuentaSolicitud({ tipo: "reembolso", productos: 10, penalizacion: 6.5, envio: 3.65, envioCobrado: true, deducciones: [{ monto: 3, motivo: "x" }] });
  assert.equal(c.total, 0);
  const cambio = cuentaSolicitud({ tipo: "cambio", productos: 29.99, penalizacion: 6.5, envio: 3.5, envioCobrado: true, deducciones: [] });
  assert.equal(cambio.total, 10);
  assert.equal(cambio.productos, 0);
});

test("cambios: el código lleva el tipo", () => {
  assert.equal(codigoSolicitud("#1234", "cambio"), "1234-CAM");
  assert.equal(codigoSolicitud("1234", "cambio", 2), "1234-CAM2");
  assert.equal(codigoSolicitud("#cs17220", "complemento"), "CS17220-COM");
  assert.equal(codigoSolicitud("1234", "retiro"), "1234-RET");
});

const base: NuevaPlantilla = {
  tipo: "reembolso",
  lineas: [{ producto: "Producto A", cantidad: 1, precio: 29.99 }],
  enviar: [],
  causa: "Cliente",
  motivo: "No es lo que esperaba",
  pruebas: 2,
  penalizacion: 6.5,
  penalizacionMotivo: "Abrió el producto",
  deducciones: [],
  pago: "transferencia",
  banco: "Banco General",
  bancoOtro: "",
  tipoCuenta: "Ahorro",
  numeroCuenta: "04-03-12345",
  titular: "Cliente",
  saldoPedido: "",
  saldoMonto: null,
  total: 23.49,
};

test("cambios: la plantilla pide lo obligatorio", () => {
  assert.equal(faltaEnPlantilla(base), null);
  assert.match(faltaEnPlantilla({ ...base, pruebas: 0 }) ?? "", /pruebas/);
  assert.match(faltaEnPlantilla({ ...base, causa: null }) ?? "", /responsable/);
  assert.match(faltaEnPlantilla({ ...base, penalizacionMotivo: "" }) ?? "", /penalización/);
  assert.match(faltaEnPlantilla({ ...base, banco: "Otro" }) ?? "", /cuál banco/);
  assert.match(faltaEnPlantilla({ ...base, deducciones: [{ monto: 2, motivo: " " }] }) ?? "", /motivo/);
  // Saldo a favor que cubre todo: no pide banco; si sobra, sí.
  assert.equal(faltaEnPlantilla({ ...base, pago: "saldo", saldoPedido: "#1500", saldoMonto: 23.49, banco: "", numeroCuenta: "", titular: "", tipoCuenta: "" }), null);
  assert.match(faltaEnPlantilla({ ...base, pago: "saldo", saldoPedido: "#1500", saldoMonto: 10, banco: "" }) ?? "", /banco/);
});

test("cambios: un cambio tiene que tener el mismo precio de venta", () => {
  const cambio: NuevaPlantilla = { ...base, tipo: "cambio", pago: null, enviar: [{ producto: "Talla L", cantidad: 1, precio: 29.99 }] };
  assert.equal(faltaEnPlantilla(cambio), null);
  assert.match(faltaEnPlantilla({ ...cambio, enviar: [{ producto: "Crema", cantidad: 1, precio: 24.99 }] }) ?? "", /mismo precio/);
  assert.match(faltaEnPlantilla({ ...cambio, enviar: [] }) ?? "", /se le envía/);
});

test("cambios: los datos de pago para Finanzas", () => {
  assert.match(textoCuenta(base), /Banco: Banco General/);
  assert.match(textoCuenta({ ...base, pago: "saldo", saldoPedido: "#1500", saldoMonto: 10 }), /Saldo a favor: \$10\.00 en el pedido #1500[\s\S]*Transferencia: \$13\.49/);
});

test("cambios: Despacho decide el retiro y cuándo queda Hecho", () => {
  assert.equal(seRetiraPorTipo("retiro", false), true);
  assert.equal(seRetiraPorTipo("complemento", true), false);
  assert.equal(seRetiraPorTipo("reembolso", null), null);
  assert.equal(listaParaHecho({ tipo: "reembolso", seRetira: true, repartoEntregado: true, pagado: false, enviado: false }), false);
  assert.equal(listaParaHecho({ tipo: "reembolso", seRetira: true, repartoEntregado: false, pagado: true, enviado: true }), false);
  assert.equal(listaParaHecho({ tipo: "reembolso", seRetira: false, repartoEntregado: false, pagado: true, enviado: true }), true);
  assert.equal(listaParaHecho({ tipo: "cambio", seRetira: true, repartoEntregado: true, pagado: false, enviado: false }), true);
  assert.equal(listaParaHecho({ tipo: "complemento", seRetira: null, repartoEntregado: false, pagado: false, enviado: false }), false);
});
