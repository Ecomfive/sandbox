-- Selección de productos › «¿Lo tenemos?» (29 dic 2026, Hernán: no testear algo que ya se trajo; lo que importa es que no sea el mismo producto).
-- 1. `wms_seleccion_productos.cruce`: lo que decidió una persona («Es otro producto») y lo último que dijo la IA al comparar las fotos.
-- 2. `testing_ya_vendidos`: lo que se vendió sin quedar registrado en el sistema (el enjuague Hismile), anotado a mano, para que no vuelva a salir como nuevo.
-- Se puede repetir. Reversa: supabase/rollbacks/1261_rollback.sql

alter table wms_seleccion_productos add column if not exists cruce jsonb;

create table if not exists testing_ya_vendidos (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (char_length(btrim(nombre)) between 2 and 200),
  creado_por uuid references perfiles(id) on delete set null,
  creado_por_nombre text,
  creado_en timestamptz not null default now()
);

alter table testing_ya_vendidos enable row level security;
select espacio_proteger('testing_ya_vendidos');

notify pgrst, 'reload schema';

-- Revisión: las tres deben decir «true».
select
  exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'wms_seleccion_productos' and column_name = 'cruce') as columna_ok,
  exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'testing_ya_vendidos') as tabla_ok,
  (select relrowsecurity from pg_class where oid = 'public.testing_ya_vendidos'::regclass) as protegida;
