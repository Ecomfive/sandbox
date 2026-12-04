import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cruceDePago,
  documentosDelGrupo,
  fechaDeCelda,
  financiamientoParaPago,
  financiamientosDe,
  leerEstadoCuenta,
  leerFinanciamientosClickup,
  movimientosDeFinanciamiento,
  paisDeOrdenes,
  paisPagaInicial,
  revisarPagoLote,
  codigoPago,
  venceSugerido,
  segmentoDeCartera,
  segmentoDeMovimiento,
  type MovFin,
} from "./financiamientos";
import { abonosPorCargo, leerOrdenes } from "./prestamos-grupo";

const CAB = ["Task ID", "Task Name", "Status", "Fecha de pago proveedor (date)", "Inversión (currency)", "Porcentaje ROI (number)", "Utilidad (formula)", "Retorno (formula)", "Tiempo en transito (drop down)", "Fecha de llegada (date)", "Condición de pago (drop down)", "Fecha de pago (date)"];

test("lee el export de ClickUp: busca los títulos, toma cada tarea y deja fuera lo que no sirve", () => {
  const l = leerFinanciamientosClickup([
    [],
    [""],
    CAB,
    ["86dw1", "PA-00151", "COMPLETE", "2025-04-17T00:00:00.000Z", 1950, 30, 585, 2535, "55 días", "2025-06-03", "15 días", "2025-06-18"],
    ["1dfg", "ECOM02-0079", "🏗️ EN TRANSITO", "2026-11-20", 245, 20, 49, 294, "60 días", "2027-01-19", "10 días", "2027-01-29"],
    ["1dfg", "ECOM02-0079", "🏗️ EN TRANSITO", "2026-11-20", 245, 20, 49, 294, "60 días", "2027-01-19", "10 días", "2027-01-29"],
    ["xx", "ECOM03-0001", "COMPLETE", "", 100, 20, 20, 120, "", "", "", ""],
  ]);
  assert.equal(l.financiamientos.length, 2);
  const [a, b] = l.financiamientos;
  assert.deepEqual(a.ordenes, ["PA-00151"]);
  assert.equal(a.pagado, true);
  assert.equal(a.fecha, "2025-04-17");
  assert.equal(a.vence, "2025-06-18");
  assert.equal(a.retorno, 2535);
  assert.equal(b.pagado, false);
  assert.equal(l.omitidas.length, 2);
});

test("fechas de Excel: ISO, dd/mm/aaaa y número de serie", () => {
  assert.equal(fechaDeCelda("18/06/2026"), "2026-06-18");
  assert.equal(fechaDeCelda(46191), "2026-06-18");
  assert.equal(fechaDeCelda(new Date(Date.UTC(2026, 5, 18))), "2026-06-18");
  assert.equal(fechaDeCelda("sin fecha"), null);
});

test("las órdenes de antes de los ECOM también se reconocen", () => {
  assert.deepEqual(leerOrdenes("PA-00151 y CO-00005, ECOM-0373"), ["PA-00151", "CO-00005", "ECOM-0373"]);
});

test("el país de la compra sale del prefijo de la orden; los de Compras mandan", () => {
  const prefijos = new Map([["ECOM04", "HN"]]);
  assert.equal(paisDeOrdenes(["ECOM03-0016"], prefijos), "CR");
  assert.equal(paisDeOrdenes(["ECOM04-0011"], prefijos), "HN");
  assert.equal(paisDeOrdenes(["PA-00151"], prefijos), "PA");
  assert.equal(paisDeOrdenes([], prefijos), null);
});

test("quién paga al importar: Panamá lo suyo y lo de Costa Rica hasta el corte de Francis; lo demás ya devuelto, por confirmar", () => {
  assert.deepEqual(paisPagaInicial({ pagado: true, vence: "2026-01-01" }, "PA"), { pais: "PA", motivo: "panama" });
  assert.deepEqual(paisPagaInicial({ pagado: true, vence: "2026-09-24" }, "CR"), { pais: "PA", motivo: "francis_cr" });
  assert.deepEqual(paisPagaInicial({ pagado: true, vence: "2026-10-07" }, "CR"), { pais: null, motivo: "por_confirmar" });
  assert.deepEqual(paisPagaInicial({ pagado: true, vence: "2026-10-24" }, "MX"), { pais: null, motivo: "por_confirmar" });
  assert.deepEqual(paisPagaInicial({ pagado: false, vence: "2027-01-05" }, "MX"), { pais: null, motivo: "transito" });
  // Al registrarlo, quién paga siempre queda por confirmar (también los de Panamá).
  assert.deepEqual(paisPagaInicial({ pagado: false, vence: "2027-01-05" }, "PA"), { pais: null, motivo: "transito" });
});

