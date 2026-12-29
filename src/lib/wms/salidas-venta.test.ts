import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  basesDeConteo,
  combosSinComponentes,
  esConteo,
  ultimoConteoPorProducto,
  detalleDeReparticion,
  diaPanama,
  estaAsignado,
  planificarOrden,
  planificarReserva,
  problemaDeLineas,
  repartirEnProductos,
  salidaDe,
  salidaFisica,
  salioEnReparto,
  cuantoVuelve,
  separarPorConteo,
  type AsignacionOrden,
  type Componente,
  type OrdenConciliar,
  type ProductoMaestro,
} from "./salidas-venta";

const linea = (sku: string | null, maestro: string | null, producto = "Producto") => ({ producto, sku, skuMaestroId: maestro, cantidad: 1 });
const orden = (p: Partial<OrdenConciliar> = {}): OrdenConciliar => ({ fase: "despachada", stockReservado: false, stockDescontado: false, salidaEn: "2026-12-21T15:00:00Z", lineas: [linea("A1", "m1")], ...p });

describe("diaPanama", () => {
  it("una fecha sin hora se toma tal cual", () => assert.equal(diaPanama("2026-12-21"), "2026-12-21"));
  it("pasa la hora UTC al día de Panamá", () => {
    assert.equal(diaPanama("2026-12-22T03:00:00Z"), "2026-12-21");
    assert.equal(diaPanama("2026-12-21T15:00:00Z"), "2026-12-21");
  });
  it("sin dato o dato roto devuelve null", () => {
    assert.equal(diaPanama(null), null);
    assert.equal(diaPanama("nada"), null);
  });
});

describe("salidaDe", () => {
  it("toma el primer momento conocido", () => {
    assert.equal(salidaDe({ despachada_en: "a", entregada_en: "b", fecha: "c" }), "a");
    assert.equal(salidaDe({ entregada_en: "b", fecha: "c" }), "b");
    assert.equal(salidaDe({ fecha_envio: "d", fecha: "c" }), "d");
    assert.equal(salidaDe({}), null);
  });
});

describe("planificarOrden", () => {
  const desde = "2026-12-21";
  it("descuenta un pedido que salió desde el corte", () => assert.deepEqual(planificarOrden(orden(), desde), { accion: "despachar" }))
  it("salió aunque en el sistema siga confirmado: manda la carga del delivery", () => assert.deepEqual(planificarOrden(orden({ fase: "confirmada" }), desde), { accion: "despachar" }))
  it("también el entregado y el devuelto: salieron", () => {
    assert.deepEqual(planificarOrden(orden({ fase: "entregada" }), desde), { accion: "despachar" })
    assert.deepEqual(planificarOrden(orden({ fase: "devuelta" }), desde), { accion: "despachar" })
  });
  it("no toca lo que salió antes del corte", () => assert.deepEqual(planificarOrden(orden({ salidaEn: "2026-12-20T20:00:00Z" }), desde), { accion: "nada" }))
  it("el día de corte cuenta completo (hora de Panamá)", () => assert.deepEqual(planificarOrden(orden({ salidaEn: "2026-12-21T05:30:00Z" }), desde), { accion: "despachar" }))
  it("no descuenta dos veces", () => assert.deepEqual(planificarOrden(orden({ stockDescontado: true }), desde), { accion: "nada" }))
  it("sin fecha de salida no adivina", () => assert.deepEqual(planificarOrden(orden({ salidaEn: null }), desde), { accion: "nada" }))
  it("un pedido solo con servicios (sin líneas de producto) no descuenta", () => assert.deepEqual(planificarOrden(orden({ lineas: [] }), desde), { accion: "nada" }))
  it("una línea sin SKU frena todo el pedido y lo dice", () => {
    const p = planificarOrden(orden({ lineas: [linea("A1", "m1"), linea(null, null, "Spray Bee Venom")] }), desde);
    assert.deepEqual(p, { accion: "problema", detalle: "1 línea sin SKU: Spray Bee Venom" })
  });
  it("un SKU sin producto vinculado también frena", () => {
    const p = planificarOrden(orden({ lineas: [linea("ZZ9", null)] }), desde);
    assert.deepEqual(p, { accion: "problema", detalle: "SKU sin producto en el sistema: ZZ9" })
  });
  it("un cancelado que había reservado libera; si no, nada", () => {
    assert.deepEqual(planificarOrden(orden({ fase: "cancelada", stockReservado: true }), desde), { accion: "liberar" })
    assert.deepEqual(planificarOrden(orden({ fase: "cancelada" }), desde), { accion: "nada" })
    assert.deepEqual(planificarOrden(orden({ fase: "cancelada", stockReservado: true, stockDescontado: true }), desde), { accion: "nada" })
  });
});

