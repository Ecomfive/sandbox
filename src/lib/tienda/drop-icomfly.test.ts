import assert from "node:assert/strict";
import test from "node:test";
import { paginaDeIcomfly, pedidoDeIcomfly, situacionDeDrop } from "./drop-icomfly";

test("lee un pedido de iComfly con sus nombres de campo y descarta lo que no trae número", () => {
  assert.deepEqual(pedidoDeIcomfly({ order_number: "nv1979", status: "Enviado", tracking_status: "EN_TRANSITO", tracking_number: "MLCR1", carrier_name: "Wyn Plataforma Envio" }), {
    numero: "NV1979",
    estado: "Enviado",
    guiaEstado: "EN_TRANSITO",
    guia: "MLCR1",
    transportadora: "Wyn Plataforma Envio",
  });
  assert.equal(pedidoDeIcomfly({ status: "Enviado" }), null);
  assert.equal(pedidoDeIcomfly({ order_number: "con espacios raros" }), null);
  assert.equal(pedidoDeIcomfly("x"), null);
});

test("en qué está la entrega: atención primero, entregado, reparto, tránsito, guía y sin guía", () => {
  assert.equal(situacionDeDrop({ estado: "Enviado", guiaEstado: "DEVOLUCION", guia: "1" }).clave, "devolucion");
  assert.equal(situacionDeDrop({ estado: "Enviado", guiaEstado: "NOVEDAD_ENTREGA", guia: "1" }).atencion, true);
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
  const { armarFilasDrop, contarSituaciones } = await import("./logistica-drop");
  const ahora = Date.parse("2026-12-16T18:00:00Z");
  const p = (numero: string, creado: string) => ({ id: numero, numero, cliente: null, creado, total: 100, estado: "en_camino" });
  const i = new Map([
    ["NV1", { numero: "NV1", estado: "Enviado", guiaEstado: "EN_TRANSITO", guia: "G1", transportadora: "Wyn" }],
    ["NV2", { numero: "NV2", estado: "Enviado", guiaEstado: "NOVEDAD", guia: "G2", transportadora: "Moovin" }],
    ["NV3", { numero: "NV3", estado: "Entregado", guiaEstado: null, guia: null, transportadora: null }],
  ]);
  const filas = armarFilasDrop([p("NV1", "2026-12-10T12:00:00Z"), p("NV2", "2026-12-14T12:00:00Z"), p("NV3", "2026-12-01T12:00:00Z"), p("NV4", "2026-12-15T12:00:00Z")], i, ahora);
  assert.deepEqual(filas.map((f) => f.numero), ["NV2", "NV1", "NV4"]);
  assert.equal(filas[0].transportadora, "Moovin");
  assert.equal(filas[1].dias, 6);
  assert.deepEqual(contarSituaciones(filas), { total: 3, atencion: 1, enCamino: 1, sinGuia: 1 });
});
