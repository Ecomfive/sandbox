import assert from "node:assert/strict";
import { test } from "node:test";

type Envio = { id: string; status: string; displayStatus: string | null; createdAt: string; deliveredAt: string | null; trackingInfo: { number: string | null }[] };

/** Un Shopify y una base de mentira: guardan lo que se les escribió. */
function mundo(t: { after: (f: () => void) => void }, d: { envios: Envio[]; porPreparar: string }) {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  const hecho = { cancelados: [] as string[], retenidos: 0, notas: [] as string[], avisos: [] as { titulo: string; texto: string }[] };
  let envios = d.envios;
  let fo = d.porPreparar;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const responder = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
    if (String(url).includes("/oauth/access_token")) return responder({ access_token: "prueba", scope: "write_orders,write_merchant_managed_fulfillment_orders", expires_in: 3600 });
    const { query, variables } = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, string> };
    if (query.includes("orders(first: 5")) return responder({ data: { orders: { nodes: [{ id: "gid://shopify/Order/9", name: "#9001", tags: [] }] } } });
    if (query.includes("fulfillmentCancel")) {
      hecho.cancelados.push(variables.id);
      envios = envios.map((e) => ({ ...e, status: "CANCELLED" }));
      fo = "OPEN";
      return responder({ data: { fulfillmentCancel: { userErrors: [] } } });
    }
    if (query.includes("fulfillmentOrderHold")) {
      hecho.retenidos++;
      fo = "ON_HOLD";
      return responder({ data: { fulfillmentOrderHold: { userErrors: [] } } });
    }
    if (query.includes("fulfillmentOrders(first")) return responder({ data: { order: { fulfillmentOrders: { nodes: [{ id: "gid://shopify/FulfillmentOrder/1", status: fo }] } } } });
    return responder({ data: { order: { email: null, cancelledAt: null, fulfillments: envios } } });
  }) as typeof fetch;
  const tablas: Record<string, unknown[]> = {
    perfiles: [{ id: "p1", nombre: "Ana", email: "a", avatar_url: null, rol_id: "r1", activo: true }],
    roles: [{ id: "r1", nombre: "Despacho" }],
    permisos_rol: [{ rol_id: "r1", modulo: "despacho", solo_lectura: false }],
    permisos_persona: [],
  };
  const supabase = {
    from(tabla: string) {
      const filas = tabla === "ven_orden_notas" ? hecho.notas.filter((n) => n.startsWith("Se preparó en Shopify")).map(() => ({ id: "n" })) : (tablas[tabla] ?? []);
      const consulta: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: filas, error: null }).then(ok) };
      for (const m of ["select", "eq", "in", "like", "limit", "order"]) consulta[m] = () => consulta;
      consulta.insert = (x: unknown) => {
        if (tabla === "ven_orden_notas") hecho.notas.push((x as { texto: string }).texto);
        if (tabla === "notificaciones_usuario") hecho.avisos.push(...(x as { titulo: string; texto: string }[]));
        return Promise.resolve({ error: null });
      };
      return consulta;
    },
  };
  return { hecho, supabase: supabase as never };
}

const app = (n: string) => ({ tienda: "Prueba", dominio: `prueba-${n}.myshopify.com`, clientId: "abcdefghijkl", clientSecret: "x" });
const envio = (minutos: number, guia: string | null = null): Envio => ({ id: "gid://shopify/Fulfillment/1", status: "SUCCESS", displayStatus: "FULFILLED", createdAt: new Date(Date.now() - minutos * 60_000).toISOString(), deliveredAt: null, trackingInfo: guia ? [{ number: guia }] : [] });
const pedido = (extra: object = {}) => ({ id: "o1", numero: "#9001", estado_entrega: "en_transito", estado_pago: "PENDING", pago_anticipado_en: "2026-12-28T20:00:00Z", acreditado_en: null, etiquetas: "CONFIRMADO", ...extra });

test("preparado en Shopify sin su pago confirmado: se le quita el «Preparado», vuelve a esperar y se avisa", async (t) => {
  const { vigilarAdelantado } = await import("./adelantado-servidor");
  const { hecho, supabase } = mundo(t, { envios: [envio(3)], porPreparar: "CLOSED" });
  assert.equal(await vigilarAdelantado(supabase, app("deshace"), pedido()), true);
  assert.equal(hecho.cancelados.length, 1);
  assert.equal(hecho.retenidos, 1);
  assert.equal(hecho.avisos.length, 1);
  assert.match(hecho.avisos[0].titulo, /No mandes el pedido #9001/);
});

test("con guía no se toca en Shopify y se avisa una sola vez", async (t) => {
  const { vigilarAdelantado } = await import("./adelantado-servidor");
  const { hecho, supabase } = mundo(t, { envios: [envio(3, "G1")], porPreparar: "CLOSED" });
  assert.equal(await vigilarAdelantado(supabase, app("guia"), pedido()), true);
  assert.equal(await vigilarAdelantado(supabase, app("guia"), pedido()), false);
  assert.deepEqual([hecho.cancelados.length, hecho.retenidos, hecho.avisos.length], [0, 0, 1]);
});

test("ya acreditado, o preparado hace días, no se toca", async (t) => {
  const { vigilarAdelantado } = await import("./adelantado-servidor");
  const { hecho, supabase } = mundo(t, { envios: [envio(3000)], porPreparar: "CLOSED" });
  assert.equal(await vigilarAdelantado(supabase, app("viejo"), pedido()), false);
  assert.equal(await vigilarAdelantado(supabase, app("viejo"), pedido({ acreditado_en: "2026-12-29T22:00:00Z" })), false);
  assert.deepEqual(hecho, { cancelados: [], retenidos: 0, notas: [], avisos: [] });
});

test("sin preparar y sin espera en Shopify, vuelve a quedar en espera", async (t) => {
  const { vigilarAdelantado } = await import("./adelantado-servidor");
  const { hecho, supabase } = mundo(t, { envios: [], porPreparar: "OPEN" });
  assert.equal(await vigilarAdelantado(supabase, app("espera"), pedido({ estado_entrega: "pendiente" })), true);
  assert.equal(await vigilarAdelantado(supabase, app("espera"), pedido({ estado_entrega: "pendiente" })), false);
  assert.deepEqual([hecho.retenidos, hecho.notas.length, hecho.avisos.length], [1, 1, 0]);
});
