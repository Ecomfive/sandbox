import { test } from "node:test";
import assert from "node:assert/strict";
import { contarOrigen, marcaDeChat, origenDePedidos, type PedidoDeOrigen } from "./origen-pedido";

const p = (id: string, creado: string, x: Partial<PedidoDeOrigen> = {}): PedidoDeOrigen => ({ id, tienda: "nuvo", creado, cliente: "50760000001", chat: false, anulado: false, ...x });

test("la marca del chat: etiqueta chatbot o icomfly, la nota del bot o la que el sistema guardó", () => {
  assert.equal(marcaDeChat(["CIUDAD", "chatbot"], null, false), true);
  assert.equal(marcaDeChat(["icomfly"], null, false), true);
  assert.equal(marcaDeChat([], "Pedido #1 - Venta por bot - WhatsApp +50760000001", false), true);
  assert.equal(marcaDeChat([], null, true), true);
  // Que iComfly le escriba a un pedido de la página no lo marca.
  assert.equal(marcaDeChat(["releasit_cod_form", "Confirmada", "CIUDAD"], "dejar en portería", false), false);
});

test("lo creado desde el chat es WhatsApp; lo de la página, página", () => {
  const m = origenDePedidos([p("web", "2026-12-01T10:00:00Z", { cliente: "a" }), p("chat", "2026-12-01T11:00:00Z", { cliente: "b", chat: true })]);
  assert.equal(m.get("web"), "shopify");
  assert.equal(m.get("chat"), "bot");
});

test("un reemplazo conserva el origen del pedido anulado, en los dos sentidos y en cadena", () => {
  const m = origenDePedidos([
    p("c", "2026-12-01T12:00:00Z", { chat: true, anulado: true }),
    p("a", "2026-11-30T09:00:00Z", { anulado: true }),
    p("d", "2026-12-02T08:00:00Z"),
    p("x", "2026-12-01T09:00:00Z", { cliente: "otro", chat: true, anulado: true }),
    p("y", "2026-12-01T09:30:00Z", { cliente: "otro" }),
  ]);
  // La página lo creó; iComfly lo volvió a crear (y otra vez): sigue siendo de la página.
  assert.equal(m.get("c"), "shopify");
  assert.equal(m.get("d"), "shopify");
  // Nació en WhatsApp y una asesora lo rehízo en Shopify: sigue siendo de WhatsApp.
  assert.equal(m.get("y"), "bot");
});

test("no es reemplazo si el anterior sigue vivo, pasaron más de 3 días, es de otra tienda o no hay teléfono", () => {
  const m = origenDePedidos([
    p("vivo", "2026-12-01T09:00:00Z"),
    p("segundo", "2026-12-01T10:00:00Z", { chat: true }),
    p("viejo", "2026-11-20T09:00:00Z", { cliente: "v", anulado: true }),
    p("nuevo", "2026-11-28T09:00:00Z", { cliente: "v", chat: true }),
    p("otra", "2026-12-01T09:00:00Z", { cliente: "t", anulado: true }),
    p("otra2", "2026-12-01T10:00:00Z", { cliente: "t", tienda: "kenku", chat: true }),
    p("sin1", "2026-12-01T09:00:00Z", { cliente: null, anulado: true }),
    p("sin2", "2026-12-01T10:00:00Z", { cliente: null, chat: true }),
  ]);
  for (const id of ["segundo", "nuevo", "otra2", "sin2"]) assert.equal(m.get(id), "bot", id);
});

test("cuenta por origen sin los que no lo tienen", () => {
  assert.deepEqual(contarOrigen([{ entrada: "bot" }, { entrada: "shopify" }, { entrada: "shopify" }, { entrada: null }, {}]), { whatsapp: 1, pagina: 2 });
});
