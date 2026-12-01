// Las funciones de las migraciones 0378 y 0379 corridas en un Postgres de prueba (PGlite): la regla de unidades, unir por nombre solo cuando está claro y quitar lo que la 0378 unió mal por el
// SKU del Excel. Si PGlite no está instalado (`npm i -D @electric-sql/pglite`), se salta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { packsDeDos, productoSegunUnidades } from "./unidades-pack";

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const CREMA = id(1);
const PACK = id(2);
const MAGNESIO = id(3);
const COLOR = id(4);

type Linea = { o: number; nombre: string; cantidad: number; sku?: string; producto?: string; espera: string | null };

const LINEAS: Linea[] = [
  // Ya unidas.
  { o: 1, nombre: "Crema 2x1", cantidad: 1, producto: PACK, espera: PACK },
  { o: 2, nombre: "Crema 2x1", cantidad: 2, producto: PACK, espera: CREMA },
  { o: 3, nombre: "Crema 2x1", cantidad: 1, sku: "MAL", producto: CREMA, espera: PACK },
  { o: 4, nombre: "Magnesio", cantidad: 1, sku: "MAL", producto: MAGNESIO, espera: MAGNESIO },
  { o: 5, nombre: "Magnesio", cantidad: 1, producto: MAGNESIO, espera: MAGNESIO },
  { o: 6, nombre: "Poco visto", cantidad: 1, producto: CREMA, espera: CREMA },
  { o: 7, nombre: "Afeitadora", cantidad: 1, producto: COLOR, espera: COLOR },
  { o: 8, nombre: "Afeitadora", cantidad: 1, producto: COLOR, espera: COLOR },
  { o: 9, nombre: "Afeitadora", cantidad: 1, producto: COLOR, espera: COLOR },
  // Sin producto.
  { o: 10, nombre: "crema 2x1", cantidad: 1, espera: PACK },
  { o: 11, nombre: "Crema 2x1", cantidad: 3, sku: "NUEVO", espera: CREMA },
  // La 0378 lo une por el SKU «MAL», y la 0379 lo quita.
  { o: 12, nombre: "Delineador", cantidad: 1, sku: "MAL", espera: null },
  { o: 14, nombre: "Afeitadora", cantidad: 1, espera: COLOR },
  // Con ese nombre ya unido antes de la 0378: se queda.
  { o: 13, nombre: "Poco visto", cantidad: 1, espera: CREMA },
  // Revisada a mano: se queda.
  { o: 15, nombre: "Capilox anticaída", cantidad: 1, sku: "DHT", espera: id(5) },
  { o: 16, nombre: "Otro DHT", cantidad: 1, sku: "DHT", producto: id(5), espera: id(5) },
  // Lo que una persona dejó sin unir.
  { o: 17, nombre: "Magnesio", cantidad: 1, sku: "QUITADO", espera: null },
];

test("0378 y 0379: unidades, unir solo por un nombre claro y quitar lo mal unido", async (t) => {
  let PGlite: new () => { exec: (s: string) => Promise<unknown>; query: (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
  try {
    ({ PGlite } = await import(/* webpackIgnore: true */ "@electric-sql/pglite" as string));
  } catch {
    t.skip("PGlite no está instalado");
    return;
  }
  const db = new PGlite();
  await db.exec(`
    create table skus_maestros(id uuid primary key, codigo text, padre_id uuid);
    create table sku_maestro_componentes(combo_id uuid, componente_id uuid, cantidad int);
    create table tienda_variantes(sku text, producto_titulo text, sku_maestro_id uuid, vinculado_por uuid, no_fisico boolean default false);
    create table ven_orden_lineas(orden_id uuid, linea smallint, producto text, cantidad numeric, sku text, sku_maestro_id uuid, es_servicio boolean default false, primary key (orden_id, linea));
  `);
  for (const [i, codigo, padre] of [[1, "CREMA", null], [2, "PACK/CREMA", null], [3, "MAGNESIUM", null], [4, "AFEITADORA/ROSADO", id(9)], [5, "DHT/BLOCKER", null]] as const)
    await db.query("insert into skus_maestros values ($1, $2, $3)", [id(i), codigo, padre]);
  await db.query("insert into sku_maestro_componentes values ($1, $2, 2)", [PACK, CREMA]);
  await db.query("insert into tienda_variantes(sku, vinculado_por) values ('QUITADO', $1)", [id(99)]);
  for (const l of LINEAS) await db.query("insert into ven_orden_lineas(orden_id, linea, producto, cantidad, sku, sku_maestro_id) values ($1, 1, $2, $3, $4, $5)", [id(100 + l.o), l.nombre, l.cantidad, l.sku ?? null, l.producto ?? null]);
  const sql = (ruta: string) => readFileSync(join(process.cwd(), ruta), "utf8");
  await db.exec(sql("supabase/migrations/0378_pedidos_unidades_y_sin_vincular.sql"));
  await db.exec(sql("supabase/migrations/0379_pedidos_quitar_uniones_dudosas.sql"));

  const leer = async () => new Map((await db.query("select orden_id, sku_maestro_id from ven_orden_lineas")).rows.map((r) => [r.orden_id as string, r.sku_maestro_id as string | null]));
  const despues = await leer();
  for (const l of LINEAS) assert.equal(despues.get(id(100 + l.o)), l.espera, `pedido ${l.o}`);

  // Correrla de nuevo no cambia nada.
  await db.exec(sql("supabase/migrations/0379_pedidos_quitar_uniones_dudosas.sql"));
  assert.deepEqual(await leer(), despues);
  const otra = await db.query("select ven_completar_lineas() as r");
  assert.deepEqual(otra.rows[0].r, { por_nombre: 0, a_individual: 0, a_pack: 0 });

  // Un pedido nuevo cuyo nombre solo tiene 2 líneas unidas no se une.
  await db.query("insert into ven_orden_lineas(orden_id, linea, producto, cantidad) values ($1, 1, 'Poco visto', 1)", [id(200)]);
  await db.query("select ven_completar_lineas(array[$1]::uuid[])", [id(200)]);
  assert.equal((await leer()).get(id(200)), null);
  // Ni a una variante, aunque tenga 3 o más.
  await db.query("insert into ven_orden_lineas(orden_id, linea, producto, cantidad) values ($1, 1, 'Afeitadora', 1)", [id(201)]);
  await db.query("select ven_completar_lineas(array[$1]::uuid[])", [id(201)]);
  assert.equal((await leer()).get(id(201)), null);

  // La misma regla de unidades que en TypeScript.
  const packs = packsDeDos([{ comboId: PACK, componenteId: CREMA, cantidad: 2 }]);
  for (const l of LINEAS) if (l.espera) assert.equal(productoSegunUnidades(l.espera, l.cantidad, l.nombre, packs), l.espera, `pedido ${l.o} en TypeScript`);

  // La reversa devuelve lo de antes.
  await db.exec(sql("supabase/rollbacks/0378_rollback.sql"));
  const antes = await leer();
  for (const l of LINEAS) assert.equal(antes.get(id(100 + l.o)), l.producto ?? null, `pedido ${l.o} tras la reversa`);
});