describe("cuándo salió el paquete", () => {
  const impreso = { fase: "despachada", despachada_en: "2026-12-29T12:00:00Z", fecha: "2026-12-28" };
  it("imprimir el ticket («preparado» en Shopify) no lo saca", () => {
    assert.equal(salidaFisica(impreso, null), null);
    assert.deepEqual(planificarOrden(orden({ salidaEn: salidaFisica(impreso, null) }), "2026-12-21"), { accion: "nada" });
  });
  it("sale cuando lo carga el delivery o lo recoge Servientrega", () => assert.equal(salidaFisica(impreso, "2026-12-30"), "2026-12-30"));
  it("entregado sin otra señal: salió, con la fecha de su ticket (no la de entrega)", () => {
    assert.equal(salidaFisica({ ...impreso, fase: "entregada", entregada_en: "2027-01-08T20:00:00Z" }, null), "2026-12-29T12:00:00Z");
  });
  it("un devuelto sin carga ni recogida no salió (armado que el cliente ya no quiso): no se resta", () => {
    assert.equal(salidaFisica({ ...impreso, fase: "devuelta" }, null), null);
  });
  it("la fila de reparto dice que salió con Recolectado, Entregado, Fallido o Por devolver (POSPUESTO); no sin estado ni de un cambio", () => {
    for (const estado of ["RECOLECTADO", "ENTREGADO", "FALLIDO", "POSPUESTO"]) assert.equal(salioEnReparto({ estado, forma_pago: "EFECTIVO" }), true);
    assert.equal(salioEnReparto({ estado: null }), false);
    assert.equal(salioEnReparto({ estado: "ENTREGADO", forma_pago: "CAMBIO" }), false);
  });
  it("una ruta para un día que todavía no llega no cuenta como salida hasta ese día", () => {
    const fila = { estado: "RECOLECTADO", fecha_despacho: "2026-12-31" };
    assert.equal(salioEnReparto(fila, "2026-12-30"), false);
    assert.equal(salioEnReparto(fila, "2026-12-31"), true);
    assert.equal(salioEnReparto({ ...fila, estado: "POSPUESTO" }, "2026-12-30"), true);
  });
  it("lo recibido en bodega volvió, y si después se rechaza no se vuelve a restar; si salió otra vez, sí", () => {
    assert.equal(salioEnReparto({ estado: "POSPUESTO", recibido_bodega_en: "2026-12-30T14:00:00Z" }), false);
    assert.equal(salidaFisica({ ...impreso, fase: "devuelta" }, "2026-12-31"), "2026-12-31");
  });
  it("un rechazado sigue apartado hasta que se confirme el desarmado", () => {
    const rechazado = { fase: "devuelta", stockReservado: true, stockDescontado: false };
    const a = { deliveryDias: ["2026-12-29"], guiaEn: null, noSalioEn: null, salioEn: null };
    assert.equal(planificarReserva(rechazado, a, "2026-12-28"), "nada");
    assert.equal(planificarReserva(rechazado, { ...a, noSalioEn: "2026-12-29T18:00:00Z" }, "2026-12-28"), "liberar");
    assert.equal(planificarReserva(rechazado, { ...a, deliveryDias: ["2026-12-31"], noSalioEn: "2026-12-29T18:00:00Z" }, "2026-12-28"), "nada");
    assert.equal(planificarReserva(rechazado, { ...a, noSalioEn: "2026-12-29T18:00:00Z", salioEn: "2026-12-30" }, "2026-12-28"), "nada");
  });
});