const partePais = new Map([["PA", "pa"], ["CR", "cr"], ["MX", "mx"]]);
const nombres = new Map([["PA", "Panamá"], ["CR", "Costa Rica"], ["MX", "México"]]);
const fin = { tarea: "t1", nombre: "ECOM03-0001", ordenes: ["ECOM03-0001"], pagado: true, fecha: "2026-01-19", inversion: 1000, porcentaje: 20, utilidad: 200, retorno: 1200, llegada: "2026-03-20", vence: "2026-03-30" };

test("un financiamiento: capital y costo con el país de la compra; el pago solo si se sabe quién pagó", () => {
  const filas = movimientosDeFinanciamiento(fin, { financistaId: "ort", financista: "Ortoped&Co SPA", paisFinanciado: "CR", paisPaga: "PA", partePais, nombres });
  assert.deepEqual(filas.map((f) => [f.origen_clave, f.tipo, f.deudor_id, f.monto]), [
    ["clickup:t1:1", "prestamo", "cr", 1000],
    ["clickup:t1:2", "costo", "cr", 200],
    ["clickup:t1:3", "abono", "cr", 1200],
  ]);
  assert.equal(filas[2].fecha, "2026-03-30");
  const sinPagador = movimientosDeFinanciamiento(fin, { financistaId: "ort", financista: "Ortoped&Co SPA", paisFinanciado: "CR", paisPaga: null, partePais, nombres });
  assert.equal(sinPagador.length, 2);
});

test("el pago hecho por otro país deja la cuenta entre países; el mismo país, no", () => {
  const pago = { clave: "clickup:t1:3", fecha: "2026-03-30", monto: 1200, ordenes: ["ECOM03-0001"], financiamiento: "clickup:t1", nombre: "ECOM03-0001" };
  const c = cruceDePago(pago, "PA", "CR", partePais, nombres)!;
  assert.equal(c.acreedor_id, "pa");
  assert.equal(c.deudor_id, "cr");
  assert.equal(c.origen_clave, "cruce:clickup:t1:3");
  assert.equal(c.segmento, "entre_paises");
  assert.equal(cruceDePago(pago, "CR", "CR", partePais, nombres), null);
  assert.equal(cruceDePago(pago, null, "CR", partePais, nombres), null);
});

const mf = (m: Partial<MovFin>): MovFin => ({ id: "x", acreedorId: "ort", deudorId: "cr", tipo: "prestamo", fecha: "2026-01-19", vence: "2026-03-30", monto: 1000, concepto: "Financiamiento Ortoped&Co SPA · ECOM03-0001", ordenes: ["ECOM03-0001"], financiamiento: "clickup:t1", paisFinanciado: "CR", paisPaga: "PA", vinculoDe: null, origenClave: "clickup:t1:1", ...m });

test("la vista de cada financiamiento: retorno, pagado, pendiente y lo que se cobra entre países", () => {
  const movs = [
    mf({}),
    mf({ id: "c", tipo: "costo", monto: 200, origenClave: "clickup:t1:2" }),
    mf({ id: "ab", tipo: "abono", monto: 1200, fecha: "2026-03-30", origenClave: "clickup:t1:3" }),
    mf({ id: "x2", acreedorId: "pa", deudorId: "cr", tipo: "prestamo", monto: 1200, vinculoDe: "ab", origenClave: "cruce:clickup:t1:3" }),
    mf({ id: "p2", financiamiento: "clickup:t2", ordenes: ["ECOM02-0030"], concepto: "Financiamiento Ortoped&Co SPA · ECOM02-0030", vence: "2026-09-26", monto: 150, paisFinanciado: "MX", paisPaga: null, origenClave: "clickup:t2:1" }),
  ];
  const fins = financiamientosDe(movs, new Set(["ort"]), "2026-12-02", new Set(["clickup:t2"]));
  const t1 = fins.find((f) => f.clave === "clickup:t1")!;
  assert.equal(t1.retorno, 1200);
  assert.equal(t1.pagado, 1200);
  assert.equal(t1.estado, "pagado");
  assert.equal(t1.cruces, 1200);
  assert.equal(t1.pagos[0].cruce, 1200);
  assert.equal(t1.porcentaje, 20);
  const t2 = fins.find((f) => f.clave === "clickup:t2")!;
  assert.equal(t2.estado, "por_confirmar");
  assert.equal(financiamientoParaPago(fins, "ecom02-0030", 80.4)?.clave, "clickup:t2");
  assert.equal(financiamientoParaPago(fins, "ECOM03-0001", 10), null);
});

