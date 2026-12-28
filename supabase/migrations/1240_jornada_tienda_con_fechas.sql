-- 1240 · Jornada de asesores: la tienda de cada asesor con fechas (28 dic 2026, pedido de Jhokser: Olga empezó en Oferfy y se le pasaron los permisos a Kenku, pero seguía saliendo en la Jornada de Oferfy).
-- Reversa: supabase/rollbacks/1240_rollback.sql. Se puede correr más de una vez.
--
-- 1) `jornada_tiendas`: en qué tienda estuvo cada asesor y entre qué días. Un asesor sale en la Jornada de una tienda solo los días que le tocó (de `desde` a `hasta`, los dos incluidos;
--    `hasta` vacío = sigue). Con permisos de varias tiendas a la vez, tiene una fila por tienda y sale en todas. El sistema la mantiene solo cuando cambian los permisos de la persona.
-- 2) `actividad_minutos.tienda_id`: la tienda que la persona tenía abierta en ese minuto (la página de la tienda lo sabe por `?tienda=`). Sirve para repartir lo que hizo quien trabaja en dos tiendas a la vez.
-- 3) `jornada_tramos_tienda(...)`: lo mismo que `jornada_tramos`, pero solo los minutos de una tienda (más los que no dicen tienda: páginas que no son de una tienda).
-- 4) Datos: cada asesor actual queda en su tienda «desde siempre». Olga se pasa a Kenku desde la noche en que se le cambiaron los permisos (se lee de la bitácora): lo anterior queda en Oferfy.
-- RLS activado y sin políticas: solo el servidor.
set local lock_timeout = '5s';

create table if not exists jornada_tiendas (
  id uuid primary key default gen_random_uuid(),
  -- Apunta a la persona (no a jornada_asesores): desde la 1207 la llave de esa tabla lleva workspace_id y una llave foránea sobre usuario_id solo no sirve. Al sacar a alguien de la jornada se borran sus temporadas desde el código.
  usuario_id uuid not null references perfiles (id) on delete cascade,
  tienda_id uuid not null references tiendas (id) on delete cascade,
  desde date not null default date '2000-01-01',
  hasta date,
  creado_en timestamptz not null default now(),
  check (hasta is null or hasta >= desde)
);
alter table jornada_tiendas enable row level security;
select espacio_proteger('jornada_tiendas');
create index if not exists jornada_tiendas_usuario on jornada_tiendas (usuario_id);
create index if not exists jornada_tiendas_tienda on jornada_tiendas (tienda_id);
-- Una sola temporada abierta por persona y tienda (si dos personas revisan a la vez, la segunda no duplica).
create unique index if not exists jornada_tiendas_una_abierta on jornada_tiendas (usuario_id, tienda_id) where hasta is null;

alter table actividad_minutos add column if not exists tienda_id uuid;

create or replace function jornada_tramos_tienda(p_usuarios uuid[], p_desde timestamptz, p_hasta timestamptz, p_tienda uuid)
returns table (usuario_id uuid, desde timestamptz, hasta timestamptz, minutos integer)
language sql stable
as $$
  with m as (
    select a.usuario_id, a.minuto,
           lag(a.minuto) over (partition by a.usuario_id order by a.minuto) as anterior
    from actividad_minutos a
    where a.usuario_id = any (p_usuarios) and a.minuto >= p_desde and a.minuto < p_hasta
      and (a.tienda_id = p_tienda or a.tienda_id is null)
  ), g as (
    select m.*, sum(case when m.anterior is null or m.minuto - m.anterior > interval '5 minutes' then 1 else 0 end)
                  over (partition by m.usuario_id order by m.minuto) as grupo
    from m
  )
  select g.usuario_id, min(g.minuto), max(g.minuto) + interval '1 minute', count(*)::integer
  from g
  group by g.usuario_id, g.grupo
  order by g.usuario_id, min(g.minuto);
$$;

