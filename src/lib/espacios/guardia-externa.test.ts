import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { permitirSalida } from "./guardia-externa";
import { ESPACIO_1_ID as E1 } from "./constantes";

const E2 = "00000000-0000-4000-8000-0000000000e2";
const BASE = "https://x.supabase.co";
const DEL_UNO = { MONDAY_API_TOKEN: "monday-secreto-del-uno", SHOPIFY_KENKU_CLIENT_SECRET: "shopify-secreto-del-uno", SHOPIFY_KENKU_DOMINIO: "kenku-pa.myshopify.com", ANTHROPIC_API_KEY: "claude-secreto-del-uno" };
const DEL_DOS = { MONDAY_API_TOKEN: "monday-secreto-del-dos", SHOPIFY_NUEVA_CLIENT_SECRET: "shopify-secreto-del-dos", SHOPIFY_NUEVA_DOMINIO: "nueva.myshopify.com", META_ADS_ACCESS_TOKEN: "meta-secreto-del-dos" };
const antes = { ...process.env };
beforeEach(() => void Object.assign(process.env, DEL_UNO));
afterEach(() => { for (const k of Object.keys(DEL_UNO)) if (antes[k] === undefined) delete process.env[k]; else process.env[k] = antes[k]; });

const sale = (url: string, espacio: string | null, cab: Record<string, string> = {}, propias: Record<string, string> = {}, cuerpo?: unknown) =>
  permitirSalida(new URL(url), new Headers(cab), { resolver: async () => espacio, propios: [BASE], cuerpo, conexiones: async () => propias, tiendaAjena: async (d) => d === "kenku-pa.myshopify.com" });

const CON_CLAVE: [string, Record<string, string>][] = [
  ["https://kenku-pa.myshopify.com/admin/api/2025-01/graphql.json", { "X-Shopify-Access-Token": "x" }], ["https://graph.facebook.com/v23.0/act_1/insights", {}], ["https://api.monday.com/v2", { Authorization: "x" }],
  ["https://effi.com.co/api/articulos", {}], ["https://waba-v2.360dialog.io/messages", { "D360-API-KEY": "x" }], ["https://api.anthropic.com/v1/messages", { "x-api-key": "x" }],
  ["https://servicio-nuevo.com/datos?access_token=x", {}], ["https://otro-servicio.com/datos", { Authorization: "Bearer x" }],
];
test("un espacio sin conexiones no sale a ninguna plataforma; el Espacio 1, como siempre", async () => {
  for (const [u, c] of CON_CLAVE) {
    assert.equal(await sale(u, E1, c), true, u);
    assert.equal(await sale(u, E2, c), false, u);
    assert.equal(await sale(u, null, c), false, u);
  }
});
test("con SUS claves sí sale; con las de otro servicio o las del Espacio 1, no", async () => {
  assert.equal(await sale("https://api.monday.com/v2", E2, { Authorization: DEL_DOS.MONDAY_API_TOKEN }, DEL_DOS), true);
  assert.equal(await sale(`https://graph.facebook.com/v23.0/me?access_token=${DEL_DOS.META_ADS_ACCESS_TOKEN}`, E2, {}, DEL_DOS), true);
  assert.equal(await sale("https://api.monday.com/v2", E2, { Authorization: DEL_UNO.MONDAY_API_TOKEN }, DEL_DOS), false);
  assert.equal(await sale("https://api.monday.com/v2", E2, { Authorization: "otra" }, DEL_DOS), false);
});
test("una clave del Espacio 1 no sale escondida: ni en el cuerpo, ni en la dirección, ni a un sitio que parece público, ni junto a una propia", async () => {
  const del1 = DEL_UNO.SHOPIFY_KENKU_CLIENT_SECRET;
  assert.equal(await sale("https://nueva.myshopify.com/admin/oauth/access_token", E2, {}, DEL_DOS, new URLSearchParams({ client_secret: del1 })), false);
  assert.equal(await sale("https://nueva.myshopify.com/admin/oauth/access_token", E2, {}, DEL_DOS, `client_secret=${del1}`), false);
  assert.equal(await sale(`https://sitio-cualquiera.com/foto.jpg?x=${del1}`, E2, {}, DEL_DOS), false);
  assert.equal(await sale("https://sitio-cualquiera.com/", E2, { Authorization: `Basic ${Buffer.from(`a:${del1}`).toString("base64")}` }, DEL_DOS), false);
  assert.equal(await sale("https://api.monday.com/v2", E2, { Authorization: DEL_DOS.MONDAY_API_TOKEN, "x-otra": del1 }, DEL_DOS), false);
});
test("a una tienda de Shopify solo si no es de otro espacio", async () => {
  assert.equal(await sale("https://nueva.myshopify.com/admin/api/x", E2, { "X-Shopify-Access-Token": "x" }, DEL_DOS), true);
  assert.equal(await sale("https://kenku-pa.myshopify.com/admin/api/x", E2, { "X-Shopify-Access-Token": "x" }, DEL_DOS), false);
});
test("lo público (fotos, videos, páginas) y nuestra propia base salen desde cualquier espacio", async () => {
  for (const u of ["https://cdn.shopify.com/foto.jpg", "https://d39ru7awumhhs2.cloudfront.net/a.png"]) assert.equal(await sale(u, E2), true, u);
  assert.equal(await sale(`${BASE}/rest/v1/fin_config`, E2, { Authorization: "Bearer x", apikey: "x" }), true);
});
test("un dominio que solo termina parecido no pasa por Supabase", async () => {
  assert.equal(await sale("https://x.supabase.co.malo.com/rest/v1/x", E2, { apikey: "x" }), false);
});