test("documentos de la cartera: el préstamo entre países es CxC del que pagó y CxP del otro, con lo abonado", () => {
  const movs = [
    { id: "m1", acreedorId: "pa", deudorId: "cr", tipo: "prestamo" as const, fecha: "2026-03-30", vence: null, monto: 1200, concepto: "Panamá pagó", ordenes: [], financiamiento: "clickup:t1", vinculoDe: "ab" },
    { id: "m2", acreedorId: "cr", deudorId: "pa", tipo: "abono" as const, fecha: "2026-10-01", vence: null, monto: 1500, concepto: "Abono", ordenes: [] },
    { id: "m3", acreedorId: "pa", deudorId: "cr", tipo: "prestamo" as const, fecha: "2026-04-20", vence: null, monto: 4000, concepto: "Préstamo administrativo", ordenes: [] },
    { id: "m4", acreedorId: "cr", deudorId: "pa", tipo: "abono" as const, fecha: "2026-10-02", vence: null, monto: 500, concepto: "Abono", ordenes: [] },
    { id: "m5", acreedorId: "ort", deudorId: "pa", tipo: "prestamo" as const, fecha: "2026-04-20", vence: null, monto: 300, concepto: "Fin", ordenes: [] },
  ];
  const partes = new Map([
    ["pa", { nombre: "Ecomfive Panamá", clase: "empresa", pais: "PA" }],
    ["cr", { nombre: "Ecomfive Costa Rica", clase: "empresa", pais: "CR" }],
    ["ort", { nombre: "Ortoped&Co SPA", clase: "financista", pais: null }],
  ]);
  // Los abonos CR→PA son de otro par (acreedor CR): no pagan lo que CR le debe a PA.
  const docs = documentosDelGrupo(movs, partes, abonosPorCargo(movs));
  const cxc = docs.filter((d) => d.clase === "cobrar" && d.pais === "PA");
  assert.equal(cxc.length, 2);
  assert.equal(cxc.find((d) => d.movimientoId === "m1")?.segmento, "entre_paises");
  assert.equal(cxc.find((d) => d.movimientoId === "m3")?.segmento, "entre_paises");
  const cxpCr = docs.filter((d) => d.clase === "pagar" && d.pais === "CR");
  assert.equal(cxpCr.length, 2);
  const cxpPa = docs.filter((d) => d.clase === "pagar" && d.pais === "PA");
  assert.deepEqual(cxpPa.map((d) => [d.contraparte, d.segmento]), [["Ortoped&Co SPA", "financiamientos"]]);
  // Un abono del deudor al acreedor (CR paga a PA) sí baja la deuda.
  const conAbono = [...movs, { id: "m6", acreedorId: "pa", deudorId: "cr", tipo: "abono" as const, fecha: "2026-11-01", vence: null, monto: 1300, concepto: "Abono", ordenes: [] }];
  const d2 = documentosDelGrupo(conAbono, partes, abonosPorCargo(conAbono));
  const m1 = d2.find((d) => d.id === "grupo:m1:cobrar")!;
  assert.equal(m1.abonado, 1200);
  assert.equal(m1.saldo, 0);
  assert.equal(d2.find((d) => d.id === "grupo:m3:cobrar")!.abonado, 100);
});

test("segmentos: el escrito manda; si no, sale de las partes o del origen", () => {
  assert.equal(segmentoDeMovimiento({ segmento: "intertiendas" }, "empresa", "empresa"), "intertiendas");
  assert.equal(segmentoDeMovimiento({}, "socio", "empresa"), "socios");
  assert.equal(segmentoDeMovimiento({}, "empresa", "empresa"), "entre_paises");
  assert.equal(segmentoDeCartera({ origen: "dropi" }), "clientes");
  assert.equal(segmentoDeCartera({ segmento: "proveedores", origen: "excel" }), "proveedores");
  assert.equal(segmentoDeCartera({ origen: "excel" }), "otros");
});