describe("problemaDeLineas", () => {
  it("todo vinculado: sin problema", () => assert.equal(problemaDeLineas([linea("A", "m")]), null));
  it("junta los dos tipos", () => {
    assert.equal(problemaDeLineas([linea(null, null, "X"), linea(null, null, "Y"), linea("B", null)]), "2 líneas sin SKU: X, Y · SKU sin producto en el sistema: B");
  });
});

describe("corte por producto (conteo del 7 dic)", () => {
  const maestros = new Map<string, ProductoMaestro>([
    ["a", { id: "a", codigo: "A", nombre: "Producto A", tipo: "simple" }],
    ["b", { id: "b", codigo: "B", nombre: "Producto B", tipo: "simple" }],
    ["c", { id: "c", codigo: "C", nombre: "Producto C", tipo: "simple" }],
    ["kit", { id: "kit", codigo: "KIT", nombre: "Kit A+B", tipo: "combo" }],
    ["vacio", { id: "vacio", codigo: "VACIO", nombre: "Combo roto", tipo: "combo" }],
  ]);
  const componentes = new Map<string, Componente[]>([["kit", [{ componenteId: "a", cantidad: 1 }, { componenteId: "b", cantidad: 2 }]]]);
  const l = (maestro: string | null, cantidad = 1) => ({ producto: "x", sku: maestro ? "S" : null, skuMaestroId: maestro, cantidad });

  it("reparte un combo en sus componentes y suma el mismo producto", () => {
    const u = repartirEnProductos([l("kit", 2), l("a", 1)], maestros, componentes);
    assert.deepEqual(Object.fromEntries(u.map((x) => [x.productoId, x.cantidad])), { a: 3, b: 4 });
  });
  it("detecta un combo sin componentes", () => assert.deepEqual(combosSinComponentes([l("vacio"), l("a")], maestros, componentes), ["VACIO"]));
  it("descuenta lo que salió después del conteo", () => {
    const r = separarPorConteo([{ productoId: "a", cantidad: 2 }], "2026-12-10", new Map([["a", "2026-12-07"]]));
    assert.equal(r.aplicar.length, 1);
    assert.equal(r.yaContadas.length + r.sinConteo.length, 0);
  });
  it("lo que salió el mismo día del conteo, o antes, ya está en lo contado", () => {
    const base = new Map([["a", "2026-12-07"]]);
    assert.equal(separarPorConteo([{ productoId: "a", cantidad: 1 }], "2026-12-07", base).yaContadas.length, 1);
    assert.equal(separarPorConteo([{ productoId: "a", cantidad: 1 }], "2026-12-05", base).yaContadas.length, 1);
  });
  it("un producto sin conteo no se descuenta", () => {
    const r = separarPorConteo([{ productoId: "c", cantidad: 3 }], "2026-12-10", new Map());
    assert.equal(r.sinConteo.length, 1);
    assert.equal(r.aplicar.length, 0);
  });
  it("un mismo pedido se parte: cada componente con su conteo", () => {
    const u = repartirEnProductos([l("kit")], maestros, componentes);
    const r = separarPorConteo(u, "2026-12-09", new Map([["a", "2026-12-07"], ["b", "2026-12-09"]]));
    assert.deepEqual(r.aplicar.map((x) => x.productoId), ["a"]);
    assert.deepEqual(r.yaContadas.map((x) => x.productoId), ["b"]);
  });
  it("el detalle nombra lo que no se descuenta, o es null si se descuenta todo", () => {
    const nombre = (id: string) => maestros.get(id)?.nombre ?? id;
    assert.equal(detalleDeReparticion({ aplicar: [{ productoId: "a", cantidad: 1 }], yaContadas: [], sinConteo: [] }, nombre), null);
    const d = detalleDeReparticion({ aplicar: [], yaContadas: [{ productoId: "a", cantidad: 1 }], sinConteo: [{ productoId: "c", cantidad: 1 }] }, nombre);
    assert.match(d ?? "", /Producto A/);
    assert.match(d ?? "", /Sin conteo.*Producto C/);
  });
});

