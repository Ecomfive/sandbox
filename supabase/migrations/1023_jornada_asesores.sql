-- Pedidos de tienda › Jornada de asesores (14 dic 2026, pedido de Beatriz vía Jhokser; prototipo aprobado). Compara el horario de cada asesor con el tiempo real que
-- estuvo en el sistema (`actividad_minutos`, la misma medida de Rendimiento): llegadas tarde, salidas antes de hora, almuerzo, pausas y cuánta de la hora extra es trabajo.
-- 1) `jornada_asesores`: quién es asesor de qué tienda y cuántas semanas tiene su rotación (1 = fijo; 2 = cada lunes intercambia con su compañera: Nuvo Panamá).
--    `ancla` es un lunes en que empieza el primer turno de la rotación.
-- 2) `jornada_horarios`: por asesor, ciclo y día de la semana (0 = lunes): hora de entrada, de salida y de almuerzo, en minutos desde la medianoche (hora de Panamá).
--    Sin entrada = día libre. Están en la hora de `jornada_reglas.zona`; el sistema los convierte para compararlos con los minutos medidos.
-- 3) `jornada_reportes`: las horas extra que cada asesor avisó que hizo en un día, anotadas por quien supervisa (en minutos).
-- 4) `jornada_reglas`: desde cuántos minutos una falta es leve, moderada o grave, desde cuántos cuenta la hora extra y en qué hora están escritos los horarios
--    (`zona`: Venezuela por defecto, porque así los pasó el equipo; el sistema mide en hora de Panamá, una hora menos) (una sola fila).
-- 5) `jornada_tramos(...)`: los ratos seguidos de trabajo de cada persona, sumados en la base (un renglón por tramo en vez de uno por minuto).
-- 6) El módulo `tienda-jornada`: a quienes ya tienen Rendimiento (por rol) y, por persona, a Beatriz.
-- RLS activado y sin políticas: solo el servidor las lee y las escribe. Se puede correr más de una vez. Reversa: supabase/rollbacks/1023_rollback.sql

create table if not exists jornada_asesores (
  usuario_id uuid primary key references perfiles (id) on delete cascade,
  tienda_id uuid not null references tiendas (id) on delete cascade,
  ciclos smallint not null default 1 check (ciclos in (1, 2)),
  ancla date,
  creado_en timestamptz not null default now()
);
alter table jornada_asesores enable row level security;

create table if not exists jornada_horarios (
  usuario_id uuid not null references jornada_asesores (usuario_id) on delete cascade,
  ciclo smallint not null check (ciclo in (0, 1)),
  dia smallint not null check (dia between 0 and 6),
  entra smallint check (entra between 0 and 1439),
  sale smallint check (sale between 1 and 1440),
  almuerzo smallint check (almuerzo between 0 and 1439),
  primary key (usuario_id, ciclo, dia),
  check ((entra is null and sale is null and almuerzo is null) or (entra is not null and sale is not null and sale > entra))
);
alter table jornada_horarios enable row level security;

create table if not exists jornada_reportes (
  usuario_id uuid not null references perfiles (id) on delete cascade,
  dia date not null,
  minutos smallint not null check (minutos between 0 and 1440),
  anotado_por uuid references perfiles (id) on delete set null,
  actualizado_en timestamptz not null default now(),
  primary key (usuario_id, dia)
);
alter table jornada_reportes enable row level security;

create table if not exists jornada_reglas (
  id smallint primary key default 1 check (id = 1),
  leve smallint not null default 5 check (leve between 1 and 120),
  moderada smallint not null default 15 check (moderada between 1 and 240),
  grave smallint not null default 45 check (grave between 1 and 480),
  extra smallint not null default 15 check (extra between 1 and 240),
  zona text not null default 'America/Caracas' check (zona in ('America/Caracas', 'America/Panama')),
  actualizado_en timestamptz not null default now()
);
alter table jornada_reglas enable row level security;
insert into jornada_reglas (id) values (1) on conflict (id) do nothing;

-- Los ratos seguidos de trabajo: un hueco de más de 5 minutos entre dos minutos trabajados empieza otro tramo (igual que Rendimiento).
create or replace function jornada_tramos(p_usuarios uuid[], p_desde timestamptz, p_hasta timestamptz)
returns table (usuario_id uuid, desde timestamptz, hasta timestamptz, minutos integer)
language sql stable
as $$
  with m as (
    select a.usuario_id, a.minuto,
           lag(a.minuto) over (partition by a.usuario_id order by a.minuto) as anterior
    from actividad_minutos a
    where a.usuario_id = any (p_usuarios) and a.minuto >= p_desde and a.minuto < p_hasta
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

-- El módulo: quien ya tiene Rendimiento (rol) lo recibe con su mismo nivel; Beatriz, por persona.
insert into permisos_rol (rol_id, modulo, solo_lectura)
select rol_id, 'tienda-jornada', solo_lectura from permisos_rol where modulo = 'rendimiento'
on conflict (rol_id, modulo) do nothing;

insert into permisos_persona (perfil_id, modulo, nivel)
select id, 'tienda-jornada', 'edicion' from perfiles
where nombre ilike 'Beatriz%' and activo
on conflict (perfil_id, modulo) do nothing;

notify pgrst, 'reload schema';

-- Revisión: las cuatro tablas, la función y las reglas deben decir «sí».
select
  case when (select count(*) from information_schema.tables where table_name in ('jornada_asesores', 'jornada_horarios', 'jornada_reportes', 'jornada_reglas')) = 4 then 'sí' else 'NO' end as tablas,
  case when exists (select 1 from pg_proc where proname = 'jornada_tramos') then 'sí' else 'NO' end as funcion,
  case when exists (select 1 from jornada_reglas where id = 1) then 'sí' else 'NO' end as reglas,
  (select count(*) from permisos_rol where modulo = 'tienda-jornada') as roles_con_el_modulo,
  (select count(*) from permisos_persona where modulo = 'tienda-jornada') as personas_con_el_modulo;
