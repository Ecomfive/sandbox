import assert from "node:assert/strict";
import test from "node:test";
import { cambiarDireccionEnShopify, cambiarTelefonoEnShopify, idDeOrden, pedidoEnShopify, ponerEnEsperaEnShopify } from "./escribir-shopify";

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
  // Dos búsquedas por número y, de respaldo, la lista de los últimos pedidos (que no pasa por el buscador de Shopify).
  assert.deepEqual(pedidas, ["buscar", "buscar", "buscar"]);
});

test("un pedido que el buscador de Shopify todavía no indexó se encuentra en la lista de los últimos (Nuvo #45918, 17 dic 2026)", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  const consultas: string[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const responder = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
    if (String(url).includes("/oauth/access_token")) return responder({ access_token: "prueba", scope: "write_orders", expires_in: 3600 });
    const { query, variables } = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, string> };
    if (query.includes("sortKey: CREATED_AT")) {
      consultas.push("recientes");
      return responder({ data: { orders: { nodes: [{ id: "gid://shopify/Order/9", name: "#45919", tags: [] }, { id: "gid://shopify/Order/8", name: "#45918", tags: ["POR CONFIRMAR DATOS"] }] } } });
    }
    if (query.includes("orders(first: 5")) {
      consultas.push(`buscador ${variables.q}`);
      return responder({ data: { orders: { nodes: [] } } });
    }
    return responder({ data: {} });
  }) as typeof fetch;
  const app = { tienda: "Nuvo", dominio: "nuvo-reciente.myshopify.com", clientId: "abcdefghijkl", clientSecret: "x" };
  const p = await pedidoEnShopify(app, "#45918");
  assert.equal(p.id, "gid://shopify/Order/8");
  assert.deepEqual(p.tags, ["POR CONFIRMAR DATOS"]);
  assert.deepEqual(consultas, ["buscador name:#45918", "buscador name:45918", "recientes"]);
});

test("cambiarDireccionEnShopify reintenta sin provinceCode si Shopify rechaza ese campo auxiliar", async (t) => {
  const original = globalThis.fetch;
  const envios: Record<string, unknown>[] = [];
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const responder = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
    if (String(url).includes("/oauth/access_token")) return responder({ access_token: "prueba", scope: "write_orders", expires_in: 3600 });
    const { query, variables } = JSON.parse(String(init?.body)) as { query: string; variables: { input?: { shippingAddress?: Record<string, unknown> } } };
    if (query.includes("orders(first")) return responder({ data: { orders: { nodes: [{ id: "gid://shopify/Order/2148", name: "#2148", tags: [] }] } } });
    if (query.includes("shippingAddress {")) {
      return responder({
        data: {
          order: {
            cancelledAt: null,
            shippingAddress: { firstName: "Dori", lastName: "Peres", company: null, city: "David", provinceCode: "4", zip: null, phone: "+50763546752", countryCodeV2: "PA" },
          },
        },
      });
    }
    const dir = variables.input?.shippingAddress ?? {};
    envios.push(dir);
    if ("provinceCode" in dir) {
      return responder({ data: { orderUpdate: { userErrors: [{ field: ["shippingAddress", "provinceCode"], message: "Province is invalid" }] } } });
    }
    return responder({ data: { orderUpdate: { userErrors: [] } } });
  }) as typeof fetch;

  const app = { tienda: "Prueba", dominio: "prueba-dir.myshopify.com", clientId: "abcdefghijkl", clientSecret: "x" };
  await cambiarDireccionEnShopify(app, "#2148", { direccion: "Jardines de la Riviera, casa 172", corregimiento: "David" });
  assert.equal(envios.length, 2);
  assert.equal("provinceCode" in envios[0], true);
  assert.equal("provinceCode" in envios[1], false);
  assert.equal(envios[1].address1, "Jardines de la Riviera, casa 172");
  assert.equal(envios[1].address2, "");
  assert.equal(envios[1].city, "David");
});