test("estado de cuenta de México: pagos de financiamientos por orden, préstamos y transferencias con su comisión aparte", () => {
  const e = leerEstadoCuenta([
    { nombre: "Resumen", filas: [["Estado de cuenta: lo que México le debe a Panamá"], ["Corte al 12/11/2026. Montos en dólares (USD)."], ["TOTAL DEUDA", null, 59030.7]] },
    {
      nombre: "Detalle de deudas",
      filas: [
        ["Fecha", "Orden / transferencia", "Monto"],
        ["Deuda 1 – Pago de financiamientos (01/10/2026)"],
        ["2026-10-01", "ECOM02-0029", 1245.6],
        ["2026-10-01", "ECOM02-0030 (abono parcial)", 80.4],
        ["Subtotal", null, 1326],
        ["Deuda 2 – Préstamo a México (07/10/2026): Panamá prestó a México los $9,900 que recibió de Costa Rica"],
        ["2026-10-07", "ECOM02-0078", 2640],
        ["Deuda 6 – Préstamo a México (11/11/2026)"],
        ["2026-11-11", "Transferencia S28770 ($8,404.80 + $74.90)", 8479.7],
      ],
    },
  ]);
  assert.ok(!("error" in e));
  if ("error" in e) return;
  assert.equal(e.deudor, "MX");
  assert.equal(e.acreedor, "PA");
  assert.equal(e.corte, "2026-11-12");
  assert.equal(e.totalDeuda, 59030.7);
  assert.deepEqual(
    e.partidas.map((p) => [p.tipo, p.monto, p.ordenes.join(","), p.parcial]),
    [
      ["pago_financiamiento", 1245.6, "ECOM02-0029", false],
      ["pago_financiamiento", 80.4, "ECOM02-0030", true],
      ["prestamo", 2640, "ECOM02-0078", false],
      ["prestamo", 8404.8, "", false],
      ["costo", 74.9, "", false],
    ],
  );
  assert.equal(new Set(e.partidas.map((p) => p.clave)).size, 5);
  const otra = leerEstadoCuenta([{ nombre: "Resumen", filas: [["Estado de cuenta: lo que México le debe a Panamá"]] }]);
  assert.ok("error" in otra);
});

test("estado de cuenta de Costa Rica: otros pagos con la fecha de corte, cada abono junto y los retornos para comparar", () => {
  const e = leerEstadoCuenta([
    {
      nombre: "Resumen",
      filas: [
        ["Estado de cuenta: lo que Costa Rica le debe a Panamá"],
        ["Corte al 01/12/2026. Montos en dólares (USD)."],
        ["Retornos de órdenes de Costa Rica", "117 órdenes completadas (ver hoja 1)", 187615.2],
      ],
    },
    { nombre: "Otros pagos", filas: [["Concepto", "Monto"], ["Préstamo administrativo", 4000], ["Comisión bancaria (1% del retorno pagado por Panamá)", 1876.15], ["TOTAL"], ["Total retornos pagados por Panamá (hoja 1)", 187615.2], ["Porcentaje de comisión", 0.01]] },
    {
      nombre: "Abonos CR",
      filas: [
        ["Fecha del abono", "Detalle", "Monto"],
        ["2026-09-28", "ECOM-0373", 2208],
        ["2026-09-28", "ECOM-0372 (pago parcial)", 263],
        ["Abono 1 – 28/09/2026"],
        ["Abono 5 – Costa Rica pagó al proveedor estas órdenes de Panamá (Pago 1 abono Panamá):"],
        ["2026-10-31", "ECOM01-0585", 705],
        ["2026-10-31", "Comisión bancaria del pago", 30],
        ["Abono 5 – 31/10/2026"],
        ["TOTAL ABONADO"],
      ],
    },
  ]);
  assert.ok(!("error" in e));
  if ("error" in e) return;
  assert.equal(e.deudor, "CR");
  assert.deepEqual(
    e.partidas.map((p) => [p.tipo, p.fecha, p.monto]),
    [
      ["prestamo", "2026-12-01", 4000],
      ["costo", "2026-12-01", 1876.15],
      ["abono", "2026-09-28", 2471],
      ["abono", "2026-10-31", 735],
    ],
  );
  assert.deepEqual(e.partidas[2].ordenes, ["ECOM-0373", "ECOM-0372"]);
  assert.match(e.partidas[3].concepto, /^Abono 5 · Costa Rica pagó/);
  assert.equal(e.informativo[0].monto, 187615.2);
});

