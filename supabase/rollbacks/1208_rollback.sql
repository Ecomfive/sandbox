-- Reversa de 1208_espacios_rls.sql: el servidor vuelve a consultar solo con el rol de servicio. No borra datos (salvo el registro de archivos por espacio).
-- ANTES: apaga MULTIESPACIO_ACTIVO en Vercel. Con más de un espacio en uso, después de esto la base ya no los separa.
-- Las funciones quedan con los permisos de quien las llama (para el rol de servicio da lo mismo).
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then alter role authenticator reset pgrst.db_pre_request; end if;
end $$;
drop trigger if exists perfiles_a_membresia_rol on perfiles;
drop trigger if exists perfiles_a_membresia_activo on perfiles;
drop function if exists perfiles_a_membresia();
drop trigger if exists perfiles_cambio_por_espacio on perfiles;
drop function if exists perfiles_cambio_por_espacio();
drop function if exists espacio_persona_compartida(uuid);
drop view if exists perfiles_del_espacio;
drop table if exists workspace_archivos;
do $$
declare p record; t record;
begin
  for p in select tablename, policyname from pg_policies where schemaname = 'public' and 'app_espacio' = any (roles) loop
    execute format('drop policy %I on public.%I', p.policyname, p.tablename);
  end loop;
  for t in
    select c.relname from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attname = 'workspace_id' and not a.attisdropped
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and c.relname <> 'workspace_miembros'
  loop
    execute format('alter table public.%I alter column workspace_id set default ''00000000-0000-4000-8000-000000000001''', t.relname);
  end loop;
end $$;
alter table workspace_miembros alter column workspace_id drop default;
-- El disparador de personas, como en la 1200.
create or replace function perfiles_a_miembro_espacio1() returns trigger
language plpgsql set search_path = public as $$
begin
  insert into workspace_miembros (workspace_id, perfil_id, rol_id, activo)
  values ('00000000-0000-4000-8000-000000000001', new.id, new.rol_id, new.activo)
  on conflict (workspace_id, perfil_id) do update set rol_id = excluded.rol_id, activo = excluded.activo;
  return new;
end $$;
drop function if exists espacio_proteger(text);
drop function if exists espacio_diagnostico();
drop function if exists espacio_pre_peticion();
drop function if exists espacio_de_escritura();
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'app_espacio') then
    if exists (select 1 from pg_roles where rolname = 'authenticator') then revoke app_espacio from authenticator; end if;
    drop owned by app_espacio;
    drop role app_espacio;
  end if;
end $$;
notify pgrst, 'reload config';
notify pgrst, 'reload schema';
