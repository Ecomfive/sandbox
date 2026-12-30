// Las migraciones 1200–1209 corridas sobre una base PGlite con TODAS las migraciones del repo (sin datos). Comprueba que cada tabla propia lleva `workspace_id` obligatoria
// e indexada, que ninguna tabla queda sin clasificar (así una tabla nueva obliga a decidir), que el Espacio 1 se mantiene al día con «Usuarios y roles» y que la reversa funciona.
// Si PGlite no está instalado (ver scripts/preview/README.md), se salta.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pruebasParaSql } from "@/lib/finanzas/estado-sistema";
import { TABLAS_PROPIAS } from "./tablas-propias";
import { GLOBALES, MANUALES_PERSONAS } from "./clasificacion";
import { ESPACIO_1_ID } from "./constantes";

let db: any = null;
let motivoSalto: string | undefined;
const migraciones = join(process.cwd(), "supabase/migrations");
const reversas = join(process.cwd(), "supabase/rollbacks");

before(async () => {
  try {
    const { crearBaseConReintentos } = await import("../../../scripts/multiespacio/base-local.mjs");
    ({ db } = await crearBaseConReintentos(migraciones));
  } catch (e) {
    // Solo se omite si la computadora no tiene PGlite: cualquier otra falla es una falla.
    if (!/PGlite/.test((e as Error).message)) throw e;
    motivoSalto = `PGlite no disponible: ${(e as Error).message.slice(0, 80)}`;
  }
}, { timeout: 300_000 });
after(async () => {
  await db?.close();
});

const q = async (sql: string, params: unknown[] = []): Promise<any[]> => (await db.query(sql, params)).rows;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("el Espacio 1 existe y todas las personas están en él", async (t) => {
  if (motivoSalto) return t.skip(motivoSalto);
  assert.equal((await q(`select count(*)::int n from workspaces where id = '${ESPACIO_1_ID}'`))[0].n, 1);
  assert.equal((await q(`select count(*)::int n from perfiles p where not exists (select 1 from workspace_miembros m where m.perfil_id = p.id)`))[0].n, 0);
});

test("cada tabla propia tiene workspace_id obligatoria, con valor por defecto, llave a workspaces e índice", async (t) => {
  if (motivoSalto) return t.skip(motivoSalto);
  const sin = await q(
    `select t.nombre from unnest($1::text[]) t(nombre)
     where not exists (select 1 from information_schema.columns c where c.table_schema='public' and c.table_name=t.nombre and c.column_name='workspace_id' and c.is_nullable='NO' and c.column_default is not null)
        or not exists (select 1 from pg_index i join pg_class c on c.oid=i.indrelid join pg_attribute a on a.attrelid=c.oid and a.attnum=i.indkey[0] where c.relname=t.nombre and a.attname='workspace_id')`,
    [[...TABLAS_PROPIAS]],
  );
  assert.deepEqual(sin.map((r) => r.nombre), []);
});

test("las tablas globales y de personas NO llevan workspace_id (salvo roles)", async (t) => {
  if (motivoSalto) return t.skip(motivoSalto);
  const con = await q(`select table_name from information_schema.columns where table_schema='public' and column_name='workspace_id' and table_name = any($1::text[])`, [[...GLOBALES, ...MANUALES_PERSONAS.filter((t) => !["roles", "workspace_miembros", "workspace_archivos"].includes(t))]]);
  assert.deepEqual(con.map((r) => r.table_name), []);
});

test("ninguna tabla queda sin clasificar: o es propia, o global, o de personas (una tabla nueva obliga a decidir)", async (t) => {
  if (motivoSalto) return t.skip(motivoSalto);
  const todas = (await q(`select c.relname from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('r','p')`)).map((r) => r.relname as string);
  const conocidas = new Set<string>([...TABLAS_PROPIAS, ...GLOBALES, ...MANUALES_PERSONAS]);
  assert.deepEqual(todas.filter((t) => !conocidas.has(t)), [], "Tabla nueva sin clasificar: añádela a `tablas-propias.ts` (y termina su migración con espacio_proteger) o a src/lib/espacios/clasificacion.ts");
});

