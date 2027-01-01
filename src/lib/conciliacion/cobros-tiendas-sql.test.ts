// Las funciones de las migraciones 1230, 1264 y 1277 que guardan Cobros de tiendas de una vez, en un Postgres de prueba (PGlite). Sin PGlite se salta. Correr con
// `PGLITE_DIR=<carpeta de @electric-sql/pglite>` si no está instalado en el proyecto.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

type Base = { exec: (s: string) => Promise<unknown>; query: (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NUVO = id(1), KENKU = id(2), OFERFY = id(3);
const NOMBRES = { [NUVO]: "Nuvo", [KENKU]: "Kenku", [OFERFY]: "Oferfy" };
const linea = (n: number) => id(100 + n), orden = (n: number) => id(200 + n), cobro = (n: number) => id(300 + n), comprobante = (n: number) => id(400 + n);

async function base(): Promise<Base | null> {
  let PGlite: new () => Base;
  try {
    ({ PGlite } = await import(/* webpackIgnore: true */ (process.env.PGLITE_DIR ? join(process.env.PGLITE_DIR, "dist/index.js") : "@electric-sql/pglite") as string));
  } catch {
    return null;
  }
  const db = new PGlite();
  await db.exec(`
    create table fin_unidades(id uuid primary key, nombre text, entidad_id uuid);
    create table ven_ordenes(id uuid primary key);
    create table despacho_cierres(id uuid primary key);
    create table conc_lineas(id uuid primary key, fecha date default '2026-12-10', estado text default 'pendiente', conciliada_en timestamptz, conciliada_por uuid, actualizado_en timestamptz);
    create table conc_pares(id serial primary key, linea_id uuid, estado text, clase text, auto boolean);
    create table conc_fuentes_cobro(id uuid primary key);
    create table fin_tiendas_cuentas(entidad_id uuid, acreedor_unidad_id uuid, deudor_unidad_id uuid, tipo text, fecha date, monto numeric, concepto text, origen text, origen_clave text unique, creado_por uuid, creado_por_nombre text);
    create function espacio_proteger(text) returns void language sql as 'select';
    insert into fin_unidades(id, nombre) values ('${NUVO}', 'NUVO'), ('${KENKU}', 'KENKU'), ('${OFERFY}', 'OFERFY PAN');
  `);
  const sql = readFileSync(join(process.cwd(), "supabase/migrations/1230_cobros_de_tiendas.sql"), "utf8");
  await db.exec(sql.slice(0, sql.indexOf("-- La cuenta de ahorros de BAC donde cae")));
  await db.exec(readFileSync(join(process.cwd(), "supabase/migrations/1264_cobros_transacciones.sql"), "utf8"));
  // Se puede correr dos veces.
  for (let n = 0; n < 2; n++) await db.exec(readFileSync(join(process.cwd(), "supabase/migrations/1277_cobros_varios_pagos_y_propinas.sql"), "utf8"));
  for (let n = 1; n <= 6; n++) await db.query("insert into conc_lineas(id) values ($1)", [linea(n)]);
  for (let n = 1; n <= 6; n++) await db.query("insert into ven_ordenes(id) values ($1)", [orden(n)]);
  for (let n = 1; n <= 4; n++) await db.query("insert into conc_fuentes_cobro(id) values ($1)", [cobro(n)]);
  for (let n = 1; n <= 2; n++) await db.query("insert into cob_comprobantes(id, origen, clave, fuente) values ($1, 'asesor', $2, '{}')", [comprobante(n), `k${n}`]);
  return db;
}
const pedido = (n: number, tienda: string, cobrado: number, x: object = {}) => ({ orden_id: orden(n), numero: String(n), unidad_id: tienda, esperado: cobrado, cobrado, cobro_id: null, comprobante_id: null, ...x });
const datos = (x: object = {}) => ({ estado: "conciliado", metodo: "a_mano", motivo: "m", propias: [NUVO], deudor: NUVO, nombres: NOMBRES, por_nombre: "Carmen", ...x });

test("guardar una línea: todo o nada, una sola vez, y sin pisar lo hecho a mano", async (t) => {
  const db = await base();
  if (!db) return t.skip("PGlite no está instalado");
  const guardar = async (n: number, d: object, auto = false) => (await db.query("select cob_guardar_linea($1, $2, $3) r", [linea(n), JSON.stringify(d), auto])).rows[0].r;
  const uno = async (s: string, p: unknown[] = []) => (await db.query(s, p)).rows[0];

  assert.equal(await guardar(1, datos({ pedidos: [pedido(1, NUVO, 10, { cobro_id: cobro(1), comprobante_id: comprobante(1) })], cobros: [cobro(1)], comprobantes: [comprobante(1)] })), true);
  assert.equal((await uno("select estado from conc_lineas where id = $1", [linea(1)])).estado, "conciliada");
  assert.equal((await uno("select linea_id from cob_comprobantes where id = $1", [comprobante(1)])).linea_id, linea(1));

  // El segundo pedido ya se cobró: no queda ni el primero, ni la línea, ni el cobro.
  await assert.rejects(guardar(2, datos({ pedidos: [pedido(2, NUVO, 5), pedido(1, NUVO, 5)], cobros: [cobro(2)] })), /COBROS: el pedido #1 ya está cobrado completo/);
  await assert.rejects(guardar(2, datos({ pedidos: [pedido(2, NUVO, 5)], cobros: [cobro(1)] })), /COBROS:/);
  assert.equal((await uno("select count(*)::int n from cob_pedidos where linea_id = $1", [linea(2)])).n, 0);
  assert.equal((await uno("select count(*)::int n from cob_lineas where linea_id = $1", [linea(2)])).n, 0);
  assert.equal((await uno("select linea_id from conc_fuentes_cobro where id = $1", [cobro(2)])).linea_id, null);
  assert.equal((await uno("select estado from conc_lineas where id = $1", [linea(2)])).estado, "pendiente");

  // El cruce llega tarde: la línea 1 ya se concilió a mano y la 3 se cerró en la otra pestaña.
  await db.query("update conc_lineas set estado = 'conciliada' where id = $1", [linea(3)]);
  const revisar = (n: number) => ({ linea_id: linea(n), metodo: null, motivo: "no cruzó", avisos: [], tienda: null, propuesta: null });
  assert.equal((await uno("select cob_anotar_por_revisar($1) n", [JSON.stringify([revisar(1), revisar(2), revisar(3)])])).n, 1);
  assert.equal((await uno("select estado from cob_lineas where linea_id = $1", [linea(1)])).estado, "conciliado");
  assert.equal(await guardar(1, datos()), false);
  assert.equal(await guardar(3, datos(), true), false);

  // Una transacción que alguien asignó mientras corría no vuelve a decir que está sin pedido.
  await db.query("select cob_anotar_sueltos($1)", [JSON.stringify([{ cobro_id: cobro(1), motivo: "x" }, { cobro_id: cobro(2), motivo: "x" }])]);
  assert.deepEqual((await db.query("select cruce_motivo from conc_fuentes_cobro order by id limit 2")).rows.map((r) => r.cruce_motivo), [null, "x"]);
});

test("la deuda entre tiendas se anota al conciliar y al sumar un pedido a mano", async (t) => {
  const db = await base();
  if (!db) return t.skip("PGlite no está instalado");
  const deudas = async () => (await db.query("select acreedor_unidad_id a, deudor_unidad_id d, monto::float m from fin_tiendas_cuentas order by 1")).rows;
  const avisos = async (n: number) => (await db.query("select avisos from cob_lineas where linea_id = $1", [linea(n)])).rows[0].avisos;
  const agregar = async (n: number, d: object) => (await db.query("select cob_agregar_pedidos($1, $2) r", [linea(n), JSON.stringify(d)])).rows[0].r;
  // BAC es de Nuvo: lo de Kenku lo debe Nuvo, y sube si después se suma otro pedido.
  await db.query("select cob_guardar_linea($1, $2, false)", [linea(1), JSON.stringify(datos({ pedidos: [pedido(1, NUVO, 10), pedido(2, KENKU, 5.1)] }))]);
  assert.deepEqual(await deudas(), [{ a: KENKU, d: NUVO, m: 5.1 }]);
  assert.equal(await agregar(1, { pedidos: [pedido(3, KENKU, 2)], propias: [NUVO], deudor: NUVO, nombres: NOMBRES }), true);
  assert.deepEqual(await deudas(), [{ a: KENKU, d: NUVO, m: 7.1 }]);
  assert.deepEqual(await avisos(1), ["$7.10 de Kenku: quedó anotado que Nuvo se los debe"]);
  // Banco General es de dos tiendas: pide elegir y, ya elegida, los siguientes siguen con la misma.
  const general = { propias: [OFERFY, KENKU], deudor: null, nombres: NOMBRES };
  await db.query("select cob_guardar_linea($1, $2, false)", [linea(2), JSON.stringify(datos({ ...general, pedidos: [] }))]);
  await agregar(2, { ...general, pedidos: [pedido(4, NUVO, 3)] });
  assert.deepEqual(await avisos(2), ["Elige qué tienda le debe este dinero: $3.00 de Nuvo"]);
  await db.query("select cob_deuda_de_linea($1, $2, $3, $4, null, 'Carmen')", [linea(2), general.propias, OFERFY, JSON.stringify(NOMBRES)]);
  await agregar(2, { ...general, pedidos: [pedido(5, NUVO, 4)] });
  assert.deepEqual(await avisos(2), ["$7.00 de Nuvo: quedó anotado que Oferfy se los debe"]);
  assert.equal(await agregar(3, { ...general, pedidos: [pedido(6, NUVO, 4)] }), false, "a una línea sin conciliar no se le suma nada");
});

test("desconciliar: no suelta la línea con un pedido a medio acreditar y recuerda los que siguen «Pagado»", async (t) => {
  const db = await base();
  if (!db) return t.skip("PGlite no está instalado");
  const guardar = (d: object, auto = false) => db.query("select cob_guardar_linea($1, $2, $3) r", [linea(1), JSON.stringify(d), auto]);
  const soltar = () => db.query("select cob_desconciliar($1, 'motivo', $2, null, 'Carmen')", [linea(1), ["#1", "#2"]]);
  const siguen = async () => (await db.query("select siguen_pagados s from cob_lineas where linea_id = $1", [linea(1)])).rows[0].s;
  await guardar(datos({ pedidos: [pedido(1, NUVO, 5, { cobro_id: cobro(1) }), pedido(2, KENKU, 5)], cobros: [cobro(1)] }));
  await db.query("update cob_pedidos set acreditando_en = now() where orden_id = $1", [orden(1)]);
  await assert.rejects(soltar(), /todavía hay pedidos acreditados/);
  await db.query("update cob_pedidos set acreditando_en = null");
  await soltar();
  for (const tabla of ["cob_pedidos", "fin_tiendas_cuentas"]) assert.equal((await db.query(`select count(*)::int n from ${tabla}`)).rows[0].n, 0, tabla);
  assert.deepEqual(await siguen(), ["#1", "#2"]);
  assert.equal((await guardar(datos(), true)).rows[0].r, false, "el cruce no la toma sola");
  await guardar(datos({ pedidos: [pedido(1, NUVO, 5)] }));
  assert.deepEqual(await siguen(), ["#2"], "se conserva el aviso del que no se volvió a cobrar");
});

test("la cuenta de MiPOS no se repite: «Punto de venta» ya es esa, y solo se crea si no hay ninguna", async (t) => {
  const db = await base();
  if (!db) return t.skip("PGlite no está instalado");
  const sql = readFileSync(join(process.cwd(), "supabase/migrations/1230_cobros_de_tiendas.sql"), "utf8");
  const desde = sql.indexOf("insert into fin_cuentas");
  const crear = sql.slice(desde, sql.indexOf(";", desde) + 1);
  const nombres = async () => (await db.query("select nombre from fin_cuentas where clase = 'banco' order by nombre")).rows.map((r) => r.nombre);
  await db.exec(`
    create table fin_cuentas(id uuid primary key default gen_random_uuid(), nombre text not null, clase text not null, entidad_id uuid);
    insert into fin_cuentas(nombre, clase) values ('BAC OCEANS', 'banco'), ('BAC · Oceans · Punto de venta', 'banco'), ('TDC BAC OCEANS 0000', 'tarjeta');
  `);
  await db.exec(crear);
  assert.equal((await nombres()).length, 2);
  await db.exec("delete from fin_cuentas where nombre like '%Punto de venta'");
  await db.exec(crear);
  await db.exec(crear);
  assert.deepEqual(await nombres(), ["BAC OCEANS", "BAC OCEANS MIPOS"]);
});

test("un pedido con varios pagos: no se da por completo hasta que la suma da su venta, y al quitar uno vuelve a quedar incompleto", async (t) => {
  const db = await base();
  if (!db) return t.skip("PGlite no está instalado");
  const guardar = (n: number, d: object) => db.query("select cob_guardar_linea($1, $2, false)", [linea(n), JSON.stringify(datos(d))]);
  const pagos = async () => (await db.query("select linea_id l, cobrado::float c, parcial p, acreditado_en is not null a from cob_pedidos where orden_id = $1 order by linea_id", [orden(1)])).rows.map((r) => [r.c, r.p, r.a]);
  const pago = (cobrado: number, parcial: boolean) => pedido(1, NUVO, cobrado, { esperado: 30, parcial });
  await guardar(1, { pedidos: [pago(20, true)] });
  assert.deepEqual(await pagos(), [[20, true, false]]);
  await guardar(2, { pedidos: [pago(9, true)] });
  assert.deepEqual(await pagos(), [[20, true, false], [9, true, false]]);
  await guardar(3, { pedidos: [pago(1, false)] });
  assert.deepEqual(await pagos(), [[20, false, false], [9, false, false], [1, false, false]]);
  await assert.rejects(guardar(4, { pedidos: [pago(1, false)] }), /ya está cobrado completo/);
  // Quitar uno ya acreditado: los otros dejan de estarlo.
  await db.query("update cob_pedidos set acreditado_en = now() where linea_id <> $1", [linea(3)]);
  await db.query("select cob_desconciliar($1, 'm', '{}', null, 'Carmen')", [linea(3)]);
  assert.deepEqual(await pagos(), [[20, true, false], [9, true, false]]);
  // Se acepta que falta un dólar.
  assert.equal((await db.query("select cob_cerrar_incompleto($1, 'acordado', 'Carmen') r", [orden(1)])).rows[0].r, true);
  assert.deepEqual(await pagos(), [[20, false, false], [9, false, false]]);
  // Y si al final llega, entra igual, acreditado como los demás.
  await db.query("update cob_pedidos set acreditado_en = now()");
  await guardar(5, { pedidos: [pago(1, false)] });
  assert.deepEqual((await pagos()).at(-1), [1, false, true]);
  // La reversa no borra un pedido con varios pagos: se detiene.
  await assert.rejects(db.exec(readFileSync(join(process.cwd(), "supabase/rollbacks/1277_rollback.sql"), "utf8")), /varios pagos/);
});

test("la propina no es venta, pero la tienda que recibió el dinero la debe; se puede corregir mientras no esté en un pago semanal", async (t) => {
  const db = await base();
  if (!db) return t.skip("PGlite no está instalado");
  const uno = async (s: string, p: unknown[] = []) => (await db.query(s, p)).rows[0];
  await db.query("select cob_guardar_linea($1, $2, false)", [linea(1), JSON.stringify(datos({ ajuste: 2.01, pedidos: [pedido(1, KENKU, 37, { esperado: 34.99 })] }))]);
  const pago = String((await uno("select id from cob_pedidos")).id);
  const marcar = async (n: number) => (await uno("select cob_marcar_propina($1, $2) r", [pago, n])).r;
  assert.equal(await marcar(2.01), true);
  assert.deepEqual(await uno("select cobrado::float c, propina::float p from cob_pedidos"), { c: 34.99, p: 2.01 });
  assert.equal((await uno("select ajuste from cob_lineas")).ajuste, null);
  await db.query("select cob_deuda_de_linea($1, $2, $3, $4, null, 'x')", [linea(1), [NUVO], NUVO, JSON.stringify(NOMBRES)]);
  assert.equal((await uno("select monto::float m from fin_tiendas_cuentas")).m, 37);
  assert.equal(await marcar(37), false);
  await db.query("update cob_pedidos set propina_semana = '2026-12-31'");
  assert.equal(await marcar(0), false);
  await db.exec(readFileSync(join(process.cwd(), "supabase/rollbacks/1277_rollback.sql"), "utf8"));
  assert.equal((await uno("select cobrado::float c from cob_pedidos")).c, 37);
});
