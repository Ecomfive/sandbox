-- Multiinquilino · paso 4 de 4 (22 dic 2026): la separación la hace cumplir LA BASE, no solo el servidor.
-- Cómo funciona: el servidor manda en cada consulta la cabecera `x-espacio`. Antes de ejecutarla, PostgREST llama a `espacio_pre_peticion()`, que cambia el
-- rol de servicio (que se salta las reglas) por `app_espacio` (que NO se las puede saltar) y anota el espacio. Desde ahí, tablas, vistas, funciones y
-- disparadores solo ven y tocan filas de ese espacio, aunque a quien escribió la consulta se le haya olvidado el filtro.
-- Sin la cabecera nada cambia: hoy el servidor no la manda (`MULTIESPACIO_ACTIVO` apagada), así que correr esto no cambia lo que ve ni hace nadie.
-- La cabecera solo vale con la llave de servicio: con la llave pública se ignora.
-- Requiere 1200–1207. Reversa: supabase/rollbacks/1208_rollback.sql. HAZ UNA COPIA DE SEGURIDAD ANTES.

-- 0. No empieza si falta algo: una tabla sin `workspace_id` quedaría fuera de la separación sin que nadie lo note.
do $$
declare v_faltan text;
begin
  select string_agg(c.relname, ', ' order by c.relname) into v_faltan from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
    and c.relname not in ('paises', 'plataformas', 'fin_tipos', 'perfiles', 'permisos_rol', 'permisos_afinados', 'permisos_persona', 'permisos_persona_afinados', 'permisos_inventario_respaldo_0367', 'workspaces', 'limite_contadores')
    and not exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'workspace_id' and not a.attisdropped);
  if v_faltan is not null then
    raise exception 'Faltan las migraciones 1200–1206, o hay tablas nuevas sin espacio: %', v_faltan;
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.fin_config'::regclass and contype = 'p' and pg_get_constraintdef(oid) like '%workspace_id%') then
    raise exception 'Falta la migración 1207.';
  end if;
end $$;

-- 1. El rol sin privilegios especiales.
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'app_espacio') then
    create role app_espacio nologin noinherit;
  end if;
  if exists (select 1 from pg_roles where rolname = 'app_espacio' and (rolbypassrls or rolsuper)) then
    raise exception 'app_espacio no puede saltarse las reglas (bypassrls/superuser).';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    grant app_espacio to authenticator;
  end if;
end $$;
grant usage on schema public to app_espacio;
grant select, insert, update, delete on all tables in schema public to app_espacio;
grant usage, select on all sequences in schema public to app_espacio;
alter default privileges in schema public grant select, insert, update, delete on tables to app_espacio;
alter default privileges in schema public grant usage, select on sequences to app_espacio;
alter default privileges in schema public grant execute on functions to app_espacio;

-- 2. El espacio de la petición. Lo anota solo `espacio_pre_peticion`, dura lo que dura la transacción.
create or replace function espacio_actual() returns uuid
language sql stable as $$ select nullif(current_setting('app.espacio', true), '')::uuid $$;

/* Donde cae una fila nueva que no dice su espacio: el de la petición, y sin él (servidor de hoy, tareas a mano) el Espacio 1. */
create or replace function espacio_de_escritura() returns uuid
language sql stable as $$ select coalesce(nullif(current_setting('app.espacio', true), '')::uuid, '00000000-0000-4000-8000-000000000001'::uuid) $$;

create or replace function espacio_pre_peticion() returns void
language plpgsql as $$
declare
  v text := nullif(current_setting('request.headers', true), '')::json ->> 'x-espacio';
begin
  if current_user <> 'service_role' or v is null then return; end if;
  if v !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Espacio no válido.' using errcode = '22023';
  end if;
  perform set_config('app.espacio', v, true);
  perform set_config('role', 'app_espacio', true);
end $$;

/* Lo consulta el servidor antes de dejar crear un espacio: si la base no está separando de verdad, no deja. */
create or replace function espacio_diagnostico() returns jsonb
language sql stable as $$ select jsonb_build_object('rol', current_user, 'espacio', espacio_actual()) $$;

