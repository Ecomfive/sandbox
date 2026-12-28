-- Multiinquilino · estadísticas de `workspace_id` (27 dic 2026). Las 1201–1206 agregaron la columna a tablas que ya tenían filas y nada volvió a analizarlas: sin
-- estadísticas, Postgres cree que la separación por espacio deja 1 de cada 200 filas y puede elegir bucles anidados. `analyze` solo mira una muestra de cada tabla: no
-- cambia datos y no frena a quien esté trabajando. (No era la causa de la lectura de costos que pasaba de 8 segundos: esa se arregla en la 1233.)
-- Se puede repetir. Reversa: supabase/rollbacks/1232_rollback.sql (no hay nada que deshacer).
set local statement_timeout = '170s';
set local lock_timeout = '5s';

create temp table antes_1232 on commit drop as
select c.oid, c.relname::text as tabla
from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'workspace_id' and not a.attisdropped
where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
  and not exists (select 1 from pg_stats s where s.schemaname = 'public' and s.tablename = c.relname and s.attname = 'workspace_id');

do $$
declare t record;
begin
  for t in select tabla from antes_1232 order by tabla loop
    execute format('analyze public.%I', t.tabla);
  end loop;
end $$;

-- Revisión: debe salir «ok». Las vacías no tienen de qué sacar estadísticas y no cuentan.
select 'estadísticas de los espacios' as que, count(*) as les_faltaban,
  case when count(*) filter (where c.reltuples > 0 and s.tablename is null) = 0 then 'ok'
    else 'FALTAN: ' || string_agg(a.tabla, ', ') filter (where c.reltuples > 0 and s.tablename is null) end as resultado
from antes_1232 a join pg_class c on c.oid = a.oid
left join pg_stats s on s.schemaname = 'public' and s.tablename = a.tabla and s.attname = 'workspace_id';
