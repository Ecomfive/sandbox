import assert from "node:assert/strict";
import { test } from "node:test";
import { estadoDeIcomfly } from "./estado-icomfly";

const respuesta = {
  encontrado: true,
  pedido: { id: 7, order_number: "NV1001", status: "Entregado", tracking_status: "ENTREGADO", tracking_number: "WYN555", carrier_name: "Wyn Plataforma Envio", tipo_recaudo: "con_recaudo", valor_a_recaudar: "25000.00", motivo_cancelacion: "" },
  cliente: { nombre: "Ana", telefono: "8888", email: "a@b.com" },
  envio: { departamento: "San José", ciudad: "Escazú", distrito: "San Rafael", direccion: "200 m norte de la iglesia" },
  linea_de_tiempo: [
    { evento: "Entregado", fecha: "2026-12-14T18:00:00Z" },
    { evento: "Confirmada", fecha: "2026-12-10T15:00:00Z" },
    { evento: "Enviado", fecha: "2026-12-11T12:00:00Z" },
  ],
};

test("lee el estado, la guía, la transportadora, el recaudo y el distrito, y deja la línea de tiempo en orden", () => {
  const r = estadoDeIcomfly(respuesta)!;
  assert.equal(r.estado, "Entregado");
  assert.equal(r.guiaEstado, "Entregado");
  assert.equal(r.transportadora, "Wyn Plataforma Envio");
  assert.equal(r.guia, "WYN555");
  assert.equal(r.recaudo, "con_recaudo");
  assert.equal(r.valorARecaudar, 25000);
  assert.equal(r.distrito, "San Rafael");
  assert.equal(r.entregado, true);
  assert.equal(r.cancelado, false);
  assert.deepEqual(r.linea.map((e) => e.evento), ["Confirmada", "Enviado", "Entregado"]);
});

test("no se lleva nada de contacto del cliente", () => {
  const r = estadoDeIcomfly(respuesta)!;
  assert.ok(!/Ana|8888|a@b\.com|iglesia/.test(JSON.stringify(r)));
});

test("sirve aunque la respuesta venga envuelta; un pedido sin encontrar o una forma rara dan null", () => {
  assert.equal(estadoDeIcomfly({ ok: true, data: respuesta })!.estado, "Entregado");
  assert.equal(estadoDeIcomfly({ encontrado: false }), null);
  assert.equal(estadoDeIcomfly("texto"), null);
  assert.equal(estadoDeIcomfly(null), null);
});

test("una guía en tránsito no es entregado; cancelado se marca; una guía desconocida queda legible", () => {
  const t = estadoDeIcomfly({ pedido: { status: "Enviado", tracking_status: "EN_TRANSITO" } })!;
  assert.equal(t.entregado, false);
  assert.equal(t.guiaEstado, "En tránsito");
  assert.equal(estadoDeIcomfly({ pedido: { status: "Cancelado", motivo_cancelacion: "Cliente no desea" } })!.cancelado, true);
  assert.equal(estadoDeIcomfly({ pedido: { status: "Enviado", tracking_status: "EN_BODEGA_CENTRAL" } })!.guiaEstado, "En bodega central");
  // Solo la guía dice entregado.
  assert.equal(estadoDeIcomfly({ pedido: { status: "Enviado", tracking_status: "ENTREGADO" } })!.entregado, true);
});
