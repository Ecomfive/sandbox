import { test } from "node:test";
import assert from "node:assert/strict";
import { permitirSalida } from "./guardia-externa";
import { ESPACIO_1_ID as E1 } from "./constantes";

const E2 = "00000000-0000-4000-8000-0000000000e2";
const BASE = "https://x.supabase.co";
const sale = (url: string, espacio: string | null, cab: Record<string, string> = {}) => permitirSalida(new URL(url), new Headers(cab), async () => espacio, [BASE]);

test("con una clave de la empresa solo sale el Espacio 1", async () => {
  for (const [u, c] of [
    ["https://kenku-pa.myshopify.com/admin/api/2025-01/graphql.json", { "X-Shopify-Access-Token": "x" }], ["https://graph.facebook.com/v23.0/act_1/insights", {}], ["https://api.monday.com/v2", { Authorization: "x" }],
    ["https://effi.com.co/api/articulos", {}], ["https://waba-v2.360dialog.io/messages", { "D360-API-KEY": "x" }], ["https://oauth2.googleapis.com/token", {}], ["https://api.anthropic.com/v1/messages", { "x-api-key": "x" }],
    ["https://servicio-nuevo.com/datos?access_token=x", {}], ["https://otro-servicio.com/datos", { Authorization: "Bearer x" }],
  ] as [string, Record<string, string>][]) {
    assert.equal(await sale(u, E1, c), true, u);
    assert.equal(await sale(u, E2, c), false, u);
    assert.equal(await sale(u, null, c), false, u);
  }
});
test("lo público (fotos, videos, páginas) y nuestra propia base salen desde cualquier espacio", async () => {
  for (const u of ["https://cdn.shopify.com/foto.jpg", "https://d39ru7awumhhs2.cloudfront.net/a.png"]) assert.equal(await sale(u, E2), true, u);
  assert.equal(await sale(`${BASE}/rest/v1/fin_config`, E2, { Authorization: "Bearer x", apikey: "x" }), true);
});
test("un dominio que solo termina parecido no pasa por Supabase", async () => {
  assert.equal(await sale("https://x.supabase.co.malo.com/rest/v1/x", E2, { apikey: "x" }), false);
});
