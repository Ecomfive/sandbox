-- Generador de videos: hacer los videos en la computadora de quien los pide, con su plan de Claude, en vez de en la nube (28 dic 2026, pedido de Hernán).
-- La computadora entra con una llave propia: aquí solo se guarda su huella (SHA-256), nunca la llave. Trabaja solo para la fila que se confirmó en ella. Se puede repetir. Reversa: supabase/rollbacks/1237_rollback.sql
set local lock_timeout = '5s';

-- Una por persona. Conectar otra reemplaza a la anterior.
create table if not exists gv_computadoras (
  id uuid primary key default gen_random_uuid(),
  perfil_id uuid not null references perfiles(id) on delete cascade,
  huella text not null check (huella ~ '^[0-9a-f]{64}$'),
  -- La última vez que preguntó si había algo.
  visto_en timestamptz,
  -- Mientras elige qué hacer: evita que dos ventanas tomen dos videos a la vez.
  turno_hasta timestamptz not null default now(),
  creado_en timestamptz not null default now()
);
alter table gv_computadoras enable row level security;
select espacio_proteger('gv_computadoras');
alter table gv_computadoras drop constraint if exists gv_computadoras_espacio_perfil_key;
alter table gv_computadoras add constraint gv_computadoras_espacio_perfil_key unique (workspace_id, perfil_id);
alter table gv_computadoras drop constraint if exists gv_computadoras_espacio_huella_key;
alter table gv_computadoras add constraint gv_computadoras_espacio_huella_key unique (workspace_id, huella);

-- Quién hace cada cosa. Todo lo que ya existe es de la nube.
do $$
declare t text;
begin
  foreach t in array array['gv_pedidos', 'gv_videos', 'gv_trabajos'] loop
    execute format('alter table %I add column if not exists hace text not null default ''nube''', t);
    execute format('alter table %I drop constraint if exists %I', t, t || '_hace_check');
    execute format('alter table %I add constraint %I check (hace in (''nube'', ''computadora''))', t, t || '_hace_check');
  end loop;
end $$;
-- La última señal de la computadora sobre este trabajo. Si pasa mucho sin señal, lo retoma desde el principio.
alter table gv_trabajos add column if not exists pulso_en timestamptz;

notify pgrst, 'reload schema';

-- Revisión: deben salir 2 filas con «ok».
select 'computadoras' as que, case when (select relrowsecurity from pg_class where relname = 'gv_computadoras' and relnamespace = 'public'::regnamespace) then 'ok' else 'FALTA' end as estado
union all
select 'columnas', case when (select count(*) from information_schema.columns where table_schema = 'public' and column_name = 'hace' and table_name in ('gv_pedidos', 'gv_videos', 'gv_trabajos')) = 3 then 'ok' else 'FALTA' end;
