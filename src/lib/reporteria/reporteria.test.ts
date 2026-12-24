import assert from "node:assert/strict";
import test from "node:test";
import { cicloDe, type DatosCiclo } from "./ciclo";
import { cobroDe, debitoDeReembolso, type DatosCobro } from "./cobros";
import { comoTexto, editableDeFicha, motivoValido } from "./editables";
import { marcaDeCierre, mesElegido, mesesDeReporteria, mesesHasta, tiendasDeReporteria } from "./periodo";
import { leerPrefactura, validarFilaPrefactura } from "./prefactura";
import { numerosFaltantes } from "./resumen";
import { cobrosDeMas, costoDeSalidas, salidasDe, type FilaReparto, type GuiaRep } from "./salidas";

// Datos inventados.
const reparto = (o: Partial<FilaReparto>): FilaReparto => ({ itemId: "1", courier: "Ana", estado: "ENTREGADO", grupo: "entregado", fecha: "2026-12-03", formaPago: "EFECTIVO", montoCobrado: 30, comprobantes: 0, causa: null, ...o });
const guia = (o: Partial<GuiaRep>): GuiaRep => ({ guia: "9001", numeroPedido: "100", estado: "ENTREGADO", grupo: "entregado", emision: "2026-12-04", fechaEstado: "2026-12-06", servicio: null, proceso: null, motivo: null, ...o });
const cobro = (o: Partial<DatosCobro>): DatosCobro => ({
  estado: "entregada", total: 30, formaPago: null, acreditado: false, acreditadoEn: null, acreditadoBanco: null, acreditadoReferencia: null, anticipado: false, pagoReportado: false,
  reparto: [], guias: [], informes: [], depositoDirecto: null, cierre: null, ...o,
});
const ciclo = (o: Partial<DatosCiclo>): DatosCiclo => ({
  estado: "entregada", confirmado: true, cierreMes: null, devolucionRecibida: false, casosAbiertos: 0, salidas: salidasDe([reparto({})], [], [], new Map()), cobro: cobroDe(cobro({ reparto: [reparto({})] })),
  cobradoDeMenos: null, movidoEn: "2026-12-03", ...o,
});

test("solo las tres tiendas y los meses desde diciembre, con los importados aparte", () => {
  const t = tiendasDeReporteria([{ id: "c", nombre: "CLICKSI" }, { id: "k", nombre: "KENKU" }, { id: "o", nombre: "OFERFY PAN" }, { id: "x", nombre: "NUVO COSTA RICA" }]);
  assert.deepEqual(t, [{ id: "o", nombre: "Oferfy" }, { id: "k", nombre: "Kenku" }]);
  assert.deepEqual(mesesDeReporteria("2027-01-05"), ["2027-01", "2026-12", "2026-11", "2026-10", "2026-09"]);
  assert.equal(mesElegido("2025-01", "2026-12-22"), "2026-12");
  assert.equal(marcaDeCierre("2026-12"), "CIERRE DIC-2026");
  assert.deepEqual(mesesHasta("2027-02"), ["2026-12", "2027-01", "2027-02"]);
});

test("una fila por cada salida, con su tipo y su costo", () => {
  const s = salidasDe(
    [reparto({ itemId: "1", estado: "FALLIDO", grupo: "en_ruta", comprobantes: 0, fecha: "2026-12-02" }), reparto({ itemId: "2" }), reparto({ itemId: "3", formaPago: "CAMBIO", fecha: "2026-12-09" })],
    [],
    [],
    new Map(),
  );
  assert.deepEqual(s.map((x) => x.tipo), ["primera", "reentrega", "cambio"]);
  assert.deepEqual(s.map((x) => x.costo), [0, 3.65, 2]);
  assert.equal(costoDeSalidas(s), 5.65);
});

test("Servientrega cobra más veces de las que salió", () => {
  const una = { guia: "9001", fecha: "2026-12-04", concepto: "FLETE", valor: 4 };
  const s = salidasDe([], [guia({})], [una, una], new Map());
  assert.equal(s[0].costo, 8);
  assert.equal(cobrosDeMas(s, [una, una]), 1);
  assert.equal(cobrosDeMas(s, [una, { ...una, concepto: "SEGURO" }]), 0);
  assert.equal(salidasDe([], [guia({})], [], new Map())[0].costo, null);
});

test("el cobro dice de dónde viene, dónde está y quién lo tiene", () => {
  const sinCierre = cobroDe(cobro({ reparto: [reparto({})] }));
  assert.deepEqual([sinCierre.origen, sinCierre.responsable, sinCierre.traba], ["cierre", "despacho", "Ana no tiene cierre del 03/12"]);
  assert.equal(cobroDe(cobro({ reparto: [reparto({})], cierre: { estado: "validado" } })).responsable, "conciliacion");
  assert.equal(cobroDe(cobro({ guias: [guia({})] })).responsable, "seguimiento");
  assert.equal(cobroDe(cobro({ reparto: [reparto({ formaPago: "TRANSFERENCIA" })] })).responsable, "atc");
  assert.equal(cobroDe(cobro({ reparto: [reparto({})], depositoDirecto: { fecha: "2026-12-05", banco: "X", referencia: "1" } })).estado, "en_banco");
  assert.equal(cobroDe(cobro({ estado: "en_transito" })).estado, "no_aplica");
  // Pagado anticipado es una marca aparte y se acredita aunque no se haya entregado.
  const ant = cobroDe(cobro({ estado: "en_transito", anticipado: true }));
  assert.deepEqual([ant.marca, ant.estado], ["anticipado", "por_acreditar"]);
  assert.equal(cobroDe(cobro({ acreditado: true })).estado, "acreditado");
});

