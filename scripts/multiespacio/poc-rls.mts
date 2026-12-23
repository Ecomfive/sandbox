// Etapa 0 del plan multiinquilino — prueba de concepto de la capa 1 (RLS por espacio) en una base PGlite desechable.
// Qué comprueba: (1) que las políticas con el claim `workspace_id` del token aíslan lectura, inserción, edición y borrado;
// (2) que el default de la columna rellena el espacio sin tocar el código; (3) los casos que suelen escaparse (funciones
// `security definer`, llaves foráneas entre espacios, códigos únicos); (4) cuánto cuesta en velocidad.
// NO prueba el token firmado de Supabase/PostgREST: eso necesita un proyecto Supabase de pruebas (ver el informe de la etapa 0).
// Uso: npx tsx scripts/multiespacio/poc-rls.mts [filas=300000]
/* eslint-disable @typescript-eslint/no-explicit-any */
import { cargarPGlite } from "../preview/pglite.mjs";

const FILAS = Number(process.argv[2] ?? 300_000);
const A = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

const PGlite = await cargarPGlite();
const db = new PGlite();

await db.exec(`
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role; exception when duplicate_object then null; end $$;
create role app_espacio nologin;
create schema auth;
-- Igual que Supabase: el token llega en un ajuste de la transacción.
create function auth.jwt() returns jsonb language sql stable as $f$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $f$;
create schema app;
create function app.espacio_actual() returns uuid language sql stable as $f$ select nullif(auth.jwt()->>'workspace_id','')::uuid $f$;

create table public.workspaces(id uuid primary key, nombre text not null);
insert into public.workspaces values ('${A}','Espacio A'),('${B}','Espacio B');

create table public.pedidos(
  id bigint generated always as identity primary key,
  workspace_id uuid not null default app.espacio_actual() references public.workspaces(id),
  codigo text not null, tienda int, fecha date not null, total numeric(12,2) not null, estado text not null,
  unique (workspace_id, id),
  unique (workspace_id, codigo)            -- antes: unique (codigo) global
);
create table public.pedido_lineas(
  id bigint generated always as identity primary key,
  workspace_id uuid not null default app.espacio_actual(),
  pedido_id bigint not null, sku text not null, unidades int not null,
  foreign key (workspace_id, pedido_id) references public.pedidos(workspace_id, id)   -- llave compuesta: no cruza espacios
);
create index pedidos_espacio_fecha on public.pedidos(workspace_id, fecha);
create index lineas_espacio_pedido on public.pedido_lineas(workspace_id, pedido_id);

alter table public.pedidos enable row level security;
alter table public.pedido_lineas enable row level security;
create policy aislar on public.pedidos for all to app_espacio using (workspace_id = (select app.espacio_actual())) with check (workspace_id = (select app.espacio_actual()));
create policy aislar on public.pedido_lineas for all to app_espacio using (workspace_id = (select app.espacio_actual())) with check (workspace_id = (select app.espacio_actual()));

create view public.pedidos_caros with (security_invoker = true) as select * from public.pedidos where total > 100;
create view public.pedidos_caros_sin_invoker as select * from public.pedidos where total > 100;

-- Función con permisos elevados, hecha SIN pensar en espacios (el error típico) y otra hecha bien.
create function public.total_mal() returns numeric language sql security definer set search_path = public as $f$ select coalesce(sum(total),0) from public.pedidos $f$;
create function public.total_bien() returns numeric language sql security definer set search_path = public as $f$ select coalesce(sum(total),0) from public.pedidos where workspace_id = app.espacio_actual() $f$;

grant usage on schema public, app, auth to app_espacio;
grant select, insert, update, delete on all tables in schema public to app_espacio;
grant usage on all sequences in schema public to app_espacio;
grant execute on all functions in schema public, app, auth to app_espacio;
`);

// Datos de prueba: 90 % en A, 10 % en B.
await db.exec(`
insert into public.pedidos(workspace_id, codigo, tienda, fecha, total, estado)
select case when g % 10 = 0 then '${B}'::uuid else '${A}'::uuid end,
  'P' || g, g % 25, date '2026-01-01' + (g % 360), (g % 400) + 0.5, (array['nuevo','confirmado','enviado','entregado','cancelado'])[1 + g % 5]
from generate_series(1, ${FILAS}) g;
insert into public.pedido_lineas(workspace_id, pedido_id, sku, unidades)
select workspace_id, id, 'SKU' || (id % 50), 1 + id % 3 from public.pedidos where id % 3 = 0;
analyze;
`);