test("país por el código de la orden: ECOM01 a ECOM10 (lista de María José, 4 dic 2026); los de Compras mandan", () => {
  const sin = new Map<string, string>();
  const esperado: [string, string][] = [
    ["ECOM01-0361", "PA"],
    ["ECOM02-0029", "MX"],
    ["ECOM03-0016", "CR"],
    ["ECOM04-0001", "VE"],
    ["ECOM05-0001", "GT"],
    ["ECOM06-0001", "HN"],
    ["ECOM07-0001", "IT"],
    ["ECOM08-0001", "NI"],
    ["ECOM09-0001", "SV"],
    ["ECOM10-0001", "CO"],
  ];
  for (const [orden, pais] of esperado) assert.equal(paisDeOrdenes([orden], sin), pais, orden);
  assert.equal(paisDeOrdenes(["ECOM05-0001"], new Map([["ECOM05", "PE"]])), "PE");
  assert.equal(paisDeOrdenes(["ECOM99-0001"], sin), null);
});

test("devolución sugerida: fecha del pago al proveedor + 70 días", () => {
  assert.equal(venceSugerido("2026-12-04"), "2027-02-12");
  assert.equal(venceSugerido("2026-01-01"), "2026-03-12");
  assert.equal(venceSugerido("4/12/2026"), null);
});

test("pago por lote: cada orden con monto entre cero y su pendiente, sin repetir; el total es la suma", () => {
  const fins = [
    { clave: "a", nombre: "ECOM01-0361", pendiente: 942 },
    { clave: "b", nombre: "ECOM01-0300", pendiente: 888 },
  ];
  const ok = revisarPagoLote([{ clave: "a", monto: 942 }, { clave: "b", monto: 888.004 }], fins);
  assert.ok(!("error" in ok));
  if (!("error" in ok)) assert.equal(ok.total, 1830);
  assert.match((revisarPagoLote([{ clave: "a", monto: 943 }], fins) as { error: string }).error, /pasa lo pendiente/);
  assert.match((revisarPagoLote([{ clave: "a", monto: 0 }], fins) as { error: string }).error, /mayor a cero/);
  assert.match((revisarPagoLote([{ clave: "a", monto: 1 }, { clave: "a", monto: 1 }], fins) as { error: string }).error, /repetida/);
  assert.match((revisarPagoLote([{ clave: "z", monto: 1 }], fins) as { error: string }).error, /ya no existe/);
  assert.match((revisarPagoLote([], fins) as { error: string }).error, /al menos una/);
  assert.equal(codigoPago(7), "PAG-0007");
});

test("quién pagó lo dice el último pago; sin pagos queda lo anotado (o por confirmar)", () => {
  const movs = [
    mf({ paisPaga: null }),
    mf({ id: "c", tipo: "costo", monto: 200, paisPaga: null, origenClave: "clickup:t1:2" }),
    mf({ id: "ab", tipo: "abono", monto: 600, fecha: "2026-03-30", paisPaga: "MX", pagoId: "pag1", origenClave: "pago:pag1:clickup:t1" }),
  ];
  const [f] = financiamientosDe(movs, new Set(["ort"]), "2026-12-02");
  assert.equal(f.paisPaga, "MX");
  assert.equal(f.pagos[0].pagoId, "pag1");
  assert.equal(f.estado, "parcial");
  const [sinPago] = financiamientosDe(movs.slice(0, 2), new Set(["ort"]), "2026-01-20");
  assert.equal(sinPago.paisPaga, null);
  assert.equal(sinPago.estado, "por_pagar");
});

test("entre dos empresas del grupo siempre es «entre países» (sin interés), aunque se haya guardado como financiamiento", () => {
  assert.equal(segmentoDeMovimiento({ segmento: "financiamientos", financiamiento: "clickup:t1", vinculoDe: "ab" }, "empresa", "empresa"), "entre_paises");
  assert.equal(segmentoDeMovimiento({ financiamiento: "clickup:t1" }, "financista", "empresa"), "financiamientos");
});
