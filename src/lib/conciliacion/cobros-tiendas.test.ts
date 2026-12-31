import assert from "node:assert/strict";
import { test } from "node:test";
import { cruzar, cuentaDeComprobante, cuentasDeCobros, diasDeTransferencia, mismaReferencia, nombraA, otraReferencia, pedidosEscritos, separarPropina, type Cierre, type CobroInforme, type Comprobante, type Entrada, type Lectura, type LineaBanco, type Pedido } from "./cobros-tiendas";

const linea = (x: Partial<LineaBanco>): LineaBanco => ({ id: "l1", cuenta: "general", fecha: "2026-12-02", monto: 50, descripcion: "DEPOSITO CUENTA DE AHORROS SIN LIBRETA", referencia: null, ...x });
const cobro = (x: Partial<CobroInforme>): CobroInforme => ({ id: "c1", fuente: "yappy", fecha: "2026-12-01", hora: null, referencia: null, lote: null, orden: null, tienda: null, ultimos4: null, comentario: null, monto: 50, anulada: false, informe: null, repetidaEn: null, ...x });
const lectura = (x: Partial<Lectura>): Lectura => ({ tipo: "deposito", monto: 50, cuenta: null, titular: null, fecha: "2026-12-02", hora: null, confirmacion: null, secuencia: null, autorizacion: null, ultimos4: null, orden: null, inmediata: false, bancoOrigen: null, ...x });
const comp = (x: Partial<Comprobante>): Comprobante => ({ id: "k1", origen: "asesor", ordenId: null, cierreId: null, lote: null, tienda: null, esperado: null, estado: "leido", error: null, lectura: lectura({}), ...x });
const pedido = (id: string, total: number, x: Partial<Pedido> = {}): Pedido => ({ id, numero: id, tienda: "Oferfy", total, estado: "entregada", cobrado: false, ...x });
const cierre = (x: Partial<Cierre>): Cierre => ({ id: "z1", tienda: "Oferfy", courier: "July", dia: "2026-12-01", monto: 50, pedidos: [], sinPedido: [], ...x });
const con = (x: Partial<Entrada>) => cruzar({ lineas: [], cobros: [], comprobantes: [], cierres: [], pedidos: [], ...x });

test("la cuenta del comprobante, entera, con guiones o tapada; una ajena no es nuestra", () => {
  assert.equal(cuentaDeComprobante("00-00-00-000755-4"), "general");
  assert.equal(cuentaDeComprobante("****7554"), "general");
  assert.equal(cuentaDeComprobante("****3500"), "bac");
  assert.equal(cuentaDeComprobante("6249"), "mipos");
  assert.equal(cuentaDeComprobante("****8777"), "otra");
  assert.equal(cuentaDeComprobante(null), null);
});

test("las cuentas de las tiendas, por su nombre en Finanzas: «Punto de venta» es la de MiPOS y nunca la BAC de Nuvo", () => {
  const cuentas = ["TDC BANCO GENERAL", "TDC BAC OCEANS 0000", "BAC · Oceans · Punto de venta", "BAC ECOMFIVE", "BAC OCEANS", "BANCO GENERAL"].map((nombre) => ({ id: nombre, nombre }));
  const claves = (xs: typeof cuentas) => Object.fromEntries(cuentasDeCobros(xs).map((c) => [c.clave, c.nombre]));
  const esperado = { general: "BANCO GENERAL", bac: "BAC OCEANS", mipos: "BAC · Oceans · Punto de venta" };
  // La base no las devuelve en un orden fijo.
  assert.deepEqual(claves(cuentas), esperado);
  assert.deepEqual(claves([...cuentas].reverse()), esperado);
  assert.deepEqual(claves(cuentas.filter((c) => c.nombre !== "BAC OCEANS")), { general: esperado.general, mipos: esperado.mipos });
  assert.equal(cuentasDeCobros([{ id: "x", nombre: "BAC OCEANS MIPOS" }])[0].clave, "mipos");
});