describe("lo que cuenta como conteo", () => {
  it("el Levantamiento, la corrección del físico a mano y «¿Cuánto hay?» cuentan; lo demás no", () => {
    assert.equal(esConteo({ origen: "conteo", tipo: "ajuste", referencia: null }), true);
    assert.equal(esConteo({ origen: "manual", tipo: "ajuste", referencia: "Corrección" }), true);
    assert.equal(esConteo({ origen: "manual", tipo: "ajuste", referencia: "Devolución · corrección" }), false);
    assert.equal(esConteo({ origen: "manual", tipo: "entrada", referencia: "Corrección" }), false);
    assert.equal(esConteo({ origen: "manual", tipo: "ajuste", referencia: "¿Cuánto hay?" }), true);
    assert.equal(esConteo({ origen: "manual", tipo: "ajuste", referencia: "Defectuoso" }), false);
    assert.equal(esConteo({ origen: "manual", tipo: "ajuste", referencia: null }), false);
  });
  it("de cada producto queda el día del último conteo, venga de donde venga", () => {
    const m = (sku: string, creado: string, origen: string, referencia: string | null = null) => ({ sku_maestro_id: sku, creado_en: creado, origen, tipo: "ajuste", referencia });
    const r = ultimoConteoPorProducto([
      m("a", "2026-12-07T12:00:00Z", "conteo"),
      m("a", "2026-12-23T15:00:00Z", "manual", "Corrección"),
      m("b", "2026-12-10T15:00:00Z", "conteo"),
      m("b", "2026-12-20T15:00:00Z", "manual", "Otra cosa"),
    ]);
    assert.equal(r.get("a"), "2026-12-23");
    assert.equal(r.get("b"), "2026-12-10");
  });
  it("lo que salió antes de responder «¿Cuánto hay?» no se vuelve a restar", () => {
    const base = ultimoConteoPorProducto([
      { sku_maestro_id: "lentes", creado_en: "2026-12-07T12:00:00Z", origen: "conteo", tipo: "ajuste", referencia: null },
      { sku_maestro_id: "lentes", creado_en: "2026-12-22T13:55:00Z", origen: "manual", tipo: "ajuste", referencia: "¿Cuánto hay?" },
    ]);
    const unidades = [{ productoId: "lentes", cantidad: 1 }];
    assert.deepEqual(separarPorConteo(unidades, "2026-12-09", base), { aplicar: [], yaContadas: unidades, sinConteo: [] });
    assert.deepEqual(separarPorConteo(unidades, "2026-12-23", base).aplicar, unidades);
  });
});

describe("basesDeConteo (sombra con el descuento apagado)", () => {
  const ultimos = new Map([["viejo", "2026-11-25"], ["corte", "2026-12-07"], ["nuevo", "2026-12-24"]]);

  it("apagado no hay nada con qué descontar, pero anota desde el corte de la tienda", () => {
    const b = basesDeConteo(ultimos, "2026-12-07", null);
    assert.equal(b.descontar.size, 0);
    assert.deepEqual([...b.anotar.keys()], ["corte", "nuevo"]);
  });
  it("encendido, descuenta y anota solo con conteos desde esa fecha", () => {
    const b = basesDeConteo(ultimos, "2026-12-07", "2026-12-24");
    assert.deepEqual([...b.descontar.keys()], ["nuevo"]);
    assert.deepEqual(b.anotar, b.descontar);
  });
});

