// Las conexiones de cada espacio contra la base con la migración 1209: un espacio nuevo no recibe NINGUNA clave del Espacio 1 ni de otro, aunque se copie la fila; los avisos y las
// tareas automáticas caen en el espacio que toca. El Espacio 1 sigue con las variables del servidor. Si PGlite no está instalado, se salta.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { ESPACIO_1_ID as E1 } from "./constantes";

const E2 = "00000000-0000-4000-8000-0000000000e2", E3 = "00000000-0000-4000-8000-0000000000e3";
let db: any = null, servidor: any = null, salto: string | undefined;
let cred: typeof import("./credenciales"), rutas: typeof import("./rutas-sin-persona"), actual: typeof import("./actual");
const antes = { ...process.env };
const DEL_UNO = { MONDAY_API_TOKEN: "monday-del-uno-xxxx", SHOPIFY_KENKU_DOMINIO: "kenku-pa.myshopify.com", SHOPIFY_KENKU_CLIENT_ID: "id-del-uno", SHOPIFY_KENKU_CLIENT_SECRET: "secreto-del-uno", D360_API_KEY: "whatsapp-del-uno", SMTP_USER: "uno@x.test", SMTP_FROM: "Empresa Uno <uno@x.test>", ANTHROPIC_API_KEY: "ia-del-uno" };

