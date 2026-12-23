-- Reversa de 1200_espacios_nucleo.sql. Antes hay que haber corrido las reversas de 1201…1207 (quitan `workspace_id` de las tablas, que apuntan a `workspaces`).
-- Si ya existe más de un espacio, los roles de otros espacios chocarían al volver a ser únicos por nombre: este script lo comprueba y se detiene.
do $$
begin
  if (select count(*) from workspaces) > 1 then
    raise exception 'Hay más de un espacio: no se puede volver atrás sin decidir qué pasa con sus datos.';
  end if;
end $$;
drop trigger if exists perfiles_miembro_espacio1 on perfiles;
drop function if exists perfiles_a_miembro_espacio1();
drop function if exists espacio_actual();
drop index if exists roles_workspace_nombre_uniq;
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.roles'::regclass and contype = 'u') then
    alter table roles add constraint roles_nombre_key unique (nombre);
  end if;
end $$;
drop index if exists roles_workspace_idx;
alter table roles drop column if exists workspace_id;
alter table perfiles drop column if exists admin_plataforma;
drop table if exists workspace_miembros;
drop table if exists workspaces;
notify pgrst, 'reload schema';