test("Yappy: el depósito es el reporte del día anterior; cada transacción va a su pedido y la que no tiene comprobante queda suelta", () => {
  const r = con({
    lineas: [linea({ monto: 80, descripcion: "DEPOSITO YAPPY - oceansecommerce (2 TRANSACCIONES)" })],
    cobros: [cobro({ id: "a", monto: 50, referencia: "QSEMP-1" }), cobro({ id: "b", monto: 30, referencia: "QSEMP-2" }), cobro({ id: "x", monto: 9, anulada: true })],
    comprobantes: [comp({ ordenId: "p1", lectura: lectura({ tipo: "yappy", confirmacion: "qsemp-1", monto: 50 }) })],
    pedidos: [pedido("p1", 50)],
  });
  assert.equal(r.lineas[0].estado, "conciliado");
  assert.deepEqual(r.lineas[0].cobros, ["a", "b"]);
  assert.deepEqual(r.lineas[0].pedidos.map((p) => [p.ordenId, p.cobrado]), [["p1", 50]]);
  assert.deepEqual(r.sueltos.map((s) => s.cobroId), ["b"]);
});

test("Yappy: si no suma lo mismo o falta el reporte, la línea queda por revisar y no se acredita nada", () => {
  const l = linea({ monto: 80, descripcion: "DEPOSITO YAPPY - x (2 TRANSACCIONES)" });
  const distinta = con({ lineas: [l], cobros: [cobro({ monto: 50 })] }).lineas[0];
  assert.equal(distinta.estado, "por_revisar");
  assert.match(distinta.motivo, /\$50\.00 en 1/);
  assert.match(con({ lineas: [l] }).lineas[0].motivo, /Falta cargar el reporte de Yappy del 01\/12/);
});

test("Yappy: un comprobante en dos pedidos, o un monto distinto al del pedido, no se acredita", () => {
  const base = { lineas: [linea({ monto: 50, descripcion: "DEPOSITO YAPPY (1 TRANSACCION)" })], cobros: [cobro({ referencia: "Q1" })] };
  const y = (id: string, ordenId: string) => comp({ id, ordenId, lectura: lectura({ tipo: "yappy", confirmacion: "Q1" }) });
  assert.match(con({ ...base, comprobantes: [y("a", "p1"), y("b", "p2")], pedidos: [pedido("p1", 50), pedido("p2", 50)] }).sueltos[0].motivo, /mismo comprobante/);
  assert.match(con({ ...base, comprobantes: [y("a", "p1")], pedidos: [pedido("p1", 48)] }).sueltos[0].motivo, /se cobró \$50\.00 y vale \$48\.00/);
});

test("varios pagos: lo que entra de menos queda como pago parcial y el resto completa el pedido", () => {
  const pagos = (montos: number[], p: object) =>
    con({
      lineas: [linea({ monto: montos.reduce((t, m) => t + m, 0), descripcion: `DEPOSITO YAPPY (${montos.length} TRANSACCIONES)` })],
      cobros: montos.map((monto, i) => cobro({ id: `c${i}`, monto, referencia: `Q${i}` })),
      comprobantes: montos.map((monto, i) => comp({ id: `k${i}`, ordenId: "p1", lectura: lectura({ tipo: "yappy", confirmacion: `Q${i}`, monto }) })),
      pedidos: [{ ...pedido("p1", 30), ...p }],
    });
  const filas = (r: ReturnType<typeof pagos>) => r.lineas[0].pedidos.map((x) => [x.cobrado, x.parcial === true]);
  assert.deepEqual(filas(pagos([29.2], {})), [[29.2, true]], "falta $0.80");
  assert.deepEqual(filas(pagos([29.2, 0.8], {})), [[29.2, true], [0.8, false]], "los dos el mismo día");
  assert.deepEqual(filas(pagos([0.8], { falta: 0.8 })), [[0.8, false]], "el resto llega otro día");
  assert.deepEqual(filas(pagos([0.8], { falta: 0.8, cobrado: true })), [[0.8, false]], "aunque ya se hubiera aceptado la diferencia");
  assert.match(pagos([0.5], { falta: 0.8, cobrado: true }).sueltos[0].motivo, /ya se cobró/);
  assert.match(pagos([5], { falta: 0.8 }).sueltos[0].motivo, /solo le faltaban \$0\.80/);
  assert.match(pagos([30], { cobrado: true }).sueltos[0].motivo, /ya se cobró/);
});

