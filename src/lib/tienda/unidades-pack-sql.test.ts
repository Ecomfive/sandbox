// La función de la migración 0378 corrida en un Postgres de prueba (PGlite): une lo «Sin vincular» solo cuando está claro y aplica la regla de unidades. Si PGlite no está instalado
// (`npm i -D @electric-sql/pglite`), se salta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { packsDeDos, productoSegunUnidades } from "./unidades-pack";

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const CREMA = id(1);
const PACK = id(2);
const JABON = id(3);

type Linea = { o: number; nombre: string; cantidad: number; sku?: string; producto?: string; espera: string | null };

const LINEAS: Linea[] = [
  // Ya unidas (las pruebas de las que no lo están).
  { o: 1, nombre: "Crema 2x1", cantidad: 1, sku: "VIEJO", producto: PACK, espera: PACK },
  { o: 2, nombre: "Crema 2x1", cantidad: 2, producto: PACK, espera: CREMA },
  { o: 3, nombre: "Jabón", cantidad: 1, sku: "J1", producto: JABON, espera: JABON },
  { o: 4, nombre: "Dudoso", cantidad: 1, producto: CREMA, espera: CREMA },
  { o: 5, nombre: "Dudoso", cantidad: 1, producto: JABON, espera: JABON },
  { o: 6, nombre: "Crema suelta 2x1", cantidad: 1, producto: CREMA, espera: PACK },
  // Sin producto.
  { o: 7, nombre: "Otro nombre", cantidad: 2, sku: " viejo ", espera: CREMA },
  { o: 8, nombre: "crema 2x1", cantidad: 1, espera: PACK },
  { o: 9, nombre: "Crema 2x1", cantidad: 3, sku: "NUEVO", espera: CREMA },
  { o: 10, nombre: "Dudoso", cantidad: 1, espera: null },
  { o: 11, nombre: "Jabón", cantidad: 1, sku: "QUITADO", espera: null },
  { o: 12, nombre: "Sin pista", cantidad: 1, espera: null },
];

test("ven_completar_lineas une lo claro y deja las unidades bien", async (t) => {
  let PGlite: new () => { exec: (s: string) => Promise<unknown>; query: (s: string, p?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };
  try {
    ({ PGlite } = await import(/* webpackIgnore: true */ "@electric-sql/pglite" as string));
  } catch {
    t.skip("PGlite no está instalado");
    return;
  }
  const db = new PGlite();
  await db.exec(`
    create table sku_maestro_componentes(combo_id uuid, componente_id uuid, cantidad int);
    create table tienda_variantes(sku text, sku_maestro_id uuid, vinculado_por uuid, no_fisico boolean default false);
    create table ven_orden_lineas(orden_id uuid, linea smallint, producto text, cantidad numeric, sku text, sku_maestro_id uuid, es_servicio boolean default false, primary key (orden_id, linea));
  `);
  await db.query("insert into sku_maestro_componentes values ($1, $2, 2)", [PACK, CREMA]);
  await db.query("insert into tienda_variantes(sku, vinculado_por) values ('QUITADO', $1)", [id(99)]);
  for (const l of LINEAS) await db.query("insert into ven_orden_lineas(orden_id, linea, producto, cantidad, sku, sku_maestro_id) values ($1, 1, $2, $3, $4, $5)", [id(100 + l.o), l.nombre, l.cantidad, l.sku ?? null, l.producto ?? null]);
  await db.exec(readFileSync(join(process.cwd(), "supabase/migrations/0378_pedidos_unidades_y_sin_vincular.sql"), "utf8"));

  const leer = async () => (await db.query("select orden_id, sku_maestro_id from ven_orden_lineas")).rows;
  const despues = new Map((await leer()).map((r) => [r.orden_id as string, r.sku_maestro_id as string | null]));
  for (const l of LINEAS) assert.equal(despues.get(id(100 + l.o)), l.espera, `pedido ${l.o}`);

  // Correrla de nuevo no cambia nada.
  const otra = await db.query("select ven_completar_lineas() as r");
  assert.deepEqual(otra.rows[0].r, { por_sku: 0, por_nombre: 0, a_individual: 0, a_pack: 0 });

  // La misma regla de unidades que en TypeScript.
  const packs = packsDeDos([{ comboId: PACK, componenteId: CREMA, cantidad: 2 }]);
  for (const l of LINEAS) if (l.espera) assert.equal(productoSegunUnidades(l.espera, l.cantidad, l.nombre, packs), l.espera, `pedido ${l.o} en TypeScript`);

  // La reversa devuelve lo de antes.
  await db.exec(readFileSync(join(process.cwd(), "supabase/rollbacks/0378_rollback.sql"), "utf8"));
  const antes = new Map((await leer()).map((r) => [r.orden_id as string, r.sku_maestro_id as string | null]));
  for (const l of LINEAS) assert.equal(antes.get(id(100 + l.o)), l.producto ?? null, `pedido ${l.o} tras la reversa`);
});
