import assert from "node:assert/strict";
import test from "node:test";
import { idDeOrden, ponerEnEsperaEnShopify } from "./escribir-shopify";

test("el id del aviso de Shopify: el de GraphQL o el número; nada raro", () => {
  assert.equal(idDeOrden({ admin_graphql_api_id: "gid://shopify/Order/6001", id: 6001 }), "gid://shopify/Order/6001");
  assert.equal(idDeOrden({ id: 6002 }), "gid://shopify/Order/6002");
  assert.equal(idDeOrden({ admin_graphql_api_id: "gid://shopify/Customer/1" }), null);
  assert.equal(idDeOrden({}), null);
});

/** Un Shopify de mentira: el buscador todavía no ve el pedido y sus envíos aparecen en la segunda mirada. */
function shopifyDeMentira(t: { after: (f: () => void) => void }, miradas: { id: string; status: string }[][]) {
  const original = globalThis.fetch;
  const pedidas: string[] = [];
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const responder = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
    if (String(url).includes("/oauth/access_token")) return responder({ access_token: "prueba", scope: "write_orders,write_merchant_managed_fulfillment_orders", expires_in: 3600 });
    const { query, variables } = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, string> };
    if (query.includes("orders(first")) {
      pedidas.push("buscar");
      return responder({ data: { orders: { nodes: [] } } });
    }
    if (query.includes("order(id: $id) { id tags }")) {
      pedidas.push("por id");
      return responder({ data: { order: { id: variables.id, tags: [] } } });
    }
    if (query.includes("fulfillmentOrders(first")) {
      pedidas.push("envíos");
      return responder({ data: { order: { fulfillmentOrders: { nodes: miradas.shift() ?? [] } } } });
    }
    pedidas.push("espera");
    return responder({ data: { fulfillmentOrderHold: { userErrors: [] } } });
  }) as typeof fetch;
  return pedidas;
}

test("un pedido recién creado queda en espera: se usa su id y se esperan sus envíos", async (t) => {
  const pedidas = shopifyDeMentira(t, [[], [{ id: "gid://shopify/FulfillmentOrder/1", status: "OPEN" }]]);
  const app = { tienda: "Prueba", dominio: "prueba-espera.myshopify.com", clientId: "abcdefghijkl", clientSecret: "x" };
  assert.equal(await ponerEnEsperaEnShopify(app, "#101", "gid://shopify/Order/101", 0), 1);
  assert.deepEqual(pedidas, ["por id", "envíos", "envíos", "espera"]);
});

test("sin id sigue buscando por número y lo dice si no está", async (t) => {
  const pedidas = shopifyDeMentira(t, []);
  const app = { tienda: "Prueba", dominio: "prueba-sin-id.myshopify.com", clientId: "abcdefghijkl", clientSecret: "x" };
  await assert.rejects(() => ponerEnEsperaEnShopify(app, "#102", null, 0), /No se encontró el pedido #102/);
  assert.deepEqual(pedidas, ["buscar", "buscar"]);
});
