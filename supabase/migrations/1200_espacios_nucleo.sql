-- Multiinquilino · paso 1 de 3 (22 dic 2026): el núcleo de los espacios de trabajo («Tiendas Latam | Mi Reto Digital», «Tiendas Latam 2»…).
-- Solo AÑADE: no cambia lo que ve ni hace nadie hoy. Todo lo que existe pasa a ser el Espacio 1 (id fijo ...0001) y todas las personas activas
-- entran a él con el rol que ya tienen. Un espacio nuevo nace vacío. Se hace en tres pasos para no pasar el tiempo límite del editor SQL:
--   1200 (esta): tablas de espacios y miembros, roles por espacio, función del espacio del token y disparadores que mantienen al día el Espacio 1.
--   1201…1206: la columna `workspace_id` (obligatoria, con índice) en cada tabla con datos propios (las genera scripts/multiespacio/generar-migraciones.mts).
--   1207: los códigos únicos que pasan a ser únicos por espacio.
-- Plan: «Plan - Aplicación multiinquilino con espacios (22 dic 2026)». Reversa: supabase/rollbacks/1200_rollback.sql (y las de 1201…1207, en orden inverso).
-- HAZ UNA COPIA DE SEGURIDAD ANTES (Supabase › Database › Backups), como en la auditoría 0063.

-- 1. Los espacios y quién entra a cada uno, con su rol EN ESE ESPACIO.
create table if not exists workspaces (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(btrim(nombre)) between 2 and 80),
  activo boolean not null default true,
  creado_en timestamptz not null default now(),
  creado_por uuid references perfiles(id) on delete set null
);

create table if not exists workspace_miembros (
  workspace_id uuid not null references workspaces(id) on delete cascade,
  perfil_id uuid not null references perfiles(id) on delete cascade,
  rol_id uuid references roles(id) on delete set null,
  activo boolean not null default true,
  creado_en timestamptz not null default now(),
  primary key (workspace_id, perfil_id)
);
create index if not exists workspace_miembros_perfil_idx on workspace_miembros (perfil_id) where activo;

alter table workspaces enable row level security;
alter table workspace_miembros enable row level security;

-- Quien administra la plataforma (crea espacios, mueve tiendas entre espacios): solo se marca a mano, nunca desde la app.
alter table perfiles add column if not exists admin_plataforma boolean not null default false;

-- 2. El Espacio 1: todo lo de hoy.
insert into workspaces (id, nombre) values ('00000000-0000-4000-8000-000000000001', 'Tiendas Latam | Mi Reto Digital') on conflict (id) do nothing;

-- 3. Los roles pasan a ser de cada espacio (el nombre se repite entre espacios: «Administrador» existe en todos).
alter table roles add column if not exists workspace_id uuid not null default '00000000-0000-4000-8000-000000000001' references workspaces(id);
create index if not exists roles_workspace_idx on roles (workspace_id);
do $$
declare c record;
begin
  for c in
    select con.conname
    from pg_constraint con
    where con.conrelid = 'public.roles'::regclass and con.contype = 'u'
      and (select array_agg(a.attname::text) from pg_attribute a where a.attrelid = con.conrelid and a.attnum = any (con.conkey)) = array['nombre']
  loop
    execute format('alter table roles drop constraint %I', c.conname);
  end loop;
end $$;
create unique index if not exists roles_workspace_nombre_uniq on roles (workspace_id, nombre);

-- 4. El espacio que lleva el token de la petición (la capa de la base; mientras la app use la clave de servicio no hay token y esto da null).
create or replace function espacio_actual() returns uuid
language sql stable set search_path = public as $$
  select nullif(coalesce(auth.jwt() ->> 'workspace_id', ''), '')::uuid
$$;

-- 5. Todas las personas activas entran al Espacio 1 con el rol que ya tienen.
insert into workspace_miembros (workspace_id, perfil_id, rol_id, activo)
select '00000000-0000-4000-8000-000000000001', p.id, p.rol_id, p.activo from perfiles p
on conflict (workspace_id, perfil_id) do nothing;

-- 6. Usuarios y roles sigue siendo del Espacio 1: lo que se cambia ahí (persona nueva, rol, activo/suspendido) se refleja en su fila del Espacio 1.
create or replace function perfiles_a_miembro_espacio1() returns trigger
language plpgsql set search_path = public as $$
begin
  insert into workspace_miembros (workspace_id, perfil_id, rol_id, activo)
  values ('00000000-0000-4000-8000-000000000001', new.id, new.rol_id, new.activo)
  on conflict (workspace_id, perfil_id) do update set rol_id = excluded.rol_id, activo = excluded.activo;
  return new;
end $$;
drop trigger if exists perfiles_miembro_espacio1 on perfiles;
create trigger perfiles_miembro_espacio1 after insert or update of rol_id, activo on perfiles
  for each row execute function perfiles_a_miembro_espacio1();

notify pgrst, 'reload schema';

-- Revisión: cada línea debe decir «ok».
select 'espacio 1 existe' as comprobacion, case when exists (select 1 from workspaces where id = '00000000-0000-4000-8000-000000000001') then 'ok' else 'FALTA' end as estado
union all select 'todas las personas están en el espacio 1', case when not exists (select 1 from perfiles p where not exists (select 1 from workspace_miembros m where m.workspace_id = '00000000-0000-4000-8000-000000000001' and m.perfil_id = p.id)) then 'ok' else 'FALTAN' end
union all select 'roles con espacio', case when not exists (select 1 from roles where workspace_id is null) then 'ok' else 'FALTA' end
union all select 'nombre de rol único por espacio', case when exists (select 1 from pg_indexes where indexname = 'roles_workspace_nombre_uniq') then 'ok' else 'FALTA' end
union all select 'disparador de personas', case when exists (select 1 from pg_trigger where tgname = 'perfiles_miembro_espacio1') then 'ok' else 'FALTA' end;