describe("reserva al asignar", () => {
  const nada: AsignacionOrden = { deliveryDias: [], guiaEn: null, noSalioEn: null };
  const conDelivery: AsignacionOrden = { ...nada, deliveryDias: ["2026-12-28"] };
  const pedido = (fase: string, stockReservado = false, stockDescontado = false) => ({ fase, stockReservado, stockDescontado });
  const corte = "2026-12-28";

  it("cuenta el delivery de Monday o la guía de Servientrega desde el corte", () => {
    assert.equal(estaAsignado(conDelivery, corte), true);
    assert.equal(estaAsignado({ ...nada, guiaEn: "2026-12-28T15:00:00Z" }, corte), true);
    assert.equal(estaAsignado(nada, corte), false);
    assert.equal(estaAsignado({ ...nada, deliveryDias: ["2026-12-27"] }, corte), false);
    assert.equal(estaAsignado({ ...nada, guiaEn: "2026-12-27T20:00:00Z" }, corte), false);
  });
  it("«No salió» anula lo de ese día; una asignación posterior vuelve a contar", () => {
    const noSalioEn = "2026-12-28T16:00:00Z";
    assert.equal(estaAsignado({ ...conDelivery, noSalioEn }, corte), false);
    assert.equal(estaAsignado({ ...nada, deliveryDias: ["2026-12-28", "2026-12-29"], noSalioEn }, corte), true);
    assert.equal(estaAsignado({ ...nada, guiaEn: "2026-12-28T15:00:00Z", noSalioEn }, corte), false);
    assert.equal(estaAsignado({ ...nada, guiaEn: "2026-12-28T17:00:00Z", noSalioEn }, corte), true);
  });
  it("reserva el pedido asignado, confirmado o no en el sistema", () => {
    assert.equal(planificarReserva(pedido("confirmada"), conDelivery, corte), "reservar");
    assert.equal(planificarReserva(pedido("por_confirmar"), conDelivery, corte), "reservar");
  });
  it("con el ticket ya impreso y sin cargar, también aparta", () => assert.equal(planificarReserva(pedido("despachada"), conDelivery, corte), "reservar"));
  it("no reserva dos veces, ni lo que ya salió, ni lo cancelado", () => {
    assert.equal(planificarReserva(pedido("confirmada", true), conDelivery, corte), "nada");
    assert.equal(planificarReserva(pedido("despachada"), { ...conDelivery, salioEn: "2026-12-28" }, corte), "nada");
    assert.equal(planificarReserva(pedido("entregada"), conDelivery, corte), "nada");
    assert.equal(planificarReserva(pedido("cancelada", true), conDelivery, corte), "nada");
    assert.equal(planificarReserva(pedido("confirmada", false, true), conDelivery, corte), "nada");
  });
  it("suelta la reserva solo con «No salió»", () => {
    assert.equal(planificarReserva(pedido("confirmada", true), { ...conDelivery, noSalioEn: "2026-12-28T16:00:00Z" }, corte), "liberar");
    assert.equal(planificarReserva(pedido("confirmada", true), nada, corte), "nada");
  });
});

describe("lo que sube al físico cuando un paquete vuelve", () => {
  const base = { pedidas: 2, restadas: 0, conteoDia: "2026-12-30", vueltaDia: "2027-01-05", salidaDia: "2027-01-02" };
  it("lo que el WMS restó, vuelve", () => assert.equal(cuantoVuelve({ ...base, restadas: 2 }), 2));
  it("lo que salió antes del conteo (o ese día) no estaba en él: vuelve", () => {
    assert.equal(cuantoVuelve({ ...base, salidaDia: "2026-12-28" }), 2);
    assert.equal(cuantoVuelve({ ...base, salidaDia: "2026-12-30" }), 2);
  });
  it("salió después del conteo y nunca se restó: sigue adentro, no suma", () => assert.equal(cuantoVuelve(base), 0));
  it("un conteo del día de la vuelta o posterior ya lo incluye", () => {
    assert.equal(cuantoVuelve({ ...base, restadas: 2, conteoDia: "2027-01-05" }), 0);
    assert.equal(cuantoVuelve({ ...base, salidaDia: "2026-12-28", conteoDia: "2027-01-06" }), 0);
  });
  it("sin conteo del producto solo vuelve lo que se restó", () => {
    assert.equal(cuantoVuelve({ ...base, conteoDia: undefined }), 0);
    assert.equal(cuantoVuelve({ ...base, conteoDia: undefined, restadas: 1 }), 1);
  });
});
