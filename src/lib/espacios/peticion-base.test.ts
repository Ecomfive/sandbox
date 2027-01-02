import { test } from "node:test";
import assert from "node:assert/strict";
import { fetchConEspacio, otraLlave } from "./peticion-base";

const A = "00000000-0000-4000-8000-00000000000a";
type Pedida = { url: string; espacio: string | null; todos: string | null };
function falso(respuestas: { status: number; cuerpo: unknown }[] = []) {
  const pedidas: Pedida[] = [];
  const base = (async (u: RequestInfo | URL, i?: RequestInit) => {
    pedidas.push({ url: String(u), espacio: new Headers(i?.headers).get("x-espacio"), todos: new Headers(i?.headers).get("x-espacios-todos") });
    const r = respuestas.shift() ?? { status: 200, cuerpo: [] };
    return new Response(JSON.stringify(r.cuerpo), { status: r.status });
  }) as typeof fetch;
  return { base, pedidas };
}
const URL_T = "https://x.supabase.co/rest/v1/fin_config";

test("cada consulta a la base lleva el espacio de la petición: tablas, vistas y funciones", async () => {
  const { base, pedidas } = falso();
  const f = fetchConEspacio({ activo: () => true, resolver: async () => A, base });
  await f(URL_T);
  await f("https://x.supabase.co/rest/v1/rpc/cualquier_funcion", { method: "POST", body: "{}" });
  assert.deepEqual(pedidas.map((p) => p.espacio), [A, A]);
});
test("sin espacio NO se consulta (ni siquiera sin filtro)", async () => {
  const { base, pedidas } = falso();
  await assert.rejects(fetchConEspacio({ activo: () => true, resolver: async () => null, base })(URL_T), /sin espacio de trabajo/);
  assert.equal(pedidas.length, 0);
});
test("una cabecera puesta por quien llama no vale: manda la de la petición", async () => {
  const { base, pedidas } = falso();
  await fetchConEspacio({ activo: () => true, resolver: async () => A, base })(URL_T, { headers: { "x-espacio": "otro" } });
  assert.equal(pedidas[0].espacio, A);
});
test("el tope de intentos de ingreso va sin espacio; una función que se le parezca, no", async () => {
  const { base } = falso();
  const f = fetchConEspacio({ activo: () => true, resolver: async () => null, base });
  await f("https://x.supabase.co/rest/v1/rpc/limite_peticiones", { method: "POST", body: "{}" });
  await assert.rejects(f("https://x.supabase.co/rest/v1/limite_contadores"), /sin espacio/);
});
test("apagado: la petición sale tal cual, sin preguntar el espacio", async () => {
  const { base, pedidas } = falso();
  await fetchConEspacio({ activo: () => false, resolver: async () => assert.fail("no debía preguntar"), base })(URL_T);
  assert.deepEqual(pedidas, [{ url: URL_T, espacio: null, todos: null }]);
});
test("ver todos los espacios: solo el cliente global, y nunca porque lo diga quien llama; cerrar sesiones sigue yendo con el rol de servicio", async () => {
  const { base, pedidas } = falso();
  const nadie = async () => null;
  const conTrampa = { headers: { "x-espacios-todos": "1", "x-espacio": "otro", apikey: "k" } };
  await fetchConEspacio({ activo: () => false, todos: () => true, resolver: nadie, base })(URL_T);
  await fetchConEspacio({ activo: () => true, resolver: async () => A, base })(URL_T, conTrampa);
  await fetchConEspacio({ activo: () => false, todos: () => false, resolver: nadie, base })(URL_T, conTrampa);
  await fetchConEspacio({ activo: () => false, resolver: nadie, base })("https://x.supabase.co/rest/v1/rpc/cerrar_sesiones_usuario", { method: "POST", body: "{}" });
  assert.deepEqual(pedidas.map((p) => [p.espacio, p.todos]), [[null, "1"], [A, null], [null, null], [null, "1"]]);
});
test("upsert: la llave que es por espacio va completa desde la primera vez; la de otra tabla no cambia", async () => {
  const { base, pedidas } = falso();
  const f = fetchConEspacio({ activo: () => false, resolver: async () => null, base });
  await f("https://x.supabase.co/rest/v1/ven_config?on_conflict=clave", { method: "POST", body: "[]" });
  await f("https://x.supabase.co/rest/v1/tienda_chats_icomfly?on_conflict=tienda_id%2Cconversacion&columns=%22a%22", { method: "POST", body: "[]" });
  await f("https://x.supabase.co/rest/v1/tienda_icomfly?on_conflict=tienda_id", { method: "POST", body: "[]" });
  assert.deepEqual(pedidas.map((p) => new URL(p.url).searchParams.get("on_conflict")), ["workspace_id,clave", "workspace_id,tienda_id,conversacion", "tienda_id"]);
});
test("upsert: si la llave no existe en la base prueba la otra forma, una sola vez; con otro error, no", async () => {
  const sin = { status: 400, cuerpo: { code: "42P10" } };
  let { base, pedidas } = falso([sin]);
  const r = await fetchConEspacio({ activo: () => false, resolver: async () => null, base })("https://x.supabase.co/rest/v1/tabla_de_prueba?on_conflict=clave", { method: "POST", body: "[]" });
  assert.equal(r.status, 200);
  assert.equal(new URL(pedidas[1].url).searchParams.get("on_conflict"), "workspace_id,clave");
  ({ base, pedidas } = falso([sin, sin]));
  assert.equal((await fetchConEspacio({ activo: () => false, resolver: async () => null, base })("https://x.supabase.co/rest/v1/tabla_de_prueba?on_conflict=clave", { method: "POST", body: "[]" })).status, 400);
  assert.equal(pedidas.length, 2);
  ({ base, pedidas } = falso([{ status: 400, cuerpo: { code: "23502" } }]));
  await fetchConEspacio({ activo: () => false, resolver: async () => null, base })("https://x.supabase.co/rest/v1/tabla_de_prueba?on_conflict=clave", { method: "POST", body: "[]" });
  assert.equal(pedidas.length, 1);
  assert.equal(otraLlave(new URL(`${URL_T}?on_conflict=workspace_id,a,b`))?.searchParams.get("on_conflict"), "a,b");
});