-- 3. Los archivos (Storage no pasa por PostgREST): de quién es cada uno. Lo que no está aquí es del Espacio 1.
create table if not exists workspace_archivos (
  bucket text not null,
  ruta text not null,
  workspace_id uuid not null references workspaces(id),
  creado_en timestamptz not null default now(),
  primary key (bucket, ruta)
);
create index if not exists workspace_archivos_ws_idx on workspace_archivos (workspace_id);
grant select, insert, update, delete on workspace_archivos to app_espacio;

-- 4. La regla de cada tabla con datos propios. Para una tabla nueva: `select espacio_proteger('mi_tabla');` en su migración.
create or replace function espacio_proteger(p_tabla text) returns void
language plpgsql as $$
begin
  execute format('alter table public.%I add column if not exists workspace_id uuid not null default espacio_de_escritura() references public.workspaces(id)', p_tabla);
  execute format('alter table public.%I alter column workspace_id set default espacio_de_escritura()', p_tabla);
  if not exists (
    select 1 from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
    where i.indrelid = format('public.%I', p_tabla)::regclass and a.attname = 'workspace_id'
  ) then
    execute format('create index on public.%I (workspace_id)', p_tabla);
  end if;
  execute format('alter table public.%I enable row level security', p_tabla);
  execute format('drop policy if exists espacio on public.%I', p_tabla);
  execute format('create policy espacio on public.%I for all to app_espacio using (workspace_id = (select espacio_actual())) with check (workspace_id = (select espacio_actual()))', p_tabla);
end $$;
revoke all on function espacio_proteger(text) from public, app_espacio;

do $$
declare t record;
begin
  for t in
    select c.relname from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'workspace_id' and not a.attisdropped
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
  loop
    perform espacio_proteger(t.relname);
  end loop;
end $$;

-- 5. Lo que no lleva `workspace_id`.
-- Catálogos comunes: todos los leen; solo se cambian desde el Espacio 1.
do $$
declare t text;
begin
  foreach t in array array['paises', 'plataformas', 'fin_tipos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists espacio_leer on public.%I', t);
    execute format('drop policy if exists espacio_cambiar on public.%I', t);
    execute format('create policy espacio_leer on public.%I for select to app_espacio using (true)', t);
    execute format('create policy espacio_cambiar on public.%I for all to app_espacio using ((select espacio_actual()) = ''00000000-0000-4000-8000-000000000001'') with check ((select espacio_actual()) = ''00000000-0000-4000-8000-000000000001'')', t);
  end loop;
end $$;
-- Del catálogo común, lo que solo es del Espacio 1 (sus tiendas entre las plataformas y sus cuentas entre empresas) no lo ven los demás.
drop policy if exists espacio_leer on plataformas;
create policy espacio_leer on plataformas for select to app_espacio using (tipo_operacion = 'proveeduria' or (select espacio_actual()) = '00000000-0000-4000-8000-000000000001');
drop policy if exists espacio_leer on fin_tipos;
create policy espacio_leer on fin_tipos for select to app_espacio using (nombre not like 'INTERCOMPANY %' or (select espacio_actual()) = '00000000-0000-4000-8000-000000000001');
-- El propio espacio: se ve, no se cambia.
drop policy if exists espacio on workspaces;
create policy espacio on workspaces for select to app_espacio using (id = (select espacio_actual()));
-- Personas: solo las que son (o fueron) de este espacio.
alter table perfiles enable row level security;
drop policy if exists espacio on perfiles;
drop policy if exists espacio_alta on perfiles;
create policy espacio on perfiles for all to app_espacio
  using (exists (select 1 from workspace_miembros m where m.perfil_id = perfiles.id and m.workspace_id = (select espacio_actual())))
  with check (true);