type R = { prueba: string; esperado: string; obtenido: string; ok: boolean };
const resultados: R[] = [];
const anota = (prueba: string, esperado: string, obtenido: string) => resultados.push({ prueba, esperado, obtenido, ok: esperado === obtenido });

/** Corre `fn` como el rol de la app con el token de un espacio (o sin token), dentro de una transacción que se deshace. */
async function como<T>(espacio: string | null, fn: (q: (sql: string) => Promise<any[]>) => Promise<T>): Promise<T | { error: string }> {
  await db.exec("begin");
  try {
    await db.exec("set local role app_espacio");
    if (espacio) await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: "authenticated", workspace_id: espacio })]);
    return await fn(async (sql) => (await db.query(sql)).rows);
  } catch (e: any) {
    return { error: String(e.message).split("\n")[0] };
  } finally {
    await db.exec("rollback");
  }
}
const intentar = async (espacio: string | null, sql: string) => {
  const r: any = await como(espacio, async (q) => q(sql));
  return r && !Array.isArray(r) && r.error ? `error: ${r.error}` : `ok(${Array.isArray(r) ? r.length : "?"})`;
};
const cuenta = async (espacio: string | null, sql: string) => {
  const r: any = await como(espacio, async (q) => q(sql));
  return Array.isArray(r) ? String(r[0] && Object.values(r[0])[0]) : `error: ${r.error}`;
};

const totalA = (await db.query(`select count(*)::int n from public.pedidos where workspace_id='${A}'`) as any).rows[0].n;
const totalB = (await db.query(`select count(*)::int n from public.pedidos where workspace_id='${B}'`) as any).rows[0].n;

// 1. Lectura
anota("A lee `select count(*)` sin filtro: solo ve lo suyo", String(totalA), await cuenta(A, "select count(*) from public.pedidos"));
anota("B lee `select count(*)` sin filtro: solo ve lo suyo", String(totalB), await cuenta(B, "select count(*) from public.pedidos"));
anota("Sin token: no ve nada", "0", await cuenta(null, "select count(*) from public.pedidos"));
anota("A pide a mano los pedidos de B por filtro: 0 filas", "0", await cuenta(A, `select count(*) from public.pedidos where workspace_id='${B}'`));
// 2. Escritura
anota("A inserta sin decir espacio: queda en A (default del token)", "A", String(await como(A, async (q) => (await q(`insert into public.pedidos(codigo,fecha,total,estado) values ('NUEVO1', current_date, 10, 'nuevo') returning workspace_id`))[0].workspace_id === A ? "A" : "otro")));
anota("A inserta diciendo que es de B: rechazado", "error", (await intentar(A, `insert into public.pedidos(workspace_id,codigo,fecha,total,estado) values ('${B}','ROBO', current_date, 1, 'nuevo')`)).startsWith("error") ? "error" : "ok");
anota("Sin token, inserta: rechazado", "error", (await intentar(null, `insert into public.pedidos(codigo,fecha,total,estado) values ('SIN-TOKEN', current_date, 1, 'nuevo')`)).startsWith("error") ? "error" : "ok");
anota("A intenta editar pedidos de B: 0 filas", "0", await cuenta(A, `with u as (update public.pedidos set estado='cancelado' where workspace_id='${B}' returning 1) select count(*) from u`));
anota("A intenta borrar pedidos de B: 0 filas", "0", await cuenta(A, `with d as (delete from public.pedidos where workspace_id='${B}' returning 1) select count(*) from d`));
anota("A intenta pasar un pedido suyo a B (update): rechazado", "error", (await intentar(A, `update public.pedidos set workspace_id='${B}' where id = (select min(id) from public.pedidos)`)).startsWith("error") ? "error" : "ok");
// 3. Lo que se suele escapar
{
  const idB = (await db.query(`select min(id)::bigint i from public.pedidos where workspace_id='${B}'`) as any).rows[0].i;
  const r = await intentar(A, `insert into public.pedido_lineas(workspace_id, pedido_id, sku, unidades) values ('${A}', ${idB}, 'X', 1)`);
  anota("Línea de A que apunta a un pedido de B (por id): rechazada", "error", r.startsWith("error") ? "error" : "ok");
}
anota("Mismo código en dos espacios: permitido (único por espacio)", "ok", (await db.query(`select 1`), (await intentar(B, `insert into public.pedidos(codigo,fecha,total,estado) values ('P1', current_date, 1, 'nuevo')`)).startsWith("ok") ? "ok" : "error"));
anota("Mismo código dos veces en el mismo espacio: rechazado", "error", (await intentar(A, `insert into public.pedidos(codigo,fecha,total,estado) values ('P1', current_date, 1, 'nuevo')`)).startsWith("error") ? "error" : "ok");
anota("Vista con security_invoker: A ve solo lo suyo", String((await db.query(`select count(*)::int n from public.pedidos where workspace_id='${A}' and total>100`) as any).rows[0].n), await cuenta(A, "select count(*) from public.pedidos_caros"));
anota("Vista SIN security_invoker: filtra datos de otro espacio (hallazgo)", "se-escapa", (await cuenta(A, "select count(*) from public.pedidos_caros_sin_invoker")) === String((await db.query(`select count(*)::int n from public.pedidos where total>100`) as any).rows[0].n) ? "se-escapa" : "aislada");
anota("Función security definer sin filtro de espacio: filtra datos (hallazgo)", "se-escapa", (await cuenta(A, "select total_mal()")) === (await cuenta(B, "select total_mal()")) ? "se-escapa" : "aislada");
anota("Función security definer con filtro de espacio: aislada", "aislada", (await cuenta(A, "select total_bien()")) !== (await cuenta(B, "select total_bien()")) ? "aislada" : "se-escapa");

