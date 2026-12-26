import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ETAPAS_COMPRA } from "../../app/(app)/compras/def-compras";
import { ETAPAS_LLEGADA_PUERTO, ETAPAS_LLEGADA_PUERTO_LOTE, esLlegadaPuerto } from "./etapas-puerto";
import { agruparEnLotes, agruparPorLotePuerto, porRecibirEnPuerto, yaRecibidasDePuerto, hrefDeListaPuerto, nombreDeLote, armarAviso, pendientesDeRecibir, yaArchivadas, desdeDeLista, diasDeLista, llegadaDeEtapa, unaPorCompra, pagadoTrasSegundoPago, revisarPago, textoProductos, totalesDeLlegada, filaSinMontos, primerDiaEnPuerto, recepcionSugerida, revisarFechaRecepcion, textoRecepcion, type FilaLlegada } from "./llegadas-avisos";

const fila = (o: Partial<FilaLlegada> = {}): FilaLlegada => ({
  compraId: "c1",
  orden: "OC-0101",
  codigo: "ECOM01-0525",
  productos: [{ codigo: "ACEITE/OREGANO", nombre: "Aceite de orégano" }],
  unidades: 500,
  cajas: 10,
  etiquetasRutas: [],
  segundoPago: 1200,
  pagadoEn: null,
  montoPagado: null,
  pagadoPor: null,
  etapa: "en_bodega",
  ...o,
});

test("el flujo de etapas queda 04 Producción → 05 Tracking → 06 Llegada a Puerto - Lote 1/2/3 → 07 En Bodega → 08 Completado", () => {
  const etiquetas = Object.fromEntries(ETAPAS_COMPRA.map((e) => [e.valor, e.etiqueta]));
  assert.equal(etiquetas.produccion, "04 - En Producción");
  assert.equal(etiquetas.tracking, "05 - Tracking");
  assert.equal(etiquetas.en_bodega, "07 - En Bodega");
  assert.equal(etiquetas.completado, "08 - Completado");
  const orden = ETAPAS_COMPRA.map((e) => e.valor);
  assert.ok(orden.indexOf("tracking") < orden.indexOf("llegada_puerto_lote_1") && orden.indexOf("llegada_puerto_lote_3") < orden.indexOf("en_bodega") && orden.indexOf("en_bodega") < orden.indexOf("completado"));
});

test("«06 - Llegada a Puerto» sola ya no se elige (28 nov 2026), pero se sigue leyendo en compras viejas", () => {
  assert.ok(!ETAPAS_COMPRA.some((e) => (e.valor as string) === "arribo_mercancia"));
  assert.ok(esLlegadaPuerto("arribo_mercancia"));
  const sql = readFileSync(new URL("../../../supabase/migrations/0374_compras_quitar_llegada_puerto.sql", import.meta.url), "utf8");
  assert.match(sql, /set etapa = 'llegada_puerto_lote_1'/);
});

test("la migración acepta todas las etapas y la de las acciones es la misma que la del código", () => {
  const sql = readFileSync(new URL("../../../supabase/migrations/0374_compras_quitar_llegada_puerto.sql", import.meta.url), "utf8");
  const lista = sql.slice(sql.indexOf("add constraint wms_compras_etapa_check"));
  for (const e of ETAPAS_COMPRA) assert.match(lista, new RegExp(`'${e.valor}'`), e.valor);
});

test("solo Llegada a Puerto y En Bodega avisan", () => {
  assert.deepEqual(llegadaDeEtapa("arribo_mercancia"), { tipo: "puerto", evento: "llegada_puerto" });
  assert.deepEqual(llegadaDeEtapa("en_bodega"), { tipo: "bodega", evento: "llegada_bodega" });
  for (const e of ["tracking", "completado", "produccion", "descartado"]) assert.equal(llegadaDeEtapa(e), null, e);
});