test("cambiarDireccionEnShopify usa REST si GraphQL rechaza el país o región", async (t) => {
  const original = globalThis.fetch;
  let putBody: Record<string, unknown> | null = null;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const responder = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
    const u = String(url);
    if (u.includes("/oauth/access_token")) return responder({ access_token: "prueba", scope: "write_orders", expires_in: 3600 });
    if (u.endsWith("/orders/2148.json") && init?.method === "PUT") {
      putBody = JSON.parse(String(init.body)) as Record<string, unknown>;
      return responder({ order: { id: 2148 } });
    }
    const { query } = JSON.parse(String(init?.body)) as { query: string };
    if (query.includes("orders(first")) return responder({ data: { orders: { nodes: [{ id: "gid://shopify/Order/2148", name: "#2148", tags: [] }] } } });
    if (query.includes("shippingAddress {")) {
      return responder({
        data: {
          order: {
            cancelledAt: null,
            shippingAddress: { firstName: "Dori", lastName: "Peres", company: null, city: "Bágala", provinceCode: null, zip: null, phone: "+50763546752", countryCodeV2: null },
          },
        },
      });
    }
    return responder({ data: { orderUpdate: { userErrors: [{ field: ["shippingAddress"], message: "Country/region not supported" }] } } });
  }) as typeof fetch;

  const app = { tienda: "Prueba", dominio: "prueba-rest.myshopify.com", clientId: "abcdefghijkl", clientSecret: "x" };
  await cambiarDireccionEnShopify(app, "#2148", { direccion: "Calle El Bosque 94", corregimiento: "Bágala" });
  assert.deepEqual(putBody, {
    order: { id: 2148, shipping_address: { address1: "Calle El Bosque 94", address2: "", city: "Bágala" } },
  });
});

/** Un Shopify donde el pedido tiene un envío en espera y la retención se suelta (o no) según `sueltaEn` (número de mirada en que deja de estar ON_HOLD; 0 = nunca). */
function shopifyConEspera(t: { after: (f: () => void) => void }, hold: boolean, sueltaEn: number) {
  const original = globalThis.fetch;
  let miradas = 0;
  const liberadas: string[] = [];
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const responder = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
    if (String(url).includes("/oauth/access_token")) return responder({ access_token: "prueba", scope: "write_orders,write_merchant_managed_fulfillment_orders", expires_in: 3600 });
    const { query, variables } = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, string> };
    if (query.includes("fulfillmentOrders(first")) {
      miradas++;
      const sigue = hold && (sueltaEn === 0 || miradas < sueltaEn);
      return responder({ data: { order: { fulfillmentOrders: { nodes: [{ id: "gid://shopify/FulfillmentOrder/7", status: sigue ? "ON_HOLD" : "CLOSED_OR_OPEN" }] } } } });
    }
    liberadas.push(variables.id);
    return responder({ data: { fulfillmentOrderReleaseHold: { userErrors: [] } } });
  }) as typeof fetch;
  return liberadas;
}

test("levantar la espera comprueba que Shopify de verdad la soltó", async (t) => {
  const { liberarEsperaEnShopify } = await import("./escribir-shopify");
  const app = { tienda: "Prueba", dominio: "prueba-liberar.myshopify.com", clientId: "abcdefghijkl", clientSecret: "x" };
  const liberadas = shopifyConEspera(t, true, 3);
  assert.equal(await liberarEsperaEnShopify(app, "#201", "gid://shopify/Order/201", 0), true);
  assert.deepEqual(liberadas, ["gid://shopify/FulfillmentOrder/7"]);
});

test("si el pedido sigue «En espera» después de liberar, lo dice en vez de dar la espera por levantada", async (t) => {
  const { liberarEsperaEnShopify } = await import("./escribir-shopify");
  const app = { tienda: "Prueba", dominio: "prueba-sigue.myshopify.com", clientId: "abcdefghijkl", clientSecret: "x" };
  shopifyConEspera(t, true, 0);
  await assert.rejects(() => liberarEsperaEnShopify(app, "#202", "gid://shopify/Order/202", 0), /sigue con el pedido «En espera»/);
});