test("propina: solo se separa sola si el repartidor la anotó; los centavos son redondeo", () => {
  const paga = (monto: number, propina?: number) =>
    con({
      lineas: [linea({ monto, descripcion: "DEPOSITO YAPPY (1 TRANSACCION)" })],
      cobros: [cobro({ monto, referencia: "Q1" })],
      comprobantes: [comp({ ordenId: "p1", lectura: lectura({ tipo: "yappy", confirmacion: "Q1", monto }) })],
      pedidos: [{ ...pedido("p1", 24.99), propina }],
    });
  assert.deepEqual(paga(27, 2).lineas[0].pedidos.map((x) => [x.cobrado, x.propina]), [[24.99, 2.01]]);
  assert.equal(paga(27).sueltos.length, 1);
  assert.equal(paga(29, 2).sueltos.length, 1, "sobra más que la propina");
  assert.deepEqual(paga(25).lineas[0].pedidos.map((x) => [x.cobrado, x.propina, x.parcial]), [[25, undefined, undefined]], "$25.00 por $24.99 entra solo");
  assert.equal(paga(25.4).sueltos.length, 1);
  assert.deepEqual(separarPropina(37, 34.99), { cobrado: 34.99, propina: 2.01 });
  assert.deepEqual(separarPropina(20, 34.99), { cobrado: 20, propina: 0 });
});