test("las etapas por lote avisan igual que Llegada a Puerto y están en la lista de etapas", () => {
  for (const e of ETAPAS_LLEGADA_PUERTO) assert.deepEqual(llegadaDeEtapa(e), { tipo: "puerto", evento: "llegada_puerto" }, e);
  for (const e of ETAPAS_LLEGADA_PUERTO_LOTE) assert.ok(ETAPAS_COMPRA.some((x) => x.valor === e), e);
  const etiquetas = Object.fromEntries(ETAPAS_COMPRA.map((e) => [e.valor, e.etiqueta]));
  assert.equal(etiquetas.llegada_puerto_lote_1, "06 - Llegada a Puerto - Lote 1");
  assert.equal(etiquetas.llegada_puerto_lote_3, "06 - Llegada a Puerto - Lote 3");
  assert.ok(esLlegadaPuerto("llegada_puerto_lote_2") && !esLlegadaPuerto("en_bodega") && !esLlegadaPuerto(null));
});

test("totales: unidades, cajas, por pagar y ya pagado", () => {
  const t = totalesDeLlegada([
    fila(),
    fila({ compraId: "c2", unidades: 300, cajas: null, segundoPago: 800 }),
    fila({ compraId: "c3", unidades: null, cajas: 4, segundoPago: null }),
    fila({ compraId: "c4", pagadoEn: "2026-11-20", montoPagado: 500, segundoPago: 500 }),
  ]);
  assert.equal(t.compras, 4);
  assert.equal(t.unidades, 500 + 300 + 500);
  assert.equal(t.cajas, 10 + 4 + 10);
  assert.equal(t.sinCajas, 1);
  assert.equal(t.porPagar, 1200 + 800);
  assert.equal(t.sinMonto, 1);
  assert.equal(t.pagado, 500);
  assert.equal(t.pendientes, 3);
});

test("el aviso a Logística trae productos, unidades y cajas", () => {
  const a = armarAviso("puerto", [fila(), fila({ compraId: "c2", orden: "OC-0102", productos: [{ codigo: null, nombre: "Crema Nida" }], unidades: 1000, cajas: 25 })]);
  assert.match(a.titulo, /2 compras/);
  assert.match(a.titulo, /1\.500 unidades|1,500 unidades|1500 unidades/);
  assert.match(a.texto, /ACEITE\/OREGANO · Aceite de orégano/);
  assert.match(a.texto, /Crema Nida/);
  assert.match(a.texto, /35 cajas/);
});

test("el aviso a Pagos trae el monto de cada compra y el total", () => {
  const a = armarAviso("bodega", [fila(), fila({ compraId: "c2", segundoPago: 800.5 }), fila({ compraId: "c3", segundoPago: null })]);
  assert.match(a.titulo, /\$2[.,]000\.50|\$2[.,]000,50|\$2000\.50/);
  assert.match(a.texto, /sin monto/);
});

test("un aviso largo se resume con «+N más»", () => {
  const filas = Array.from({ length: 7 }, (_, i) => fila({ compraId: `c${i}` }));
  assert.match(armarAviso("puerto", filas).texto, /\+3 más/);
  assert.match(textoProductos(fila({ productos: [{ codigo: "A", nombre: "a" }, { codigo: "B", nombre: "b" }, { codigo: "C", nombre: "c" }] })), /\+1 más/);
  assert.equal(textoProductos(fila({ productos: [] })), "ECOM01-0525");
});

test("registrar el pago: monto y día válidos, y el pagado a proveedor nunca baja", () => {
  assert.deepEqual(revisarPago("1200,50", "2026-11-16", "2026-11-16"), { monto: 1200.5, dia: "2026-11-16" });
  assert.ok("error" in revisarPago(0, "2026-11-16", "2026-11-16"));
  assert.ok("error" in revisarPago(100, "2026-11-17", "2026-11-16"));
  assert.ok("error" in revisarPago(100, "mañana", "2026-11-16"));
  assert.equal(pagadoTrasSegundoPago(null, 1000, 1200), 2200);
  assert.equal(pagadoTrasSegundoPago(5000, 1000, 1200), 5000);
  assert.equal(pagadoTrasSegundoPago(2000, null, 1200), 2000);
});

