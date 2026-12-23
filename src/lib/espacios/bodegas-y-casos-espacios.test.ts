// Bodegas de «Ajustes por tienda», bodega de los cambios de producto y casos del CRM: hasta el 22 dic 2026 salían vacías por un fallo, así que «el espacio nuevo no ve nada» ahí no
// probaba nada. Aquí el Espacio 1 SÍ ve lo suyo y el espacio 2, recién creado, no ve nada, ni con los ids del otro. Si PGlite no está instalado, se salta.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { obtenerDatosCrm } from "@/app/(app)/crm-dropshippers/datos-crm";
import { bodegaDeTienda } from "@/lib/tienda/cambios-producto-datos";
import { cargarOperacion } from "@/lib/ventas/cargar-operacion";
import { ESPACIO_1_ID } from "./constantes";

const E2 = "00000000-0000-4000-8000-0000000000e2";
let db: any = null;
let servidor: any = null;
let salto: string | undefined;
let uno: SupabaseClient, dos: SupabaseClient;
let pais = "", bodega = "", unidad = "", ds = "", caso = "";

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
  const q = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows[0];
  await db.query(`insert into workspaces(id, nombre) values ($1, 'Espacio 2')`, [E2]);
  pais = (await q(`select id from paises where codigo = 'PA'`)).id;
  // Todo del Espacio 1.
  await db.exec(`select set_config('app.espacio', '${ESPACIO_1_ID}', false)`);
  bodega = (await q(`insert into wms_bodegas (pais_id, nombre, codigo) values ($1, 'Bodega del uno', 'uno-a') returning id`, [pais])).id;
  unidad = (await q(`select id from fin_unidades where workspace_id = $1 limit 1`, [ESPACIO_1_ID])).id;
  await db.query(`insert into ven_tiendas_conexion (unidad_id, dominio, token_cifrado, bodega_id) values ($1, 'uno.myshopify.com', 'x', $2)`, [unidad, bodega]);
  ds = (await q(`insert into dropshippers (nombre, pais_id) values ('Dropshipper del uno', $1) returning id`, [pais])).id;
  await db.query(`insert into dropshipper_paises (dropshipper_id, pais_id) values ($1, $2) on conflict do nothing`, [ds, pais]);
  caso = (await q(`insert into casos_dropshipper (dropshipper_id, pais_id, titulo, tipo) values ($1, $2, 'Caso del uno', 'pedido') returning id`, [ds, pais])).id;
  await db.exec(`select set_config('app.espacio', '', false)`);

  const { crearServidor } = await import("../../../scripts/preview/postgrest.mjs");
  const clave = "x".repeat(64);
  ({ servidor } = await crearServidor(db, { clave, espacios: true }));
  await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", () => listo()));
  const cliente = (espacio: string) => createClient(`http://127.0.0.1:${servidor.address().port}`, clave, { auth: { persistSession: false }, global: { headers: { "x-espacio": espacio } } });
  uno = cliente(ESPACIO_1_ID);
  dos = cliente(E2);
}, { timeout: 240_000 });
after(async () => {
  servidor?.closeAllConnections?.();
  servidor?.close();
  await db?.close();
});

const operacion = async (c: SupabaseClient) => {
  const op = await cargarOperacion(c, [], [], [], [], "2026-12-22");
  assert.ok(!("error" in op), "la operación se carga");
  return op;
};

test("el Espacio 1 ve su bodega, su ajuste y su caso (la prueba detecta)", async (t) => {
  if (salto) return t.skip(salto);
  const op = await operacion(uno);
  assert.ok(op.bodegas.some((b) => b.nombre === "Bodega del uno"));
  assert.equal(op.ajustes[unidad]?.bodegaId, bodega);
  assert.deepEqual(await bodegaDeTienda(uno, unidad), { id: bodega, nombre: "Bodega del uno" });
  assert.deepEqual((await obtenerDatosCrm(uno, pais)).casos.map((c) => [c.titulo, c.dropshipper]), [["Caso del uno", "Dropshipper del uno"]]);
});

test("el espacio 2 recién creado no tiene bodegas, ajustes, dropshippers ni casos, ni pidiéndolos por su id", async (t) => {
  if (salto) return t.skip(salto);
  const op = await operacion(dos);
  assert.deepEqual([op.bodegas, op.ajustes], [[], {}]);
  assert.equal(await bodegaDeTienda(dos, unidad), null);
  for (const datos of [await obtenerDatosCrm(dos, pais), await obtenerDatosCrm(dos, pais, [], ds)]) assert.deepEqual([datos.casos, datos.dropshippers], [[], []]);
  // Lo que pide «pasar a Comercial».
  const { data, error } = await dos.from("casos_dropshipper").select("id, dropshipper_id, dropshipper_paises(dropshippers(responsable_id))").eq("id", caso).maybeSingle();
  assert.deepEqual([data, error], [null, null]);
});