test("un pedido sin espera no necesita nada más", async (t) => {
  const { liberarEsperaEnShopify } = await import("./escribir-shopify");
  const app = { tienda: "Prueba", dominio: "prueba-sinespera.myshopify.com", clientId: "abcdefghijkl", clientSecret: "x" };
  const liberadas = shopifyConEspera(t, false, 0);
  assert.equal(await liberarEsperaEnShopify(app, "#203", "gid://shopify/Order/203", 0), true);
  assert.deepEqual(liberadas, []);
});

/** Un Shopify de mentira para el teléfono: guarda cada actualización y deja elegir si la de la dirección falla. */
function shopifyConTelefono(t: { after: (f: () => void) => void }, opciones: { fallaDireccion?: boolean; fallaRest?: boolean; sinDireccion?: boolean }) {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  const hecho = { inputs: [] as Record<string, unknown>[], rest: [] as unknown[] };
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const responder = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
    if (String(url).includes("/oauth/access_token")) return responder({ access_token: "prueba", scope: "write_orders", expires_in: 3600 });
    if (String(url).includes("/orders/") && String(url).endsWith(".json")) {
      hecho.rest.push(JSON.parse(String(init?.body)));
      return opciones.fallaRest ? responder({ errors: "no" }, 422) : responder({ order: {} });
    }
    const { query, variables } = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> };
    if (query.includes("orders(first: 5")) return responder({ data: { orders: { nodes: [{ id: "gid://shopify/Order/77", name: "#2903", tags: [] }] } } });
    if (query.includes("shippingAddress {")) {
      return responder({
        data: { order: { cancelledAt: null, shippingAddress: opciones.sinDireccion ? null : { firstName: "Ana", lastName: "Prueba", company: null, address1: "Calle 1", address2: null, city: "Arraiján", provinceCode: "PA", zip: null, countryCodeV2: "PA" } } },
      });
    }
    const input = variables.input as Record<string, unknown>;
    hecho.inputs.push(input);
    const falla = input.shippingAddress && opciones.fallaDireccion;
    return responder({ data: { orderUpdate: { userErrors: falla ? [{ field: ["shippingAddress"], message: "Country/region not supported" }] : [] } } });
  }) as typeof fetch;
  return hecho;
}

test("cambiarTelefonoEnShopify cambia el teléfono de la dirección de envío y el del pedido", async (t) => {
  const hecho = shopifyConTelefono(t, {});
  const app = { tienda: "Kenku", dominio: "kenku-tel.myshopify.com", clientId: "abcdefghijkl", clientSecret: "x" };
  await cambiarTelefonoEnShopify(app, "#2903", "+50764641958");
  assert.equal(hecho.inputs.length, 2);
  assert.deepEqual((hecho.inputs[0].shippingAddress as Record<string, unknown>).phone, "+50764641958");
  assert.equal((hecho.inputs[0].shippingAddress as Record<string, unknown>).address1, "Calle 1");
  assert.equal(hecho.inputs[1].phone, "+50764641958");
  assert.equal(hecho.rest.length, 0);
});

test("si Shopify rechaza la dirección entera, el teléfono se cambia por REST solo en esa dirección", async (t) => {
  const hecho = shopifyConTelefono(t, { fallaDireccion: true });
  const app = { tienda: "Kenku", dominio: "kenku-tel2.myshopify.com", clientId: "abcdefghijkl", clientSecret: "x" };
  await cambiarTelefonoEnShopify(app, "#2903", "+50764641958");
  assert.deepEqual(hecho.rest, [{ order: { id: 77, shipping_address: { phone: "+50764641958" } } }]);
});