before(async () => {
  try {
    const { crearBaseConReintentos } = await import("../../../scripts/multiespacio/base-local.mjs");
    ({ db } = (await crearBaseConReintentos(join(process.cwd(), "supabase/migrations"))) as { db: any });
  } catch (e) {
    // Solo se omite si la computadora no tiene PGlite: cualquier otra falla es una falla.
    if (!/PGlite/.test((e as Error).message)) throw e;
    salto = `PGlite no disponible: ${(e as Error).message.slice(0, 80)}`;
    return;
  }
  const { crearServidor } = await import("../../../scripts/preview/postgrest.mjs");
  const clave = "x".repeat(64);
  ({ servidor } = await crearServidor(db, { clave, espacios: true }));
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", () => listo()));
  Object.assign(process.env, DEL_UNO, {
    MULTIESPACIO_ACTIVO: "1", INTEGRACIONES_TOKEN_KEY: "ab".repeat(32), CRON_SECRET: "secreto-de-los-crons", NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${servidor.address().port}`,
    SUPABASE_SERVICE_ROLE_KEY: clave, NEXT_PUBLIC_SUPABASE_ANON_KEY: clave, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: clave,
  });
  await import("@/lib/supabase/server");
  cred = await import("./credenciales");
  rutas = await import("./rutas-sin-persona");
  actual = await import("./actual");
  await db.query(`insert into workspaces(id, nombre) values ($1, 'Dos'), ($2, 'Tres')`, [E2, E3]);
  await guardar(E2, "monday", "", "MONDAY_API_TOKEN", "monday-del-dos-xxxx");
  await guardar(E2, "shopify", "NUEVA", "SHOPIFY_NUEVA_DOMINIO", "nueva.myshopify.com", "shopify:nueva.myshopify.com");
  await guardar(E2, "correo-gmail", "", "SMTP_USER", "dos@x.test");
  await db.query(`insert into espacio_tareas(workspace_id, tarea, activa) values ($1, 'monday', true), ($2, 'monday', false)`, [E2, E3]);
}, { timeout: 240_000 });
after(async () => {
  for (const k of Object.keys(process.env)) if (!(k in antes)) delete process.env[k];
  Object.assign(process.env, antes);
  servidor?.closeAllConnections?.();
  servidor?.close();
  await db?.close();
});
/** Directo a la base como su dueño: el servidor de la prueba deja puesto el rol de la última petición. */
const directo = (sql: string, p: unknown[] = []): Promise<any> =>
  db.transaction(async (tx: any) => {
    await tx.exec("set local session authorization postgres; set local role none; select set_config('app.espacio', '', true)");
    return tx.query(sql, p);
  });
const guardar = (e: string, servicio: string, cual: string, variable: string, valor: string, ruta: string | null = null) =>
  directo(`insert into espacio_conexiones(workspace_id, servicio, cual, variable, valor_cifrado, ruta) values ($1, $2, $3, $4, $5, $6)`, [e, servicio, cual, variable, cred.cifrarConexion(e, variable, valor, cred.claveDeConexiones()!), ruta]);
const en = <T>(e: string, f: () => T) => actual.ejecutarEnEspacio(e, f);
const prueba = (n: string, f: () => Promise<void>) => test(n, async (t) => (salto ? t.skip(salto) : f()));

prueba("el Espacio 1 usa las variables del servidor, tal cual", async () => {
  const c = await en(E1, () => cred.credenciales());
  assert.equal(c, process.env);
  assert.ok(cred.sonLasDelPrincipal(c));
});
prueba("un espacio con lo suyo recibe solo lo suyo; uno recién creado, nada; sin espacio, nada", async () => {
  const dos = await en(E2, () => cred.credenciales());
  assert.equal(dos.MONDAY_API_TOKEN, "monday-del-dos-xxxx");
  assert.equal(dos.SMTP_FROM, "dos@x.test", "el nombre de la otra empresa no firma sus correos");
  const tres = await en(E3, () => cred.credenciales());
  const nadie = await cred.credenciales();
  for (const [quien, c] of [["dos", dos], ["tres", tres], ["nadie", nadie]] as const)
    for (const [k, v] of Object.entries(DEL_UNO)) assert.ok(!Object.values(c).includes(v), `${quien} recibió ${k}`);
  assert.deepEqual(["MONDAY_API_TOKEN", "SHOPIFY_NUEVA_DOMINIO", "SMTP_USER"].filter((k) => tres[k] || nadie[k]), []);
});
prueba("las funciones de cada plataforma siguen al espacio", async () => {
  const { appDeTienda } = await import("@/lib/tienda/shopify-app");
  const { config360 } = await import("@/lib/whatsapp/proveedor");
  assert.equal((await en(E1, () => appDeTienda("Kenku")))?.dominio, "kenku-pa.myshopify.com");
  assert.equal((await en(E1, () => config360()))?.clave, "whatsapp-del-uno");
  for (const e of [E2, E3]) {
    assert.equal(await en(e, () => appDeTienda("Kenku")), null);
    assert.equal(await en(e, () => config360()), null);
    assert.equal(await en(e, () => config360("+50761234567")), null);
  }
});
prueba("una fila copiada a otro espacio, o a otra variable, no abre nada; y ningún espacio guarda en nombre del 1", async () => {
  await directo(`insert into espacio_conexiones(workspace_id, servicio, variable, valor_cifrado) select $1, servicio, variable, valor_cifrado from espacio_conexiones where workspace_id = $2 and variable = 'MONDAY_API_TOKEN'`, [E3, E2]);
  await directo(`insert into espacio_conexiones(workspace_id, servicio, variable, valor_cifrado) select workspace_id, 'effi', 'EFFI_API_KEY', valor_cifrado from espacio_conexiones where workspace_id = $1 and variable = 'MONDAY_API_TOKEN'`, [E2]);
  for (const e of [E2, E3]) cred.olvidarCredenciales(e);
  assert.equal((await en(E3, () => cred.credenciales())).MONDAY_API_TOKEN, undefined);
  assert.equal((await en(E2, () => cred.credenciales())).EFFI_API_KEY, undefined);
  await assert.rejects(() => guardar(E1, "monday", "", "MONDAY_API_TOKEN", "x"), /no_principal/);
  await assert.rejects(() => guardar(E3, "shopify", "OTRA", "SHOPIFY_OTRA_DOMINIO", "nueva.myshopify.com", "shopify:nueva.myshopify.com"), /unique|duplicate/i);
  const { createServiceClient } = await import("@/lib/supabase/server");
  for (const [e, n] of [[E1, 0], [E2, 4], [E3, 1]] as const) assert.equal((await en(e, async () => createServiceClient().from("espacio_conexiones").select("id"))).data?.length, n);
});
prueba("un espacio apagado se queda sin conexiones", async () => {
  await directo(`update workspaces set activo = false where id = $1`, [E2]);
  cred.olvidarCredenciales(E2);
  assert.equal((await en(E2, () => cred.credenciales())).MONDAY_API_TOKEN, undefined);
  await directo(`update workspaces set activo = true where id = $1`, [E2]);
  cred.olvidarCredenciales(E2);
});

const donde = async (r: Response) => (r.ok ? ((await r.json()) as { en: string }).en : r.status);
const diceDonde = async () => Response.json({ en: await actual.espacioDeLaPeticion() });
const pedir = (url: string, cab: Record<string, string> = {}) => new Request(`https://app.test${url}`, { headers: cab });
prueba("los avisos caen en el espacio dueño; los de siempre, en el 1", async () => {
  const tienda = rutas.enEspacioDelAviso(rutas.espacioDeLaTienda, diceDonde);
  assert.equal(await donde(await tienda(pedir("/x", { "x-shopify-shop-domain": "nueva.myshopify.com" }))), E2);
  assert.equal(await donde(await tienda(pedir("/x", { "x-shopify-shop-domain": "kenku-pa.myshopify.com" }))), E1);
  assert.equal(await donde(await tienda(pedir("/x", { "x-shopify-shop-domain": "nadie.myshopify.com" }))), E1);
  const palabra = rutas.enEspacioDelAviso(rutas.espacioDeLaPalabra, diceDonde);
  assert.equal(await donde(await palabra(pedir(`/api/whatsapp/360dialog/${rutas.palabraDelEspacio(E2, "a".repeat(64))}`))), E2);
  assert.equal(await donde(await palabra(pedir("/api/whatsapp/360dialog/la-palabra-de-siempre"))), E1);
  const direccion = rutas.enEspacioDelAviso(rutas.espacioDeLaDireccion, diceDonde);
  assert.equal(await donde(await direccion(pedir(`/x?e=${E3}`))), E3);
  assert.equal(await donde(await direccion(pedir("/x"))), E1);
  for (const raro of ["1", E1, "'; drop table x"]) assert.equal(await donde(await direccion(pedir(`/x?e=${encodeURIComponent(raro)}`))), 404);
});
prueba("una tarea automática corre en otro espacio solo con el secreto y si ese espacio la encendió", async () => {
  const cron = rutas.enCadaEspacio("monday", diceDonde);
  const secreto = { authorization: "Bearer secreto-de-los-crons" };
  assert.equal(await donde(await cron(pedir(`/api/cron/monday?espacio=${E2}`, secreto))), E2);
  assert.equal(await donde(await cron(pedir(`/api/cron/monday?espacio=${E3}`, secreto))), 404, "la tiene apagada");
  assert.equal(await donde(await cron(pedir(`/api/cron/monday?espacio=${E1}`, secreto))), 404);
  assert.equal(await donde(await cron(pedir(`/api/cron/monday?espacio=${E2}`))), E1, "sin el secreto no se elige espacio (y la ruta contesta 401 por su cuenta)");
  assert.equal(await donde(await rutas.enCadaEspacio("effi", diceDonde)(pedir(`/api/cron/effi?espacio=${E2}`, secreto))), 404);
  const f = (await directo(`select workspace_id, ultimo_ok, ultima_en is not null as corrio from espacio_tareas order by workspace_id`)).rows;
  assert.deepEqual(f.map((x: any) => [x.workspace_id, x.ultimo_ok, x.corrio]), [[E2, true, true], [E3, null, false]]);
});