test("la lista de todas las llegadas: periodos válidos, desde las 00:00 de Panamá y una vez por compra", () => {
  assert.equal(diasDeLista("30"), 30);
  assert.equal(diasDeLista(["1"]), 1);
  assert.equal(diasDeLista("5"), 7, "un periodo que no existe vuelve al de entrada");
  assert.equal(diasDeLista(undefined), 7);
  assert.equal(desdeDeLista("2026-11-17", 1), "2026-11-17T00:00:00-05:00");
  assert.equal(desdeDeLista("2026-11-17", 7), "2026-11-11T00:00:00-05:00");
  assert.equal(desdeDeLista("2026-03-02", 7), "2026-02-24T00:00:00-05:00");
  const filas = [fila({ compraId: "a", llegadaId: "nueva" }), fila({ compraId: "b" }), fila({ compraId: "a", llegadaId: "vieja" })];
  assert.deepEqual(unaPorCompra(filas).map((f) => [f.compraId, f.llegadaId]), [["a", "nueva"], ["b", undefined]]);
});

test("el aviso de llegada a puerto lleva a la lista; el de bodega conserva su llegada", async () => {
  const { hrefDeAviso, esAvisoDePuerto, RUTA_LISTA_PUERTO } = await import("./llegadas-avisos");
  assert.equal(esAvisoDePuerto("Llega a puerto: 3 compras · 900 unidades"), true);
  assert.equal(esAvisoDePuerto("En bodega: $120.00 por pagar de 1 compra"), false);
  assert.equal(hrefDeAviso("Llega a puerto: 1 compra · 10 unidades", "/llegadas/abc"), RUTA_LISTA_PUERTO);
  assert.equal(hrefDeAviso("En bodega: $120.00 por pagar de 1 compra", "/llegadas/abc"), "/llegadas/abc");
  assert.equal(hrefDeAviso("Llega a puerto: x", "/compras/lista"), "/compras/lista");
});

test("sin ver el segundo pago, la fila llega sin montos ni día del pago, pero dice si se pagó (auditoría, 18 nov 2026)", () => {
  const pagada = filaSinMontos(fila({ pagadoEn: "2026-11-10", montoPagado: 1200, pagadoPor: "Francis" }));
  assert.equal(pagada.segundoPago, null);
  assert.equal(pagada.montoPagado, null);
  assert.equal(pagada.pagadoEn, null);
  assert.equal(pagada.pagada, true);
  assert.equal(filaSinMontos(fila()).pagada, false);
  assert.equal(totalesDeLlegada([pagada, filaSinMontos(fila())]).pendientes, 1);
});

test("lo archivado sale de «por recibir» y se ve aparte, sin perder el orden", () => {
  const lista = [fila({ compraId: "a" }), fila({ compraId: "b", archivadaEn: "2026-11-24T10:00:00Z" }), fila({ compraId: "c", archivadaEn: null }), fila({ compraId: "d", archivadaEn: "2026-11-23T10:00:00Z" })];
  assert.deepEqual(pendientesDeRecibir(lista).map((f) => f.compraId), ["a", "c"]);
  assert.deepEqual(yaArchivadas(lista).map((f) => f.compraId), ["b", "d"]);
});