// 4. Velocidad: mismas consultas como dueño (sin RLS) y como app_espacio (con RLS).
async function mide(espacio: string | null, sql: string, rondas = 7): Promise<number> {
  const t: number[] = [];
  for (let i = 0; i < rondas; i++) {
    await db.exec("begin");
    if (espacio) {
      await db.exec("set local role app_espacio");
      await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ role: "authenticated", workspace_id: espacio })]);
    }
    const t0 = performance.now();
    await db.query(sql);
    t.push(performance.now() - t0);
    await db.exec("rollback");
  }
  t.sort((a, b) => a - b);
  return t[Math.floor(t.length / 2)];
}
const consultas: [string, string][] = [
  ["rango de fechas + filtro (1 mes)", `select count(*), sum(total) from public.pedidos where fecha between date '2026-03-01' and date '2026-03-31' and estado='entregado'`],
  ["agrupar por tienda (todo el espacio)", `select tienda, count(*), sum(total) from public.pedidos group by tienda order by 2 desc`],
  ["una fila por código", `select * from public.pedidos where codigo = 'P12345'`],
  ["últimos 50 pedidos", `select * from public.pedidos order by fecha desc, id desc limit 50`],
  ["join pedidos + líneas (1 semana)", `select p.codigo, sum(l.unidades) from public.pedidos p join public.pedido_lineas l on l.pedido_id = p.id and l.workspace_id = p.workspace_id where p.fecha between date '2026-05-01' and date '2026-05-07' group by 1`],
];
const tiempos: { consulta: string; sin_RLS_ms: number; con_RLS_ms: number; diferencia: string }[] = [];
for (const [nombre, sql] of consultas) {
  const base = await mide(null, sql);
  const con = await mide(A, sql);
  tiempos.push({ consulta: nombre, sin_RLS_ms: +base.toFixed(1), con_RLS_ms: +con.toFixed(1), diferencia: `${(((con - base) / base) * 100).toFixed(0)} %` });
}

console.log(`\nBase de prueba: ${FILAS.toLocaleString("es")} pedidos (${totalA} en A, ${totalB} en B)\n`);
console.table(resultados.map((r) => ({ "": r.ok ? "✓" : "✗", prueba: r.prueba, esperado: r.esperado, obtenido: r.obtenido })));
console.log("\nVelocidad (mediana de 7, PGlite en este equipo; sirve para comparar, no como tiempo real de producción):");
console.table(tiempos);
const falla = resultados.filter((r) => !r.ok);
console.log(falla.length ? `\n${falla.length} prueba(s) fallaron.` : "\nTodas las pruebas de aislamiento pasaron.");
await db.close();
process.exit(falla.length ? 1 : 0);
