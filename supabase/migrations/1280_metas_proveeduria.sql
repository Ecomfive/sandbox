-- Desempeño › Proveeduría (1 ene 2027, pedido de Hernán): las metas de unidades netas de cada país.
-- Una fila por país y mes. Un mes sin meta propia usa la última puesta antes, así no hay que escribirla cada mes.
-- Además, las órdenes de Dropi contadas por transportadora y estado (para «Se entrega»), en vez de leer miles de filas.
-- No cambia datos ni permisos. Reversa: supabase/rollbacks/1280_rollback.sql. Se puede correr dos veces.

create table if not exists desempeno_metas (
  id uuid primary key default gen_random_uuid(),
  pais_id uuid not null references paises(id) on delete cascade,
  mes date not null check (extract(day from mes) = 1),
  netas integer not null check (netas between 1 and 10000000),
  actualizado_por uuid references perfiles(id) on delete set null,
  actualizado_en timestamptz not null default now()
);
alter table desempeno_metas enable row level security;
select espacio_proteger('desempeno_metas');
alter table desempeno_metas drop constraint if exists desempeno_metas_espacio_pais_mes_key;
alter table desempeno_metas add constraint desempeno_metas_espacio_pais_mes_key unique (workspace_id, pais_id, mes);

create or replace function ordenes_por_estado(p_pais uuid, p_desde date, p_hasta date)
returns table (transportadora text, estado text, ordenes bigint)
language sql
stable
set search_path = public
as $$
  select o.transportadora, o.estado, count(*)
    from ordenes o
   where o.pais_id = p_pais and o.fecha between p_desde and p_hasta
   group by o.transportadora, o.estado
   order by 1, 2
$$;
revoke all on function ordenes_por_estado(uuid, date, date) from public, anon, authenticated;
grant execute on function ordenes_por_estado(uuid, date, date) to service_role, app_espacio;

notify pgrst, 'reload schema';

select case
  when to_regclass('public.desempeno_metas') is not null
   and to_regprocedure('public.ordenes_por_estado(uuid, date, date)') is not null
   and exists (select 1 from information_schema.columns where table_name = 'desempeno_metas' and column_name = 'workspace_id')
  then 'QUEDÓ: metas por país en Desempeño'
  else 'NO quedó: revisa el error de arriba'
end as resultado;