-- Permisos de un rol: del espacio de ese rol.
do $$
declare t text;
begin
  foreach t in array array['permisos_rol', 'permisos_afinados'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists espacio on public.%I', t);
    execute format('create policy espacio on public.%I for all to app_espacio using (exists (select 1 from roles r where r.id = rol_id and r.workspace_id = (select espacio_actual()))) with check (exists (select 1 from roles r where r.id = rol_id and r.workspace_id = (select espacio_actual())))', t);
  end loop;
  -- Lo propio de cada persona es del Espacio 1 (en otro espacio no se aplica ni se ve).
  foreach t in array array['permisos_persona', 'permisos_persona_afinados'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists espacio on public.%I', t);
    execute format('create policy espacio on public.%I for all to app_espacio using ((select espacio_actual()) = ''00000000-0000-4000-8000-000000000001'') with check ((select espacio_actual()) = ''00000000-0000-4000-8000-000000000001'')', t);
  end loop;
end $$;

-- 6. Personas y membresías. Una persona nueva entra al espacio desde el que se crea. Cambiar su rol o suspenderla desde un espacio solo vale en ESE espacio.
create or replace function perfiles_a_miembro_espacio1() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into workspace_miembros (workspace_id, perfil_id, rol_id, activo) values (espacio_de_escritura(), new.id, new.rol_id, new.activo)
    on conflict (workspace_id, perfil_id) do update set rol_id = excluded.rol_id, activo = excluded.activo;
  elsif espacio_de_escritura() = '00000000-0000-4000-8000-000000000001' then
    update workspace_miembros set rol_id = new.rol_id, activo = new.activo where workspace_id = '00000000-0000-4000-8000-000000000001' and perfil_id = new.id;
  end if;
  return new;
end $$;

/* ¿La persona también está en otro espacio? Necesita ver las membresías de todos, por eso corre con los permisos de su dueño; solo contesta sí o no. */
create or replace function espacio_persona_compartida(p_perfil uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspace_miembros m where m.perfil_id = p_perfil and m.workspace_id is distinct from nullif(current_setting('app.espacio', true), '')::uuid)
$$;
revoke all on function espacio_persona_compartida(uuid) from public;
grant execute on function espacio_persona_compartida(uuid) to app_espacio;

create or replace function perfiles_cambio_por_espacio() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user <> 'app_espacio' then return new; end if;
  if new.admin_plataforma is distinct from old.admin_plataforma or new.id is distinct from old.id then
    raise exception 'Ese cambio no se hace desde la app.' using errcode = '42501';
  end if;
  if not espacio_persona_compartida(old.id) then return new; end if;
  -- Está en más de un espacio: su cuenta (correo, nombre) no la cambia quien administra solo uno de ellos.
  if new.email is distinct from old.email or new.nombre is distinct from old.nombre then
    raise exception 'Esta persona también está en otro espacio: su nombre y su correo los cambia quien administra la plataforma.' using errcode = '42501';
  end if;
  if espacio_actual() <> '00000000-0000-4000-8000-000000000001' then
    if new.paises_permitidos is distinct from old.paises_permitidos or new.tiendas_permitidas is distinct from old.tiendas_permitidas then
      raise exception 'Esta persona también está en otro espacio: sus países y tiendas se cambian en el espacio principal.' using errcode = '42501';
    end if;
    -- Su rol y su estado del Espacio 1 no se tocan (los de aquí ya los guardaron los dos disparadores de abajo, que corren antes).
    new.rol_id := old.rol_id;
    new.activo := old.activo;
  end if;
  return new;
end $$;
drop trigger if exists perfiles_cambio_por_espacio on perfiles;
create trigger perfiles_cambio_por_espacio before update on perfiles for each row execute function perfiles_cambio_por_espacio();

/* El rol y el estado de una persona en un espacio que no es el 1 viven en su membresía. Cada uno se guarda SOLO si la petición lo cambia (`update of`): anotar su última
   actividad no le toca el rol, y suspenderla tampoco. Por nombre corren antes que `perfiles_cambio_por_espacio`, que deja `perfiles` como estaba si también está en otro espacio. */
create or replace function perfiles_a_membresia() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user <> 'app_espacio' or espacio_actual() = '00000000-0000-4000-8000-000000000001' then return new; end if;
  if tg_argv[0] = 'rol' then
    update workspace_miembros set rol_id = new.rol_id where workspace_id = espacio_actual() and perfil_id = old.id;
  else
    update workspace_miembros set activo = new.activo where workspace_id = espacio_actual() and perfil_id = old.id;
  end if;
  return new;
end $$;
drop trigger if exists perfiles_a_membresia_rol on perfiles;
create trigger perfiles_a_membresia_rol before update of rol_id on perfiles for each row execute function perfiles_a_membresia('rol');
drop trigger if exists perfiles_a_membresia_activo on perfiles;
create trigger perfiles_a_membresia_activo before update of activo on perfiles for each row execute function perfiles_a_membresia('activo');

/* Las personas con su rol y estado EN ESTE ESPACIO: el servidor la lee en vez de `perfiles` cuando el espacio no es el 1. */
do $$
declare v_columnas text;
begin
  select string_agg(case a.attname when 'rol_id' then 'm.rol_id' when 'activo' then '(p.activo and m.activo) as activo' else format('p.%I', a.attname) end, ', ' order by a.attnum)
    into v_columnas from pg_attribute a where a.attrelid = 'public.perfiles'::regclass and a.attnum > 0 and not a.attisdropped;
  execute 'drop view if exists perfiles_del_espacio';
  execute format('create view perfiles_del_espacio with (security_invoker = true) as select %s from perfiles p join workspace_miembros m on m.perfil_id = p.id and m.workspace_id = espacio_actual()', v_columnas);
end $$;
grant select on perfiles_del_espacio to app_espacio;
revoke all on perfiles_del_espacio from anon, authenticated;

-- 7. Funciones: con el rol de la petición (así las reglas de arriba les aplican solas). Quedan elevadas solo las que no tocan datos de un espacio:
--    el tope de intentos (`limite_*`), `marcar_primer_ingreso` (la dispara Supabase Auth), las de cuentas de Auth y `espacio_persona_compartida`.
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as firma from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.prokind = 'f'
      and p.proname !~ '^limite_' and p.proname not in ('marcar_primer_ingreso', 'espacio_persona_compartida') and p.prosrc !~* '\mauth\.'
  loop
    execute format('alter function %s security invoker', f.firma);
  end loop;
  -- El rol nuevo puede llamar lo mismo que hoy llama el servidor, salvo lo que administra cuentas de Auth.
  for f in
    select p.oid::regprocedure as firma from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and has_function_privilege('service_role', p.oid, 'execute')
      and p.proname <> 'espacio_proteger' and not (p.prosecdef and p.prosrc ~* '\mauth\.')
  loop
    execute format('grant execute on function %s to app_espacio', f.firma);
  end loop;
end $$;
-- Las vistas, también con los permisos de quien consulta.
do $$
declare v record;
begin
  for v in select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' and not coalesce(c.reloptions::text[] && array['security_invoker=true', 'security_invoker=on'], false)
  loop
    execute format('alter view public.%I set (security_invoker = true)', v.relname);
  end loop;
end $$;

-- 8. Que PostgREST la llame antes de cada consulta. Si ya hubiera otra configurada, se detiene en vez de pisarla.
do $$
declare v_otra text;
begin
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then return; end if;
  select split_part(s, '=', 2) into v_otra from pg_db_role_setting d, unnest(d.setconfig) s
    where d.setrole = 'authenticator'::regrole and s like 'pgrst.db_pre_request=%' limit 1;
  if v_otra is not null and v_otra not in ('', 'public.espacio_pre_peticion') then
    raise exception 'Ya hay una función antes de cada consulta (%): no se cambió nada.', v_otra;
  end if;
  alter role authenticator set pgrst.db_pre_request = 'public.espacio_pre_peticion';
end $$;
grant execute on function espacio_pre_peticion() to public;
grant execute on function espacio_actual(), espacio_de_escritura() to public;
grant execute on function espacio_diagnostico() to service_role, app_espacio;

notify pgrst, 'reload config';
notify pgrst, 'reload schema';

-- Revisión: cada línea debe decir «ok».
select 'el rol no se salta las reglas' as comprobacion, case when exists (select 1 from pg_roles where rolname = 'app_espacio' and not rolbypassrls and not rolsuper) then 'ok' else 'FALTA' end as estado
union all select 'cada tabla con espacio tiene su regla', case when not exists (
  select 1 from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'workspace_id' and not a.attisdropped
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
    and (not c.relrowsecurity or not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname and 'app_espacio' = any (p.roles)))) then 'ok' else 'FALTAN' end
union all select 'ninguna tabla sin reglas activas', case when not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relrowsecurity) then 'ok' else 'FALTAN' end
union all select 'vistas con permisos de quien consulta', case when not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'v' and not coalesce(c.reloptions::text[] && array['security_invoker=true', 'security_invoker=on'], false)) then 'ok' else 'FALTAN' end
union all select 'se llama antes de cada consulta', case when exists (select 1 from pg_db_role_setting d, unnest(d.setconfig) s where s = 'pgrst.db_pre_request=public.espacio_pre_peticion') then 'ok' else 'FALTA' end;
