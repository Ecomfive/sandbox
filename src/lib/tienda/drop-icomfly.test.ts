import assert from "node:assert/strict";
import test from "node:test";
import { paginaDeIcomfly, pedidoDeIcomfly, situacionDeDrop } from "./drop-icomfly";

test("lee un pedido de iComfly con sus nombres de campo y descarta lo que no trae número", () => {
  assert.deepEqual(pedidoDeIcomfly({ order_number: "nv1979", status: "Enviado", tracking_status: "EN_TRANSITO", tracking_number: "MLCR1", carrier_name: "Wyn Plataforma Envio" }), {
    numero: "NV1979",
    numeros: ["NV1979"],
    estado: "Enviado",
    guiaEstado: "EN_TRANSITO",
    guia: "MLCR1",
    transportadora: "Wyn Plataforma Envio",
  });
  assert.equal(pedidoDeIcomfly({ status: "Enviado" }), null);
  assert.equal(pedidoDeIcomfly({ order_number: "con espacios raros" }), null);
  assert.equal(pedidoDeIcomfly("x"), null);
});

test("iComfly trae dos números: manda el de Shopify y el propio también encuentra el pedido", () => {
  const p = pedidoDeIcomfly({ order_number: "ORD-55", shopify_display_number: "#NV1979" });
  assert.equal(p?.numero, "NV1979");
  assert.deepEqual(p?.numeros, ["NV1979", "ORD-55"]);
});

test("en qué está la entrega: atención primero, entregado, reparto, tránsito, guía y sin guía", () => {
  assert.equal(situacionDeDrop({ estado: "Enviado", guiaEstado: "DEVOLUCION", guia: "1" }).clave, "devolucion");
  assert.equal(situacionDeDrop({ estado: "Enviado", guiaEstado: "NOVEDAD_ENTREGA", guia: "1" }).atencion, true);
  // «Modificar Dirección» se dice así aunque la guía ya esté generada.
  const m = situacionDeDrop({ estado: "Modificar Dirección", guiaEstado: "GUIA_GENERADA", guia: null });
  assert.equal(m.texto, "Modificar dirección");
  assert.equal(m.atencion, true);
  assert.equal(situacionDeDrop({ estado: "Modificar Dirección", guiaEstado: null, guia: null }).clave, "novedad");
  assert.equal(situacionDeDrop({ estado: "Enviado", guiaEstado: "EN_REPARTO", guia: "1" }).clave, "reparto");
  assert.equal(situacionDeDrop({ estado: "Enviado", guiaEstado: "EN_TRANSITO", guia: "1" }).texto, "En tránsito");
  assert.equal(situacionDeDrop({ estado: "Enviado", guiaEstado: "GUIA_GENERADA", guia: "1" }).texto, "Guía generada");
  assert.equal(situacionDeDrop({ estado: "Entregado", guiaEstado: null, guia: null }).clave, "entregado");
  assert.equal(situacionDeDrop({ estado: "Confirmada", guiaEstado: null, guia: null }).clave, "sin_guia");
  assert.equal(situacionDeDrop(null).clave, "sin_guia");
  // «No entregado» no es entregado.
  assert.equal(situacionDeDrop({ estado: "Enviado", guiaEstado: "NO_ENTREGADO", guia: "1" }).clave, "novedad");
});

test("una página de iComfly: pedidos válidos y si hay más", () => {
  const r = paginaDeIcomfly({ pedidos: [{ order_number: "NV1" }, { sin: "numero" }, { order_number: "NV2", status: "Entregado" }], paginacion: { hay_mas: true } });
  assert.deepEqual(r.pedidos.map((p) => p.numero), ["NV1", "NV2"]);
  assert.equal(r.hayMas, true);
  assert.deepEqual(paginaDeIcomfly(null), { pedidos: [], hayMas: false });
});