test("ningún código «natural» de una tabla propia es único en toda la base: lleva workspace_id (o cuelga de algo que ya es de un espacio)", async (t) => {
  if (motivoSalto) return t.skip(motivoSalto);
  const sueltas = await q(
    `select c.relname || '(' || string_agg(a.attname, ',' order by k.ord) || ')' as llave
     from pg_index i join pg_class c on c.oid = i.indrelid join unnest(i.indkey::int[]) with ordinality k(n, ord) on true left join pg_attribute a on a.attrelid = c.oid and a.attnum = k.n
     where i.indisunique and c.relnamespace = 'public'::regnamespace and c.relname = any($1::text[])
     group by c.relname, c.oid, i.indexrelid, i.indkey
     having not coalesce(bool_or(a.attname = 'workspace_id'), false)
        -- Una columna que apunta a una tabla de un espacio ya hace única la llave por espacio.
        and not exists (select 1 from pg_constraint f join pg_class d on d.oid = f.confrelid where f.contype = 'f' and f.conrelid = c.oid and f.conkey::int[] && i.indkey::int[]
          and exists (select 1 from pg_attribute w where w.attrelid = d.oid and w.attname = 'workspace_id'))
        -- Un «id» que genera la base no se repite.
        and not (count(*) = 1 and exists (select 1 from pg_attribute x left join pg_attrdef e on e.adrelid = x.attrelid and e.adnum = x.attnum
          where x.attrelid = c.oid and x.attnum = any(i.indkey::int[]) and (x.atttypid = 'uuid'::regtype or x.attidentity <> '' or pg_get_expr(e.adbin, e.adrelid) like 'nextval%')))
     order by 1`,
    [[...TABLAS_PROPIAS]],
  );
  // Única a propósito en toda la base: por esa ruta se sabe de qué espacio es un aviso (webhook) antes de saber nada más.
  const APROPOSITO = ["espacio_conexiones(ruta)"];
  assert.deepEqual(sueltas.map((r) => r.llave).filter((l) => !APROPOSITO.includes(l)), [], "Pon workspace_id delante en la llave (y en `unicas-por-espacio.ts` si el servidor hace upsert con ella)");
});

test("Usuarios y roles sigue mandando en el Espacio 1: persona nueva, cambio de rol y suspensión se reflejan", async (t) => {
  if (motivoSalto) return t.skip(motivoSalto);
  await db.query(`insert into auth.users(id, email) values ($1, 'a@x.test')`, [uuid(10)]);
  const r1 = (await q(`insert into roles(nombre) values ('Prueba A') returning id`))[0].id;
  const r2 = (await q(`insert into roles(nombre) values ('Prueba B') returning id`))[0].id;
  await db.query(`insert into perfiles(id, email, rol_id) values ($1, 'a@x.test', $2)`, [uuid(10), r1]);
  let m = (await q(`select rol_id, activo from workspace_miembros where workspace_id=$1 and perfil_id=$2`, [ESPACIO_1_ID, uuid(10)]))[0];
  assert.deepEqual([m.rol_id, m.activo], [r1, true]);
  await db.query(`update perfiles set rol_id = $1 where id = $2`, [r2, uuid(10)]);
  await db.query(`update perfiles set activo = false where id = $1`, [uuid(10)]);
  m = (await q(`select rol_id, activo from workspace_miembros where workspace_id=$1 and perfil_id=$2`, [ESPACIO_1_ID, uuid(10)]))[0];
  assert.deepEqual([m.rol_id, m.activo], [r2, false]);
});

test("el nombre de un rol se puede repetir en otro espacio, no dentro del mismo", async (t) => {
  if (motivoSalto) return t.skip(motivoSalto);
  await db.query(`insert into workspaces(id, nombre) values ($1, 'Espacio 2')`, [uuid(2)]);
  await db.query(`insert into roles(nombre, workspace_id) values ('Administrador', $1)`, [uuid(2)]);
  await db.query(`insert into roles(nombre, workspace_id) values ('Administrador', $1)`, [ESPACIO_1_ID]);
  await assert.rejects(() => db.query(`insert into roles(nombre, workspace_id) values ('Administrador', $1)`, [uuid(2)]), /duplicate|unique/i);
  await db.query(`delete from roles where workspace_id = $1`, [uuid(2)]);
  await db.query(`delete from workspaces where id = $1`, [uuid(2)]);
});

test("Estado del sistema: con todas las migraciones corridas, ninguna sale «sin correr»; y si falta un valor, lo dice", async (t) => {
  if (motivoSalto) return t.skip(motivoSalto);
  // La base local reintenta las que fallan y puede correr la 0382 después de la 1070, que le quita su tipo de aviso: aquí se deja en el orden de producción.
  await db.exec(readFileSync(join(migraciones, "1070_aviso_sku_shopify.sql"), "utf8"));
  await db.exec(readFileSync(join(migraciones, "1262_aviso_ia_icomfly.sql"), "utf8"));
  const revisar = (pruebas: unknown) => q(`select migracion, ok from fin_estado_migraciones($1::jsonb)`, [JSON.stringify(pruebas)]);
  assert.deepEqual((await revisar(pruebasParaSql())).filter((r) => r.ok !== true).map((r) => r.migracion), []);
  // Un valor parecido o que no está no cuenta: ni en una lista ni entre comillas.
  const falta = (nombre: string, extra: string | null) => ({ migracion: `${extra}`, tipo: "check", nombre, extra });
  const mal = await revisar([falta("notificaciones_usuario_tipo_check", "sku"), falta("notificaciones_usuario_tipo_check", "no_existe"), falta("producto_mercado_decision_check", "pedir_prueba"), falta("notificaciones_usuario_tipo_check", null), falta("no_existe_check", "tarea")]);
  assert.deepEqual(mal.map((r) => r.ok), [false, false, false, false, false]);
});

