-- Multiinquilino · dos lentitudes que aparecieron al medir la separación en la base real (27 dic 2026). No cambia datos. Se puede repetir.
--  1) HOY, con los espacios apagados: la 1207 puso `workspace_id` delante de las llaves naturales, y quien busca sin decir el espacio (todo el servidor mientras
--     MULTIESPACIO_ACTIVO esté apagada) ya no puede usarlas bien. Cada llave de una tabla con volumen recupera un índice
--     normal (no único) con sus columnas de antes. Con los espacios encendidos sobran: se quitan con la reversa (todos terminan en `_sin_esp`).
--  2) CON la separación puesta: Postgres no usa un índice sobre `upper(btrim(…))` detrás de una regla por fila, porque esas funciones no son «leakproof», y
--     `fin_producto_de_linea` recorría todo el catálogo por cada código (de 0,1 a 9,5 segundos). El costo de muchas líneas ahora busca todos los códigos de una vez.
-- Mientras crea los índices, guardar en esas tablas espera unos segundos; leer no. Reversa: supabase/rollbacks/1233_rollback.sql
set local statement_timeout = '170s';
set local lock_timeout = '5s';

-- 1. Los índices de antes, solo donde hay volumen y ningún otro índice empieza ya por las mismas columnas.
do $$
declare r record;
begin
  for r in
    with i as (
      select x.indrelid, x.indexrelid, c.relname::text as tabla, ic.relname::text as indice, c.reltuples, x.indisunique,
        (select array_agg(pg_get_indexdef(x.indexrelid, k, true) order by k) from generate_series(1, x.indnkeyatts) k) as cols,
        pg_get_expr(x.indpred, x.indrelid) as filtro
      from pg_index x join pg_class c on c.oid = x.indrelid join pg_class ic on ic.oid = x.indexrelid join pg_am am on am.oid = ic.relam
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and x.indisvalid and am.amname = 'btree'
    )
    select u.tabla, u.filtro, u.cols[2:] as cols, left(u.indice, 46) || '_' || left(md5(u.indice), 6) || '_sin_esp' as nombre
    from i u
    where u.indisunique and u.cols[1] = 'workspace_id' and cardinality(u.cols) > 1 and u.reltuples >= 1000
      and not exists (
        select 1 from i o where o.indrelid = u.indrelid and o.cols[1:cardinality(u.cols) - 1] = u.cols[2:] and (o.filtro is null or o.filtro is not distinct from u.filtro)
      )
    order by u.reltuples, u.indice
  loop
    execute format('create index if not exists %I on public.%I (%s)%s', r.nombre, r.tabla, array_to_string(r.cols, ', '), coalesce(' where ' || r.filtro, ''));
  end loop;
end $$;

-- 2. Muchos códigos de una vez, con la misma regla que `fin_producto_de_linea`: primero el código único («#0088», «0088»); si no, el SKU del producto.
create or replace function fin_productos_de_skus(p_skus text[])
returns table (sku text, pid uuid)
language sql
stable
rows 3000
set search_path = public
as $$
  select d.sku, coalesce(n.id, c.id)
  from (select distinct t.sku from unnest(p_skus) as t(sku) where btrim(t.sku) <> '') d
  left join (select distinct on (s.numero) s.numero, s.id from skus_maestros s where s.numero is not null order by s.numero, s.id) n
    on n.numero = case when btrim(d.sku) ~ '^#?[0-9]{1,6}$' then nullif(regexp_replace(d.sku, '[^0-9]', '', 'g'), '')::bigint end
  left join (select distinct on (upper(btrim(s.codigo))) upper(btrim(s.codigo)) as codigo, s.id from skus_maestros s order by upper(btrim(s.codigo)), s.id) c
    on c.codigo = upper(btrim(d.sku))
$$;
revoke all on function fin_productos_de_skus(text[]) from public, anon, authenticated;
grant execute on function fin_productos_de_skus(text[]) to service_role, app_espacio;
comment on function fin_productos_de_skus(text[]) is 'El producto de muchos SKU a la vez; misma regla que fin_producto_de_linea (1233).';

-- La de 1224; solo cambia `textos`.
create or replace function fin_costos_hoja_de_lineas(p_desde date default null, p_hasta date default null, p_unidades uuid[] default null)
returns table (orden_id uuid, linea integer, costo numeric)
language sql
stable
rows 50000
set search_path = public
-- Postgres cree que vienen pocas filas y elige bucles anidados; con decenas de miles, las uniones por hash son mucho más rápidas (igual que en fin_ue_lineas).
set enable_nestloop = off
as $$
with l0 as materialized (
  select l.orden_id, l.linea, l.sku_maestro_id, l.sku, coalesce(o.fecha, (now() at time zone 'America/Panama')::date) as fecha
  from ven_orden_lineas l
  join ven_ordenes o on o.id = l.orden_id
  where not l.es_servicio
    and (p_desde is null or o.periodo >= p_desde)
    and (p_hasta is null or o.periodo <= p_hasta)
    and (p_unidades is null or o.unidad_id = any (p_unidades))
),
-- Las líneas sin producto vinculado se buscan por su SKU, todas de una vez (1233).
textos as materialized (
  select t.sku, t.pid
  from fin_productos_de_skus((select array_agg(distinct sku) from l0 where sku_maestro_id is null and sku is not null)) t
),
llegadas as materialized (
  select distinct fecha_llegada from fin_costos_lotes where en_hoja_costos and fecha_llegada is not null
),
-- El tramo de un día: la última llegada en o antes de él.
dias as materialized (
  select d.fecha, coalesce((select max(g.fecha_llegada) from llegadas g where g.fecha_llegada <= d.fecha), '-infinity'::date) as tramo
  from (select distinct fecha from l0) d
),
l as materialized (
  select l0.orden_id, l0.linea, l0.fecha, d.tramo, coalesce(l0.sku_maestro_id, t.pid) as pid
  from l0
  join dias d on d.fecha = l0.fecha
  left join textos t on l0.sku_maestro_id is null and t.sku = l0.sku
),
costos as materialized (
  select p.pid, p.tramo, fin_costo_hoja_en(p.pid, p.fecha) as costo
  from (select l.pid, l.tramo, min(l.fecha) as fecha from l where l.pid is not null group by l.pid, l.tramo) p
)
select l.orden_id, l.linea, c.costo
from l
join costos c on c.pid = l.pid and c.tramo = l.tramo
where c.costo is not null
$$;

notify pgrst, 'reload schema';

-- Revisión: 3 filas, todas «ok».
select 'índices recuperados' as que, case when count(*) = 0 then 'ok' else 'SIN TERMINAR ' || count(*) end as resultado,
  (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'i' and relname like '%\_sin\_esp') as cuantos
from pg_index x join pg_class c on c.oid = x.indrelid join pg_class ic on ic.oid = x.indexrelid
where c.relnamespace = 'public'::regnamespace and ic.relname like '%\_sin\_esp' and not x.indisvalid
union all
select 'costo de muchas líneas', case when pg_get_functiondef('fin_costos_hoja_de_lineas(date,date,uuid[])'::regprocedure) ~ 'fin_productos_de_skus' then 'ok' else 'FALTA' end, null
union all
select 'mismo producto que antes', case when count(*) = 0 then 'ok' else 'DISTINTOS ' || count(*) end, null
from (
  select t.sku, t.pid from fin_productos_de_skus((select array_agg(distinct l.sku) from ven_orden_lineas l where l.sku is not null)) t
) t where t.pid is distinct from fin_producto_de_linea(null, t.sku);