test("MiPOS: el lote del afiliado es la línea; el pedido sale de lo escrito en el cobro; ClickSi y el recibo en otro pedido avisan", () => {
  const r = con({
    lineas: [linea({ cuenta: "mipos", monto: 90, descripcion: "11112222 AFI LIQ63" })],
    cobros: [
      cobro({ id: "a", fuente: "mipos", monto: 40, lote: "11112222/102", orden: "p1", referencia: "111" }),
      cobro({ id: "b", fuente: "mipos", monto: 30, lote: "11112222/102", orden: "CS192", referencia: "222" }),
      cobro({ id: "c", fuente: "mipos", monto: 20, lote: "11112222/102", orden: "p2", referencia: "333" }),
      cobro({ id: "d", fuente: "mipos", monto: 90, lote: "555/9", orden: "p3" }),
    ],
    comprobantes: [comp({ ordenId: "p3", lectura: lectura({ tipo: "mipos", autorizacion: "333", monto: 20 }) })],
    pedidos: [pedido("p1", 40, { tienda: "Nuvo" }), pedido("p2", 20), pedido("p3", 90)],
  });
  assert.equal(r.lineas[0].estado, "conciliado");
  assert.deepEqual(r.lineas[0].pedidos.map((p) => p.ordenId), ["p1"]);
  assert.match(r.sueltos.find((s) => s.cobroId === "b")!.motivo, /ClickSi/);
  assert.match(r.sueltos.find((s) => s.cobroId === "c")!.motivo, /adjunto en #p3/);
});

const guia = (id: string, orden: string, monto: number, x: Partial<CobroInforme> = {}) => cobro({ id, fuente: "servientrega", orden, monto, lote: "BG100", referencia: `g${id}`, ...x });
const pagoSE = (monto: number, x: Partial<Lectura> = {}) => comp({ origen: "servientrega", lote: "BG100", tienda: "Oferfy", lectura: lectura({ monto, cuenta: "****7554", ...x }) });
const red = linea({ monto: 70, descripcion: "ACH - RED VERDE PANAMA SA" });

test("Servientrega: guías = comprobante = línea → se acreditan todos sus pedidos", () => {
  const r = con({ lineas: [red], cobros: [guia("1", "p1", 40), guia("2", "p2", 30)], comprobantes: [pagoSE(70)], pedidos: [pedido("p1", 40), pedido("p2", 30)] }).lineas[0];
  assert.equal(r.estado, "conciliado");
  assert.equal(r.pedidos.length, 2);
});

test("Servientrega: sin centavos, guía repetida, pedido de otra tienda, suma distinta o cuenta ajena → por revisar", () => {
  const caso = (x: Partial<Entrada>) => con({ lineas: [red], cobros: [guia("1", "p1", 40), guia("2", "p2", 30)], comprobantes: [pagoSE(70)], pedidos: [pedido("p1", 40), pedido("p2", 30)], ...x }).lineas[0];
  const centavos = caso({ pedidos: [pedido("p1", 40), pedido("p2", 30.99)] });
  assert.equal(centavos.estado, "por_revisar");
  assert.match(centavos.avisos[0], /sin los centavos/);
  assert.equal(centavos.pedidos.length, 2, "deja listos los pedidos para aceptar la diferencia");
  assert.match(caso({ cobros: [guia("1", "p1", 40), guia("2", "p2", 30, { repetidaEn: "0012", informe: "0011" })] }).avisos[0], /ya venía en el informe 0011/);
  assert.match(caso({ pedidos: [pedido("p1", 40), pedido("p2", 30, { tienda: "Kenku" })] }).avisos[0], /es de Kenku/);
  assert.match(caso({ cobros: [guia("1", "p1", 40)] }).motivo, /suman \$40\.00 y el comprobante dice \$70\.00/);
  assert.match(caso({ comprobantes: [pagoSE(70, { cuenta: "****8777" })] }).motivo, /no es nuestra/);
});

test("Cierre: cierre = boleta = banco, por la referencia o el nombre; dos iguales sin prueba no se adivinan", () => {
  const datos = { cierres: [cierre({ pedidos: [{ ordenId: "p1", cobrado: 50 }] })], comprobantes: [comp({ origen: "cierre", cierreId: "z1", tienda: "Oferfy", lectura: lectura({}) })], pedidos: [pedido("p1", 50)] };
  assert.equal(con({ ...datos, lineas: [linea({})] }).lineas[0].estado, "conciliado");
  const dos = con({ ...datos, lineas: [linea({}), linea({ id: "l2" })] });
  assert.deepEqual(dos.lineas.map((l) => l.estado), ["por_revisar", "por_revisar"]);
  const conNombre = con({ ...datos, lineas: [linea({}), linea({ id: "l2", descripcion: "BANCA MOVIL TRANSFERENCIA DE JULY VANESSA CALLE" })] });
  assert.deepEqual(conNombre.lineas.map((l) => l.estado), ["por_revisar", "conciliado"]);
});

test("Cierre: si depositó otro monto lo dice con la diferencia y no acredita", () => {
  const r = con({ lineas: [linea({ monto: 45 })], cierres: [cierre({ pedidos: [{ ordenId: "p1", cobrado: 50 }] })], comprobantes: [comp({ origen: "cierre", cierreId: "z1", tienda: "Oferfy", lectura: lectura({ monto: 45 }) })], pedidos: [pedido("p1", 50)] }).lineas[0];
  assert.equal(r.estado, "por_revisar");
  assert.match(r.motivo, /\$5\.00 de menos/);
  assert.deepEqual(r.pedidos.map((p) => p.ordenId), ["p1"], "listos solo si alguien acepta la diferencia");
});

test("BAC: la boleta termina en el n.º de secuencia de la referencia del banco", () => {
  assert.equal(mismaReferencia("900008346", "8346"), true);
  assert.equal(mismaReferencia("900008346", null, "900008346"), true);
  assert.equal(mismaReferencia("900008346", "346"), false);
  assert.equal(mismaReferencia(null, "8346"), false);
});

test("Transferencia: inmediata el mismo día; normal antes de las 12 ese día y después el siguiente hábil", () => {
  const t = (x: Partial<Lectura>) => diasDeTransferencia(lectura({ tipo: "transferencia", ...x }), "bac");
  assert.deepEqual(t({ fecha: "2026-12-04", hora: "10:00" }), { desde: "2026-12-04", hasta: "2026-12-04" });
  assert.deepEqual(t({ fecha: "2026-12-04", hora: "15:00" }), { desde: "2026-12-07", hasta: "2026-12-07" }, "viernes en la tarde → lunes");
  assert.deepEqual(t({ fecha: "2026-12-05", hora: "09:00", inmediata: true }), { desde: "2026-12-05", hasta: "2026-12-07" });
  assert.equal(t({ fecha: null }), null);
});

test("Transferencia: con su comprobante se concilia; un pedido ya cobrado o sin comprobante, no", () => {
  const l = linea({ cuenta: "bac", descripcion: "ACH XPR: ANA MARIA EJEMPLO", monto: 36.98, referencia: "900008346" });
  const c = comp({ ordenId: "p1", lectura: lectura({ tipo: "transferencia", monto: 36.98, inmediata: true, cuenta: "****3500", confirmacion: "8346" }) });
  const p = pedido("p1", 36.98, { tienda: "Nuvo" });
  assert.equal(con({ lineas: [l], comprobantes: [c], pedidos: [p] }).lineas[0].estado, "conciliado");
  assert.equal(con({ lineas: [l], comprobantes: [c], pedidos: [{ ...p, cobrado: true }] }).lineas[0].estado, "por_revisar");
  assert.match(con({ lineas: [l], pedidos: [p] }).lineas[0].motivo, /ningún comprobante/);
});

test("Un mismo pedido no se cobra en dos líneas", () => {
  const c = (id: string, conf: string) => comp({ id, ordenId: "p1", lectura: lectura({ tipo: "transferencia", inmediata: true, confirmacion: conf }) });
  const l = (id: string, ref: string) => linea({ id, descripcion: "ACH XPRESS - ANA", referencia: ref });
  const r = con({ lineas: [l("l1", "11111"), l("l2", "22222")], comprobantes: [c("a", "11111"), c("b", "22222")], pedidos: [pedido("p1", 50)] });
  assert.deepEqual(r.lineas.map((x) => x.estado), ["conciliado", "por_revisar"]);
});

test("Con una sola línea posible, si las dos referencias existen y son distintas queda por revisar; una transferencia sin referencia, también", () => {
  assert.match(otraReferencia("900008346", "77712")!, /el banco dice 900008346 y el comprobante, 77712/);
  assert.equal(otraReferencia("900008346", "8346"), null);
  assert.equal(otraReferencia("900008346", null, "12"), null);
  assert.equal(otraReferencia(null, "77712"), null);
  const transferencia = (ref: string | null, conf: string | null) =>
    con({ lineas: [linea({ cuenta: "bac", descripcion: "ACH XPR: ANA", referencia: ref })], comprobantes: [comp({ ordenId: "p1", lectura: lectura({ tipo: "transferencia", inmediata: true, confirmacion: conf }) })], pedidos: [pedido("p1", 50, { tienda: "Nuvo" })] }).lineas[0];
  assert.equal(transferencia("900008346", "8346").estado, "conciliado");
  // Una imagen sin confirmación (recortada o falsa) no acredita sola con el depósito de otro (28 dic 2026).
  for (const [ref, conf, dice] of [["900008346", null, /Sin referencia en el comprobante:/], [null, "8346", /Sin referencia en el banco:/], [null, null, /en el banco ni en el comprobante/], ["900008346", "346", /Sin referencia en el comprobante:/]] as const) {
    const r = transferencia(ref, conf);
    assert.equal(r.estado, "por_revisar");
    assert.match(r.avisos[0], dice);
    assert.deepEqual(r.pedidos.map((p) => p.ordenId), ["p1"], "propuesta, para que la persona la acepte");
  }
  const distinta = transferencia("900008346", "77712");
  assert.equal(distinta.estado, "por_revisar");
  assert.match(distinta.avisos[0], /La referencia no coincide/);
  assert.deepEqual(distinta.pedidos.map((p) => p.ordenId), ["p1"], "lista por si la persona la acepta");
  // Ni el nombre del repartidor ni el monto del pago de Servientrega valen más que una referencia distinta.
  const boleta = con({ lineas: [linea({ descripcion: "ACH CRE JULY CALLE", referencia: "900008346" })], cierres: [cierre({ pedidos: [{ ordenId: "p1", cobrado: 50 }] })], comprobantes: [comp({ origen: "cierre", cierreId: "z1", tienda: "Oferfy", lectura: lectura({ secuencia: "77712" }) })], pedidos: [pedido("p1", 50)] }).lineas[0];
  assert.equal(boleta.estado, "por_revisar");
  assert.match(boleta.motivo, /la referencia no/);
  const se = con({ lineas: [{ ...red, referencia: "900008346" }], cobros: [guia("1", "p1", 70)], comprobantes: [pagoSE(70, { confirmacion: "77712" })], pedidos: [pedido("p1", 70)] }).lineas[0];
  assert.equal(se.estado, "por_revisar");
  assert.match(se.motivo, /la referencia no coincide/);
});

test("Reconoce al repartidor aunque el banco corte el nombre", () => {
  assert.equal(nombraA("ACH CRE YOSELYN PATRICIA VIANA", "Yoselyn Viaña"), true);
  assert.equal(nombraA("ACH CRE JULY VANESSA CALLE RIV", "July Calle"), true);
  assert.equal(nombraA("ACH CRE LUIS EJEMPLO PRUEBA", "July Calle"), false);
});

test("los pedidos que se escriben a mano", () => {
  assert.deepEqual(pedidosEscritos("#148734, 2174 Kenku\n148734"), [{ numero: "148734", tienda: null }, { numero: "2174", tienda: "Kenku" }]);
  assert.deepEqual(pedidosEscritos("nada"), []);
});

test("las entregas en efectivo de un repartidor salen por tienda y juntas, primero las que suman lo que entró", async () => {
  const { repartosEnEfectivo } = await import("./cobros-tiendas");
  const e = (repartidor: string, dia: string, tienda: string, numero: string | null, cobrado: number) => ({ repartidor, dia, tienda, numero, cobrado });
  const r = repartosEnEfectivo([e("Luis", "2026-12-28", "Kenku", "1", 10.1), e("Luis", "2026-12-28", "Oferfy", "2", 20.2), e("Luis", "2026-12-28", "Kenku", null, 5), e("Ana", "2026-12-28", "Kenku", "3", 40), e("Ana", "2026-12-27", "Kenku", null, 40)], 30.3);
  assert.deepEqual(r.map((x) => [x.repartidor, x.dia, x.tiendas.join("+"), x.suma, x.aparte]), [
    ["Luis", "2026-12-28", "Kenku+Oferfy", 30.3, 1],
    ["Ana", "2026-12-28", "Kenku", 40, 0],
    ["Luis", "2026-12-28", "Oferfy", 20.2, 0],
    ["Luis", "2026-12-28", "Kenku", 10.1, 1],
  ]);
  assert.deepEqual(r[0].pedidos, [{ numero: "1", tienda: "Kenku" }, { numero: "2", tienda: "Oferfy" }]);
});