test("el ciclo se cierra con la entrega y el dinero, no antes", () => {
  const hoy = "2026-12-22";
  assert.deepEqual(cicloDe(ciclo({}), hoy), { grupo: "falta", paso: "Acreditar el pago" });
  assert.equal(cicloDe(ciclo({ cobro: cobroDe(cobro({ acreditado: true })) }), hoy).grupo, "cerrado");
  assert.equal(cicloDe(ciclo({ cobro: cobroDe(cobro({ acreditado: true })), casosAbiertos: 1 }), hoy).grupo, "falta");
  assert.equal(cicloDe(ciclo({ estado: "en_transito" }), hoy).grupo, "revisar");
  const ruta = salidasDe([reparto({ estado: "RECOLECTADO", grupo: "en_ruta" })], [], [], new Map());
  assert.equal(cicloDe(ciclo({ estado: "en_transito", salidas: ruta, movidoEn: "2026-12-20" }), hoy).grupo, "en_camino");
  assert.equal(cicloDe(ciclo({ estado: "en_transito", salidas: ruta, movidoEn: "2026-12-01" }), hoy).grupo, "revisar");
  const volvio = salidasDe([reparto({ estado: "RECHAZADO", grupo: "rechazado" })], [], [], new Map());
  assert.equal(cicloDe(ciclo({ estado: "devuelta", salidas: volvio }), hoy).grupo, "falta");
  assert.equal(cicloDe(ciclo({ estado: "devuelta", salidas: volvio, devolucionRecibida: true }), hoy).grupo, "cerrado");
  assert.equal(cicloDe(ciclo({ estado: "cancelada", salidas: [] }), hoy).grupo, "cerrado");
});

test("el débito de un reembolso es del mismo monto y posterior al caso", () => {
  const d = [{ fecha: "2026-12-01", monto: -25, banco: null, referencia: null }, { fecha: "2026-12-12", monto: -25, banco: "B", referencia: "7" }];
  assert.equal(debitoDeReembolso({ monto: 25, desde: "2026-12-10" }, d)?.referencia, "7");
  assert.equal(debitoDeReembolso({ monto: 26, desde: "2026-12-10" }, d), null);
});

test("la prefactura se reconoce por sus títulos y conserva la guía cobrada dos veces", () => {
  const l = leerPrefactura([["SERVIENTREGA"], ["Fecha", "N° Guía", "Servicio", "Valor Total"], ["04/12/2026", "9001", "Entrega", 4.5], ["04/12/2026", "9001", "Entrega", 4.5], [null, "TOTAL", null, 9]])!;
  assert.equal(l.filas.length, 2);
  assert.equal(l.total, 9);
  assert.notEqual(l.filas[0].huella, l.filas[1].huella);
  assert.ok(l.filas.every((f) => validarFilaPrefactura(f)));
  assert.equal(leerPrefactura([["Guía", "Código de consignación", "Valor recaudar", "Total"], ["9001", "5", 30, 30]]), null);
  assert.equal(validarFilaPrefactura({ guia: "<x>", valor: 1 }), null);
  // Los títulos de la prefactura real: trae «Valor Recaudar» (no es el informe de pagos) y se cobra «Total Neto».
  const real = leerPrefactura([
    ["RELACION PREFACTURA"],
    ["Guia", "Fecha", "Servicio", "Valor_decl", "Valor Recaudar", "Flete Neto", "Sobreflete", "%recaudo", "ITBMS", "Total Neto", "Numero_factura", "Estado"],
    ["7001", "04/12/2026", "NORMAL", 25, 34.99, 4, 0.2, 1, 0.36, 5.56, "#25031", "Entrega App"],
    [null, null, null, null, null, null, null, null, null, 5.56, null, null],
  ])!;
  assert.deepEqual([real.filas.length, real.total, real.descartadas], [1, 5.56, 0]);
});

test("lo que se edita lleva motivo y nunca el estado ni lo verificado", () => {
  assert.equal(editableDeFicha("estado_entrega"), null);
  assert.equal(editableDeFicha("verificado"), null);
  assert.ok(editableDeFicha("monto_envio"));
  assert.equal(motivoValido("  "), null);
  assert.equal(motivoValido(" Servientrega corrigió la factura "), "Servientrega corrigió la factura");
  assert.equal(comoTexto(null), null);
});

test("los números de pedido que faltan", () => {
  assert.deepEqual(numerosFaltantes(["#100", "#101", "#104"]), [102, 103]);
  assert.deepEqual(numerosFaltantes([]), []);
});
