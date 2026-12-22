import { strict as assert } from "node:assert";
import { test } from "node:test";
import { pedidoActual } from "./pedido-actual";

const aviso = { id: 123, name: "#1001", tags: "viejo" };
const token = async () => "t";
const responde = (cuerpo: unknown, ok = true) => (async () => ({ ok, json: async () => cuerpo })) as unknown as typeof fetch;

test("vale el pedido como está ahora en Shopify, no la foto del aviso", async () => {
  const r = await pedidoActual("a.myshopify.com", aviso, token, responde({ order: { id: 123, name: "#1001", tags: "nuevo" } }));
  assert.equal(r.tags, "nuevo");
});

test("si la lectura falla, tarda o trae otro pedido, se usa el aviso", async () => {
  const falla = (async () => {
    throw new Error("sin red");
  }) as unknown as typeof fetch;
  const nunca = (() => new Promise(() => {})) as unknown as typeof fetch;
  for (const pedir of [falla, responde({}, false), responde({ order: { name: "#9999" } })])
    assert.equal(await pedidoActual("a.myshopify.com", aviso, token, pedir), aviso);
  assert.equal(await pedidoActual("a.myshopify.com", aviso, token, nunca, 20), aviso);
});

test("un aviso que no es de un pedido no se consulta", async () => {
  const otro = { order_edit: { order_id: 1 } };
  const prohibido = (async () => assert.fail("no debía consultar")) as unknown as typeof fetch;
  assert.equal(await pedidoActual("a.myshopify.com", otro, token, prohibido), otro);
});