test("si no se puede cambiar el teléfono de la dirección, lanza el error (si no, la próxima lectura devolvería el viejo)", async (t) => {
  const hecho = shopifyConTelefono(t, { fallaDireccion: true, fallaRest: true });
  const app = { tienda: "Kenku", dominio: "kenku-tel3.myshopify.com", clientId: "abcdefghijkl", clientSecret: "x" };
  await assert.rejects(() => cambiarTelefonoEnShopify(app, "#2903", "+50764641958"), /no cambió el teléfono de la dirección/);
  assert.equal(hecho.inputs.filter((i) => i.phone !== undefined).length, 0);
});

test("sin dirección de envío (retiro en tienda) solo se cambia el teléfono del pedido; y un teléfono mal formado no sale", async (t) => {
  const hecho = shopifyConTelefono(t, { sinDireccion: true });
  const app = { tienda: "Kenku", dominio: "kenku-tel4.myshopify.com", clientId: "abcdefghijkl", clientSecret: "x" };
  await cambiarTelefonoEnShopify(app, "#2903", "+50764641958");
  assert.equal(hecho.inputs.length, 1);
  assert.equal(hecho.inputs[0].phone, "+50764641958");
  await assert.rejects(() => cambiarTelefonoEnShopify(app, "#2903", "6464-1958"), /formato válido/);
});

/** Un Shopify donde los envíos del pedido están como diga `estados`; guarda las notas de las esperas que se piden. */
function shopifyConEnvios(t: { after: (f: () => void) => void }, estados: string[]) {
  const original = globalThis.fetch;
  const notas: string[] = [];
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const responder = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { "Content-Type": "application/json" } });
    if (String(url).includes("/oauth/access_token")) return responder({ access_token: "prueba", scope: "write_orders,write_merchant_managed_fulfillment_orders", expires_in: 3600 });
    const { query, variables } = JSON.parse(String(init?.body)) as { query: string; variables: { hold?: { reasonNotes: string } } };
    if (query.includes("fulfillmentOrders(first")) return responder({ data: { order: { fulfillmentOrders: { nodes: estados.map((status, i) => ({ id: `gid://shopify/FulfillmentOrder/${i}`, status })) } } } });
    if (query.includes("{ id tags }")) return responder({ data: { order: { id: "gid://shopify/Order/1", tags: [] } } });
    notas.push(variables.hold?.reasonNotes ?? "");
    return responder({ data: { fulfillmentOrderHold: { userErrors: [] } } });
  }) as typeof fetch;
  return notas;
}

test("un pago por adelantado deja el pedido «En espera» y dice por qué", async (t) => {
  const { retenerPorPagoEnShopify } = await import("./escribir-shopify");
  const app = { tienda: "Prueba", dominio: "prueba-retener.myshopify.com", clientId: "abcdefghijkl", clientSecret: "x" };
  const notas = shopifyConEnvios(t, ["CLOSED", "OPEN"]);
  assert.equal(await retenerPorPagoEnShopify(app, "#301", "gid://shopify/Order/301"), 1);
  assert.equal(notas.length, 1);
  assert.match(notas[0], /Pagado por adelantado/);
});

test("uno que ya estaba «En espera» no se vuelve a poner; uno ya preparado no se da por retenido", async (t) => {
  const { retenerPorPagoEnShopify } = await import("./escribir-shopify");
  const app = (d: string) => ({ tienda: "Prueba", dominio: `${d}.myshopify.com`, clientId: "abcdefghijkl", clientSecret: "x" });
  const notas = shopifyConEnvios(t, ["ON_HOLD"]);
  assert.equal(await retenerPorPagoEnShopify(app("prueba-ya"), "#302", "gid://shopify/Order/302"), 0);
  assert.deepEqual(notas, []);
  shopifyConEnvios(t, ["CLOSED"]);
  await assert.rejects(() => retenerPorPagoEnShopify(app("prueba-salio"), "#303", "gid://shopify/Order/303"), /no puede quedar en espera/);
});