test("las llegadas se separan en lotes por tandas: las que caen con poco tiempo entre una y otra van juntas", () => {
  // De la más reciente a la más antigua, como las trae la lista.
  const lista = [
    fila({ compraId: "e", llegadaEn: "2026-11-24T13:24:00Z" }),
    fila({ compraId: "d", llegadaEn: "2026-11-24T13:21:30Z" }),
    fila({ compraId: "c", llegadaEn: "2026-11-24T12:15:40Z" }),
    fila({ compraId: "b", llegadaEn: "2026-11-24T12:15:00Z" }),
    fila({ compraId: "a", llegadaEn: "2026-11-24T12:14:10Z" }),
  ];
  const lotes = agruparEnLotes(lista);
  assert.equal(lotes.length, 2);
  assert.deepEqual(lotes[0].filas.map((f) => f.compraId), ["e", "d"]);
  assert.deepEqual(lotes[1].filas.map((f) => f.compraId), ["c", "b", "a"]);
  assert.equal(lotes[1].desde, "2026-11-24T12:14:10Z");
  assert.equal(lotes[1].hasta, "2026-11-24T12:15:40Z");
  assert.equal(lotes[1].clave, "a");
  // Con una brecha muy corta, cada una es su propio lote; vacío, sin lotes.
  assert.equal(agruparEnLotes(lista, 0.01).length, 5);
  assert.deepEqual(agruparEnLotes([]), []);
});

test("una llegada sin fecha forma su propio lote", () => {
  const lotes = agruparEnLotes([fila({ compraId: "a", llegadaEn: "2026-11-24T12:00:00Z" }), fila({ compraId: "b" })]);
  assert.equal(lotes.length, 2);
});

test("el nombre del lote dice el día y la hora de Panamá", () => {
  assert.match(nombreDeLote("2026-11-24T12:14:10Z", "2026-11-24T12:14:50Z"), /^24 nov(\.)? 2026 · 7:14\s?a\.\s?m\.$/);
  assert.match(nombreDeLote("2026-11-24T12:14:10Z", "2026-11-24T12:15:40Z"), /7:14\s?a\.\s?m\. – 7:15\s?a\.\s?m\./);
  assert.equal(nombreDeLote("", ""), "Sin fecha");
});

test("el enlace a la lista usa el periodo que alcanza a todo lo que sigue por recibir", () => {
  const hoy = "2026-11-26";
  assert.equal(hrefDeListaPuerto(hoy, []), "/llegadas?tipo=puerto&dias=7");
  assert.equal(hrefDeListaPuerto(hoy, [fila({ llegadaEn: "2026-11-24T12:00:00Z" })]), "/llegadas?tipo=puerto&dias=7");
  assert.equal(hrefDeListaPuerto(hoy, [fila({ llegadaEn: "2026-11-24T12:00:00Z" }), fila({ llegadaEn: "2026-11-10T12:00:00Z" })]), "/llegadas?tipo=puerto&dias=30");
  assert.equal(hrefDeListaPuerto(hoy, [fila({ llegadaEn: "2026-01-02T12:00:00Z" })]), "/llegadas?tipo=puerto&dias=90");
});

test("por recibir en puerto: sin archivar y todavía en puerto; al pasar a bodega sale sola (5 dic 2026)", () => {
  const lista = [
    fila({ compraId: "a", etapa: "llegada_puerto_lote_1" }),
    fila({ compraId: "b", etapa: "llegada_puerto_lote_1", archivadaEn: "2026-12-01T10:00:00Z" }),
    fila({ compraId: "c", etapa: "en_bodega" }),
    fila({ compraId: "d", etapa: "llegada_puerto_lote_2" }),
    fila({ compraId: "e", etapa: "completado" }),
  ];
  assert.deepEqual(porRecibirEnPuerto(lista).map((f) => f.compraId), ["a", "d"]);
  assert.deepEqual(yaRecibidasDePuerto(lista).map((f) => f.compraId), ["b", "c", "e"]);
});

