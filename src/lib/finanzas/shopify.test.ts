import assert from "node:assert/strict";
import test from "node:test";
import { huella } from "./libro-excel";
import { estadoDeShopify, leerTiendasShopify, metodoDeShopify, ordenDeShopify, reembolsado, siguientePagina } from "./shopify";
import { llaveOrden } from "../ventas/matriz";

const orden = {
  name: "#1001",
  created_at: "2026-09-02T02:30:00Z",
  financial_status: "paid",
  fulfillment_status: "fulfilled",
  total_price: "50.00",
  subtotal_price: "45.00",
  total_discounts: "0.00",
  total_shipping_price_set: { shop_money: { amount: "5.00" } },
  payment_gateway_names: ["Cash on Delivery (COD)"],
  line_items: [{ title: "Producto inventado", quantity: 2, sku: "SKU-1" }],
  refunds: [{ transactions: [{ kind: "refund", status: "success", amount: "10.00" }] }],
  shipping_address: { first_name: "Ana", last_name: "Prueba", phone: "60000000" },
};

test("configuración: solo dominios myshopify.com con token", () => {
  assert.deepEqual(leerTiendasShopify(undefined), []);
  assert.deepEqual(leerTiendasShopify("no json"), []);
  assert.deepEqual(
    leerTiendasShopify(JSON.stringify([{ tienda: "TIENDA", dominio: "mi-tienda.myshopify.com", token: "t" }, { tienda: "X", dominio: "evil.com", token: "t" }, { tienda: "Y", dominio: "y.myshopify.com" }])),
    [{ tienda: "TIENDA", dominio: "mi-tienda.myshopify.com", token: "t" }],
  );
});

test("la orden lleva la misma huella que el importador de Excel y la fecha de Panamá", () => {
  const o = ordenDeShopify("TIENDA", orden)!;
  assert.equal(o.origen_clave, huella(`ventas|${llaveOrden("TIENDA", "#1001")}`));
  // 02:30 UTC del 2 de septiembre son las 21:30 del 1 en Panamá.
  assert.equal(o.fecha, "2026-09-01");
  assert.equal(o.periodo, "2026-09-01");
  assert.equal(o.total, 40);
  assert.equal(o.metodo_pago, "efectivo");
  assert.equal(o.estado_entrega, "en_transito");
  assert.equal(o.lineas[0].cantidad, 2);
  assert.equal(ordenDeShopify("TIENDA", { ...orden, line_items: [] }), null);
});

test("estados, reembolsos y paginación", () => {
  assert.equal(estadoDeShopify({ cancelled_at: "x" }), "cancelada");
  assert.equal(estadoDeShopify({ financial_status: "refunded" }), "devuelta");
  assert.equal(estadoDeShopify({}), "pendiente");
  assert.equal(metodoDeShopify({ payment_gateway_names: ["Yappy"] }), "yappy");
  assert.equal(reembolsado({ refunds: [{ transactions: [{ kind: "refund", status: "failure", amount: "5" }] }] }), 0);
  assert.equal(
    siguientePagina('<https://x.myshopify.com/admin/api/2024-10/orders.json?page_info=a>; rel="previous", <https://x.myshopify.com/admin/api/2024-10/orders.json?page_info=b>; rel="next"'),
    "https://x.myshopify.com/admin/api/2024-10/orders.json?page_info=b",
  );
  assert.equal(siguientePagina('<https://evil.com/x>; rel="next"'), null);
  assert.equal(siguientePagina(null), null);
});

test("Costa Rica: la entrega sale de Shopify (shipment_status delivered) y solo en esas tiendas", async () => {
  const { entregaDeShopify, entregaEnShopify, ordenDeShopify } = await import("./shopify");
  assert.equal(entregaDeShopify("NUVO COSTA RICA"), true);
  assert.equal(entregaDeShopify("Nuvo Costa Rica"), true);
  assert.equal(entregaDeShopify("KENKU"), false);
  const entregado = { fulfillments: [{ status: "success", shipment_status: "delivered", updated_at: "2026-12-14T18:00:00Z", created_at: "2026-12-11T12:00:00Z" }] };
  assert.equal(entregaEnShopify(entregado), "2026-12-14T18:00:00.000Z");
  assert.equal(entregaEnShopify({ fulfillments: [{ status: "success", shipment_status: "in_transit" }] }), null);
  assert.equal(entregaEnShopify({ fulfillments: [] }), null);
  // Un envío cancelado no cuenta; con uno entregado y otro todavía en camino, no está entregado.
  assert.equal(entregaEnShopify({ fulfillments: [{ status: "cancelled", shipment_status: "in_transit" }, ...entregado.fulfillments] }), "2026-12-14T18:00:00.000Z");
  assert.equal(entregaEnShopify({ fulfillments: [...entregado.fulfillments, { status: "success", shipment_status: "in_transit" }] }), null);
  const base = { name: "NV1001", created_at: "2026-12-10T15:00:00-06:00", financial_status: "pending", fulfillment_status: "fulfilled", total_price: "19900", subtotal_price: "19900", line_items: [{ title: "Serum", quantity: 1 }], ...entregado };
  assert.equal(ordenDeShopify("NUVO COSTA RICA", base)?.entregada_shopify_en, "2026-12-14T18:00:00.000Z");
  assert.equal("entregada_shopify_en" in (ordenDeShopify("KENKU", base) ?? {}), false);
});

test("el precio de lista de cada línea es el de Shopify; el otro ya trae su parte del descuento", () => {
  // NV2301 de Nuvo Costa Rica: ₡19.900 y ₡15.900, descuento del pedido ₡11.000 repartido entre las dos líneas.
  const o = ordenDeShopify("Nuvo Costa Rica", {
    name: "#NV2301",
    created_at: "2026-12-31T16:14:00-06:00",
    total_price: "24800.00",
    subtotal_price: "24800.00",
    total_discounts: "11000.00",
    line_items: [
      { title: "Base Corrector", quantity: 1, price: "19900.00", discount_allocations: [{ amount: "6114.53" }] },
      { title: "Polvo Teeth Restoration", quantity: 1, price: "15900.00", discount_allocations: [{ amount: "4885.47" }] },
    ],
  });
  assert.deepEqual(o?.precios_lista, { 1: 19900, 2: 15900 });
  assert.deepEqual(o?.precios, { 1: 13785.47, 2: 11014.53 });
  // Una línea sin precio no inventa uno.
  const sin = ordenDeShopify("Nuvo Costa Rica", { name: "#NV2302", created_at: "2026-12-31T16:14:00-06:00", total_price: "10", line_items: [{ title: "Algo", quantity: 1 }] });
  assert.deepEqual(sin?.precios_lista, {});
});