test("Logística de Costa Rica: une con iComfly, deja fuera lo entregado y pone la atención primero", async () => {
  const { armarFilasDrop, contarSituaciones, indexarPorNumero, buscarEnIcomfly } = await import("./logistica-drop");
  const ahora = Date.parse("2026-12-16T18:00:00Z");
  const p = (numero: string, creado: string) => ({ id: numero, numero, cliente: null, creado, total: 100, estado: "en_camino" });
  const i = indexarPorNumero([
    { numero: "NV1", numeros: ["NV1", "ORD-1"], estado: "Enviado", guiaEstado: "EN_TRANSITO", guia: "G1", transportadora: "Wyn" },
    { numero: "NV2", numeros: ["NV2"], estado: "Enviado", guiaEstado: "NOVEDAD", guia: "G2", transportadora: "Moovin" },
    { numero: "NV3", numeros: ["NV3"], estado: "Entregado", guiaEstado: null, guia: null, transportadora: null },
  ]);
  const filas = armarFilasDrop([p("NV1", "2026-12-10T12:00:00Z"), p("NV2", "2026-12-14T12:00:00Z"), p("NV3", "2026-12-01T12:00:00Z"), p("NV4", "2026-12-15T12:00:00Z")], i, ahora);
  // NV4 no está en iComfly como pendiente: sale al final como «iComfly no lo lista».
  assert.deepEqual(filas.map((f) => f.numero), ["NV2", "NV1", "NV4"]);
  assert.equal(filas[2].situacion.clave, "sin_datos");
  assert.equal(filas[0].transportadora, "Moovin");
  assert.equal(filas[1].dias, 6);
  assert.deepEqual(contarSituaciones(filas), { total: 3, atencion: 1, enCamino: 1, sinGuia: 0, sinDatos: 1 });
});

test("el cruce acepta el número de iComfly sin el prefijo de la tienda, pero un exacto gana", async () => {
  const { indexarPorNumero, buscarEnIcomfly } = await import("./logistica-drop");
  const exacto = { numero: "NV1985", numeros: ["NV1985"], estado: "Enviado", guiaEstado: null, guia: null, transportadora: null };
  const soloNumero = { numero: "1986", numeros: ["1986", "ORD-9"], estado: "Enviado", guiaEstado: null, guia: "G", transportadora: "Wyn" };
  const i = indexarPorNumero([exacto, soloNumero]);
  assert.equal(buscarEnIcomfly(i, "#nv1985"), exacto);
  assert.equal(buscarEnIcomfly(i, "NV1986"), soloNumero);
  assert.equal(buscarEnIcomfly(i, "NV7777"), null);
});

test("el cruce estricto usa solo el número de Shopify, no el propio de iComfly", async () => {
  const { indexarEstricto, buscarEnIcomfly } = await import("./drop-icomfly");
  const p = { numero: "NV1648", numeros: ["NV1648", "1648", "ORD-9"], estado: "Cancelado", guiaEstado: null, guia: null, transportadora: null };
  const i = indexarEstricto([p]);
  assert.equal(buscarEnIcomfly(i, "NV1648"), p);
  assert.equal(buscarEnIcomfly(i, "#nv1648"), p);
  // El «1648» interno de iComfly no debe cancelar el pedido de otra tienda cuyo número también acaba en 1648 con otro prefijo… ni uno sin relación.
  assert.equal(buscarEnIcomfly(i, "NV1649"), null);
  // Un pedido de iComfly cuyo número interno coincide con los dígitos de otro pedido del sistema no lo cambia.
  const interno = { numero: "NV5000", numeros: ["NV5000", "1700"], estado: "Cancelado", guiaEstado: null, guia: null, transportadora: null };
  assert.equal(buscarEnIcomfly(indexarEstricto([interno]), "NV1700"), null);
});

test("sin guía dice el estado de iComfly", () => {
  assert.equal(situacionDeDrop({ estado: "Pendiente", guiaEstado: null, guia: null }).texto, "Sin guía · iComfly: Pendiente");
});