test("lo que se saca del archivo vuelve a «por recibir» aunque la compra ya esté en bodega o completada", () => {
  const lista = [
    fila({ compraId: "a", etapa: "completado", devuelta: true }),
    fila({ compraId: "b", etapa: "en_bodega" }),
    fila({ compraId: "c", etapa: "llegada_puerto_lote_1", devuelta: true }),
    fila({ compraId: "d", etapa: "completado", devuelta: true, archivadaEn: "2026-12-10T10:00:00Z" }),
  ];
  assert.deepEqual(porRecibirEnPuerto(lista).map((f) => f.compraId), ["a", "c"]);
  assert.deepEqual(yaRecibidasDePuerto(lista).map((f) => f.compraId), ["b", "d"]);
  assert.deepEqual(
    agruparPorLotePuerto(porRecibirEnPuerto(lista)).map((l) => [l.nombre, l.filas.map((f) => f.compraId)]),
    [
      ["Lote 1", ["c"]],
      ["Devueltas del archivo", ["a"]],
    ],
  );
});

test("la lista de puerto va por lote, en orden Lote 1, 2, 3 y sin lotes vacíos", () => {
  const lotes = agruparPorLotePuerto([
    fila({ compraId: "x", etapa: "llegada_puerto_lote_3" }),
    fila({ compraId: "a", etapa: "llegada_puerto_lote_1" }),
    fila({ compraId: "b", etapa: "llegada_puerto_lote_1" }),
    fila({ compraId: "g", etapa: "arribo_mercancia" }),
    fila({ compraId: "z", etapa: "en_bodega" }),
  ]);
  assert.deepEqual(
    lotes.map((l) => [l.nombre, l.filas.map((f) => f.compraId)]),
    [
      ["Lote 1", ["a", "b"]],
      ["Lote 3", ["x"]],
      ["Llegada a puerto (sin lote)", ["g"]],
    ],
  );
  assert.deepEqual(agruparPorLotePuerto([]), []);
});

test("la fecha de recepción: un día real, que no sea futuro ni de hace años", () => {
  const hoy = "2026-12-26";
  assert.deepEqual(revisarFechaRecepcion("2026-12-26", hoy), { dia: "2026-12-26" });
  assert.deepEqual(revisarFechaRecepcion(" 2026-12-09 ", hoy), { dia: "2026-12-09" });
  for (const mala of ["2026-12-27", "0026-12-09", "2026-02-31", "09/12/2026", "", null, undefined, 20261209, "2026-12-09T00:00:00Z"]) assert.ok("error" in revisarFechaRecepcion(mala, hoy), String(mala));
});

test("«Recepcionado» de un lote: un día, un rango, y cuántas faltan", () => {
  const con = (d: string | null) => ({ recepcionadoEl: d });
  assert.equal(textoRecepcion([con("2026-12-09"), con("2026-12-09")]), "9 dic 2026");
  assert.equal(textoRecepcion([con("2026-12-12"), con("2026-12-09")]), "9 dic 2026 – 12 dic 2026");
  assert.equal(textoRecepcion([con("2026-12-09"), con(null), con(null)]), "9 dic 2026 (2 sin fecha)");
  assert.equal(textoRecepcion([con(null)]), "Sin fecha");
  assert.equal(textoRecepcion([]), "Sin fecha");
});

test("al completar se propone la fecha que ya tienen o el día en que se archivó (hora de Panamá); si no coinciden, hoy", () => {
  const hoy = "2026-12-26";
  assert.equal(recepcionSugerida([{ recepcionadoEl: "2026-12-09", archivadaEn: "2026-12-10T15:00:00Z" }], hoy), "2026-12-09");
  // 02:00 UTC del 1 dic todavía es 30 nov en Panamá.
  assert.equal(recepcionSugerida([{ archivadaEn: "2026-12-01T02:00:00Z" }], hoy), "2026-11-30");
  assert.equal(recepcionSugerida([{ recepcionadoEl: "2026-12-09" }, { recepcionadoEl: "2026-12-10" }], hoy), hoy);
  assert.equal(recepcionSugerida([{}], hoy), hoy);
  assert.equal(primerDiaEnPuerto([{ llegadaEn: "2026-12-08T02:00:00Z" }, { llegadaEn: "2026-12-09T15:00:00Z" }]), "2026-12-07");
  assert.equal(primerDiaEnPuerto([{}]), null);
});