-- Solo el servidor la ejecuta (regla desde la 0339: ninguna función de public la ejecutan anon ni authenticated).
revoke all on function jornada_tramos_tienda(uuid[], timestamptz, timestamptz, uuid) from public, anon, authenticated;
grant execute on function jornada_tramos_tienda(uuid[], timestamptz, timestamptz, uuid) to service_role;

-- Los asesores de ahora: cada uno en su tienda desde siempre.
insert into jornada_tiendas (usuario_id, tienda_id)
select a.usuario_id, a.tienda_id from jornada_asesores a
where not exists (select 1 from jornada_tiendas j where j.usuario_id = a.usuario_id);

-- Olga: de Oferfy a Kenku desde la noche en que se le cambiaron los permisos. Si ese día ya había trabajado antes del cambio, Kenku empieza el día siguiente.
do $$
declare
  n integer;
  o uuid;
  oferfy uuid;
  kenku uuid;
  cambio timestamptz;
  zona text;
  dia date;
  primero date;
begin
  select count(*) into n from jornada_asesores a join perfiles p on p.id = a.usuario_id where p.nombre ilike 'Olga%' and p.activo;
  if n <> 1 then
    raise notice 'Olga: se esperaba una sola asesora activa con ese nombre y hay %. No se cambió nada.', n;
    return;
  end if;
  select a.usuario_id into o from jornada_asesores a join perfiles p on p.id = a.usuario_id where p.nombre ilike 'Olga%' and p.activo;
  select id into oferfy from tiendas where nombre ilike 'Oferfy%' order by orden limit 1;
  select id into kenku from tiendas where nombre ilike 'Kenku%' order by orden limit 1;
  select max(h.creado_en) into cambio from historial_auditoria h where h.accion = 'cambiar_tiendas_usuario' and h.entidad_id::text = o::text;
  if oferfy is null or kenku is null or cambio is null then
    raise notice 'Olga: no se encontró el cambio de tiendas en la bitácora (o falta Oferfy o Kenku). No se cambió nada.';
    return;
  end if;
  select coalesce((select r.zona from jornada_reglas r where r.id = 1), 'America/Caracas') into zona;
  dia := (cambio at time zone zona)::date;
  primero := case when exists (
    select 1 from actividad_minutos m
    where m.usuario_id = o and m.minuto >= ((dia::timestamp) at time zone zona) and m.minuto < cambio
  ) then dia + 1 else dia end;
  delete from jornada_tiendas where usuario_id = o;
  insert into jornada_tiendas (usuario_id, tienda_id, desde, hasta) values (o, oferfy, date '2000-01-01', primero - 1);
  insert into jornada_tiendas (usuario_id, tienda_id, desde, hasta) values (o, kenku, primero, null);
  update jornada_asesores set tienda_id = kenku where usuario_id = o;
  raise notice 'Olga: Oferfy hasta el %, Kenku desde el % (cambio de permisos: %).', primero - 1, primero, cambio;
end $$;

analyze jornada_tiendas;

notify pgrst, 'reload schema';

-- Revisión: la tabla, la columna y la función deben decir «sí», y Olga debe salir con Oferfy hasta un día y Kenku desde el siguiente.
select
  case when to_regclass('jornada_tiendas') is not null then 'sí' else 'NO' end as tabla,
  case when exists (select 1 from information_schema.columns where table_name = 'actividad_minutos' and column_name = 'tienda_id') then 'sí' else 'NO' end as columna,
  case when exists (select 1 from pg_proc where proname = 'jornada_tramos_tienda') and not has_function_privilege('anon', 'jornada_tramos_tienda(uuid[], timestamptz, timestamptz, uuid)', 'EXECUTE') then 'sí' else 'NO' end as funcion,
  (select count(*) from jornada_tiendas) as filas;

select p.nombre, t.nombre as tienda, j.desde, j.hasta
from jornada_tiendas j
join perfiles p on p.id = j.usuario_id
join tiendas t on t.id = j.tienda_id
where p.nombre ilike 'Olga%'
order by j.desde;