test("la reversa deja la base como estaba y las migraciones se pueden volver a correr", async (t) => {
  if (motivoSalto) return t.skip(motivoSalto);
  const antes = (await q(`select count(*)::int n from information_schema.columns where table_schema='public' and column_name='workspace_id'`))[0].n;
  assert.ok(antes >= TABLAS_PROPIAS.size);
  const nums = readdirSync(reversas).filter((f) => /^120\d_rollback\.sql$/.test(f)).sort().reverse();
  assert.ok(nums.length >= 10, "faltan reversas 1200–1209");
  // Las tablas protegidas después de la 1209 dependen de `workspaces`: su reversa va antes, y ellas vuelven al final.
  const protegidas = readdirSync(migraciones).filter((f) => /^\d{4}_/.test(f) && Number(f.slice(0, 4)) > 1209 && (/espacio_proteger\(/.test(readFileSync(join(migraciones, f), "utf8")) || f.includes("_espacios_"))).sort();
  for (const f of [...protegidas].reverse()) await db.exec(readFileSync(join(reversas, `${f.slice(0, 4)}_rollback.sql`), "utf8"));
  for (const f of nums) await db.exec(readFileSync(join(reversas, f), "utf8"));
  const despues = (await q(`select count(*)::int n from information_schema.columns where table_schema='public' and column_name='workspace_id'`))[0].n;
  assert.equal(despues, 0);
  assert.equal((await q(`select count(*)::int n from information_schema.tables where table_schema='public' and table_name in ('workspaces','workspace_miembros')`))[0].n, 0);
  // Y otra vez hacia adelante, sin error.
  for (const f of readdirSync(migraciones).filter((x) => /^120\d_/.test(x)).sort()) await db.exec(readFileSync(join(migraciones, f), "utf8"));
  for (const f of protegidas) await db.exec(readFileSync(join(migraciones, f), "utf8"));
  assert.equal((await q(`select count(*)::int n from information_schema.columns where table_schema='public' and column_name='workspace_id'`))[0].n, antes);
});

test("el mismo código natural puede existir en dos espacios; dentro de uno sigue siendo único", async (t) => {
  if (motivoSalto) return t.skip(motivoSalto);
  // `fin_config(clave)` era llave primaria por la clave sola.
  await db.query(`insert into workspaces(id, nombre) values ($1, 'Espacio 2') on conflict do nothing`, [uuid(2)]);
  const cols = (await q(`select column_name from information_schema.columns where table_schema='public' and table_name='fin_config' and is_nullable='NO' and column_default is null`)).map((r) => r.column_name);
  const extra = cols.filter((c) => c !== "clave");
  const rellena = (c: string) => (/id$/.test(c) ? null : "'x'");
  assert.deepEqual(extra.filter((c) => c !== "workspace_id" && rellena(c) === null), [], "fin_config tiene columnas obligatorias que la prueba no sabe rellenar");
  const columnas = ["clave", "workspace_id", ...extra.filter((c) => c !== "workspace_id")];
  const valores = (ws: string) => [`'CLAVE_UNICA_PRUEBA'`, `'${ws}'`, ...extra.filter((c) => c !== "workspace_id").map(() => `'{}'`)].join(",");
  await db.query(`insert into fin_config(${columnas.join(",")}) values (${valores(ESPACIO_1_ID)})`);
  await db.query(`insert into fin_config(${columnas.join(",")}) values (${valores(uuid(2))})`);
  await assert.rejects(() => db.query(`insert into fin_config(${columnas.join(",")}) values (${valores(uuid(2))})`), /duplicate|unique|violates/i);
  await db.query(`delete from fin_config where clave = 'CLAVE_UNICA_PRUEBA'`);
  await db.query(`delete from workspaces where id = $1`, [uuid(2)]);
});

test("1233: buscar muchos códigos de una vez da el mismo producto que buscarlos de a uno", async (t) => {
  if (motivoSalto) return t.skip(motivoSalto);
  await db.exec(`insert into skus_maestros(codigo, nombre) values ('PRB/Uno', 'Prueba uno'), ('777123', 'Código que parece número'); update skus_maestros set numero = 777123 where codigo = 'PRB/Uno';`);
  const r = await q(`select t.sku, t.pid, fin_producto_de_linea(null, t.sku) as antes from fin_productos_de_skus(array['prb/uno', ' PRB/UNO ', '#777123', '777123', '#', '  ', 'no-existe', 'prb/uno']) t`);
  assert.equal(r.length, 6, "una fila por código, sin vacíos ni repetidos");
  for (const f of r) assert.equal(f.pid, f.antes, String(f.sku));
  assert.equal(r.filter((f) => f.pid).length, 4);
  await db.exec(`delete from skus_maestros where codigo in ('PRB/Uno', '777123')`);
});
